"""Train own ~50M bilingual acoustic encoder from random initialization.
Dual CTC IPA-symbol + global intent objectives. Bounded CPU pilot, no V9.
Memory-mapped feature shards; exact checkpointed optimizer state for resume.
"""
import argparse
import json
import os
import time
import math
from pathlib import Path
from oa_sequence import (np,LANGS,LABELS,ARCH,SCHEMA,DIMS,BANDS,MAX_FRAMES,BLANK,UNSEEN,
                         digest,canonical_hash,collapse_ctc,MIN_SCORE,MIN_MARGIN)
from oa_sequence_corpus import PLAN,identity,read_shard,validate_plan,voice_id
import torch
from torch import nn

SEED=20261215
STEPS=192
BATCH=4
SAVE_EVERY=48

class Block(nn.Module):
    def __init__(self,width,heads,ff):
        super().__init__()
        self.heads=heads;self.d=width//heads
        self.n1=nn.LayerNorm(width);self.qkv=nn.Linear(width,3*width);self.out=nn.Linear(width,width)
        self.n2=nn.LayerNorm(width);self.ff1=nn.Linear(width,ff);self.ff2=nn.Linear(ff,width)
    def forward(self,x,valid):
        b,t,w=x.shape
        q,k,v=self.qkv(self.n1(x)).reshape(b,t,3,self.heads,self.d).permute(2,0,3,1,4).unbind(0)
        scores=(q@k.transpose(-2,-1))*(self.d**-.5)
        scores=scores.masked_fill(~valid[:,None,None,:],-10000.)
        att=(torch.softmax(scores,dim=-1)@v).transpose(1,2).reshape(b,t,w)
        x=x+self.out(att)
        return x+self.ff2(nn.functional.gelu(self.ff1(self.n2(x))))

class SequenceModel(nn.Module):
    def __init__(self,phone_count,width=512,layers=16,heads=8,ff=2048):
        super().__init__()
        if width%heads or phone_count<3 or phone_count>512:raise ValueError("Invalid sequence configuration")
        self.front=nn.Conv1d(BANDS,width,3,stride=2,padding=1)
        self.lang=nn.Embedding(len(LANGS),width)
        position=torch.arange((MAX_FRAMES+1)//2,dtype=torch.float32)[:,None]
        div=torch.exp(torch.arange(0,width,2,dtype=torch.float32)*(-math.log(10000.)/width))
        pe=torch.zeros((len(position),width))
        pe[:,0::2]=torch.sin(position*div);pe[:,1::2]=torch.cos(position*div)
        self.register_buffer("position",pe,persistent=False)
        self.blocks=nn.ModuleList([Block(width,heads,ff) for _ in range(layers)])
        self.norm=nn.LayerNorm(width)
        self.ctc=nn.Linear(width,phone_count);self.intent=nn.Linear(width,len(LABELS))
    def forward(self,frames,lengths,lang):
        x=self.front(frames.transpose(1,2)).transpose(1,2)
        count=(lengths+1)//2
        valid=torch.arange(x.shape[1],device=x.device)[None,:]<count[:,None]
        x=x+self.position[:x.shape[1]][None,:,:]+self.lang(lang)[:,None,:]
        for block in self.blocks:x=block(x,valid)
        x=self.norm(x)
        pooled=(x*valid[:,:,None].to(x.dtype)).sum(1)/count[:,None].clamp(min=1).to(x.dtype)
        return self.ctc(x),self.intent(pooled),count

def parameters(model):return sum(p.numel() for p in model.parameters())

class Corpus:
    def __init__(self,root):
        validate_plan()
        self.root=root
        mf=root/"manifest.json"
        if mf.stat().st_size>2*1024*1024:raise ValueError("Oversized corpus manifest")
        man=json.loads(mf.read_text(encoding="utf8"))
        if man.get("complete") is not True or man.get("synthetic") is not True or man.get("schema")!=SCHEMA:
            raise ValueError("Complete synthetic sequence corpus required")
        self.man=man;self.sha=digest(mf)
        self.tokens=man["tokens"]
        if self.tokens[:2]!=[BLANK,UNSEEN] or len(set(self.tokens))!=len(self.tokens) or not 3<=len(self.tokens)<=512:
            raise ValueError("Invalid phone inventory")
        if canonical_hash({"tokens":self.tokens,"lookup":man["lookup"],"lexicon":man["lexicon"]})!=man["phonePlanSha256"]:
            raise ValueError("Changed phone plan")
        expected={voice_id(n,s):(lang,n,s) for lang,rows in PLAN.items() for n,s in rows}
        self.shards=[];self.groups={}
        for row in man["shards"]:
            voice=row["identity"]["voice"]
            if voice not in expected:raise ValueError("Unexpected or duplicate shard")
            lang,n,s=expected.pop(voice)
            ident=identity(lang,n,s,man["assets"][n],man["phonePlanSha256"])
            frame,meta,verified=read_shard(root/"shards"/canonical_hash(ident),ident,len(self.tokens),man["lookup"])
            if row!=verified:raise ValueError("Changed shard manifest")
            k=len(self.shards);self.shards.append((frame,meta))
            for i,m in enumerate(meta):
                self.groups.setdefault((lang,m["label"]=="__unknown__"),[]).append((k,i))
        if expected or len(self.groups)!=4:raise ValueError("Missing training voices or classes")
    def example(self,loc):
        k,i=loc;f,meta=self.shards[k];r=meta[i]
        return np.asarray(f[r["offset"]:r["offset"]+r["frames"]],dtype=np.float32),r
    def batch(self,step):
        rng=np.random.default_rng(SEED+step)
        locs=[]
        # Two examples per language, one command and one unknown every other
        # step. Sample all source conditions by identity, no development data.
        for lang in LANGS:
            for j in range(BATCH//2):
                neg=(j==1 and step%3!=0)
                pool=self.groups[(lang,neg)]
                locs.append(pool[int(rng.integers(0,len(pool)))])
        rng.shuffle(locs)
        return collate([self.example(x) for x in locs]),locs

def collate(examples):
    lengths=torch.tensor([len(f) for f,_ in examples],dtype=torch.long)
    frame=torch.zeros((len(examples),int(lengths.max()),BANDS),dtype=torch.float32)
    targets=[];target_lengths=[];langs=[];labels=[]
    for i,(f,r) in enumerate(examples):
        frame[i,:len(f)]=torch.from_numpy(f.copy())
        targets.extend(r["phones"]);target_lengths.append(len(r["phones"]))
        langs.append(LANGS.index(r["lang"]));labels.append(LABELS.index((r["lang"],r["label"])))
    return (frame,lengths,torch.tensor(langs),torch.tensor(labels),torch.tensor(targets),torch.tensor(target_lengths))

def loss_for(model,batch):
    f,l,lang,y,p,pl=batch
    phon,logits,count=model(f,l,lang)
    ctc=nn.functional.ctc_loss(phon.log_softmax(-1).transpose(0,1),p,count,pl,blank=0,zero_infinity=False)
    intent=nn.functional.cross_entropy(logits,y)
    return intent+.5*ctc,intent,ctc

def checkpoint(path,model,opt,step,corpus):
    tmp=path.with_suffix(".tmp")
    torch.save({"architecture":ARCH,"corpusSha256":corpus.sha,"tokens":corpus.tokens,
                "dimensions":DIMS,"step":step,"model":model.state_dict(),"optimizer":opt.state_dict(),
                "seed":SEED,"labels":[list(v) for v in LABELS]},tmp)
    tmp.replace(path)
    row={"architecture":ARCH,"synthetic":True,"corpusSha256":corpus.sha,"step":step,"bytes":path.stat().st_size,
         "sha256":digest(path),"parameters":parameters(model)}
    mf=path.with_name("checkpoint.json");temp=mf.with_suffix(".tmp")
    temp.write_text(json.dumps(row,indent=2),encoding="utf8");temp.replace(mf)
    print("OA_SEQUENCE_CHECKPOINT "+json.dumps(row),flush=True)

def restore(path,model,opt,corpus):
    row=json.loads(path.with_name("checkpoint.json").read_text())
    if path.stat().st_size>800*1024*1024 or digest(path)!=row["sha256"]:raise ValueError("Changed bounded checkpoint")
    state=torch.load(path,map_location="cpu",weights_only=True)
    if state["architecture"]!=ARCH or state["corpusSha256"]!=corpus.sha or state["tokens"]!=corpus.tokens or state["dimensions"]!=DIMS or state["seed"]!=SEED or state["labels"]!=[list(v) for v in LABELS]:
        raise ValueError("Checkpoint identity mismatch")
    step=state["step"]
    if type(step) is not int or not 0<=step<=STEPS or step!=row["step"]:raise ValueError("Invalid checkpoint step")
    model.load_state_dict(state["model"],strict=True);opt.load_state_dict(state["optimizer"])
    if any(not bool(torch.isfinite(p).all()) for p in model.parameters()):raise ValueError("Nonfinite checkpoint weights")
    return step

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--corpus",type=Path,required=True);p.add_argument("--out",type=Path,required=True)
    p.add_argument("--resume",type=Path)
    args=p.parse_args()
    torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    corpus=Corpus(args.corpus);args.out.mkdir(parents=True,exist_ok=False)
    model=SequenceModel(len(corpus.tokens),**DIMS).cpu()
    n=parameters(model)
    if not 40_000_000<=n<=60_000_000:raise ValueError("Unexpected architecture parameter count")
    opt=torch.optim.AdamW(model.parameters(),lr=.00025,weight_decay=.001)
    start=restore(args.resume,model,opt,corpus) if args.resume else 0
    model.train();t=time.perf_counter();last=[];unique=set()
    for step in range(start,STEPS):
        torch.manual_seed(SEED+step)
        batch,locs=corpus.batch(step);unique.update(locs)
        total,intent,ctc=loss_for(model,batch)
        if not bool(torch.isfinite(total)):raise ValueError("Nonfinite sequence training objective")
        opt.zero_grad(set_to_none=True);total.backward();nn.utils.clip_grad_norm_(model.parameters(),5.0);opt.step()
        last.append((float(total.detach()),float(intent.detach()),float(ctc.detach())))
        if step==start or (step+1)%16==0:
            print("OA_SEQUENCE_STEP "+json.dumps({"step":step+1,"steps":STEPS,"parameters":n,
                "loss":np.mean(last,axis=0).tolist(),"uniqueExamplesThisRun":len(unique),
                "elapsedSeconds":round(time.perf_counter()-t,2)}),flush=True);last=[]
        if (step+1)%SAVE_EVERY==0 or step+1==STEPS:
            checkpoint(args.out/"checkpoint.pt",model,opt,step+1,corpus)
    if start==STEPS:checkpoint(args.out/"checkpoint.pt",model,opt,start,corpus)
    # A smaller weights-only checkpoint avoids requiring training optimizer state
    # for export or inference. No pretrained weights were loaded.
    model.eval();torch.save(model.state_dict(),args.out/"weights.pt")
    manifest={"synthetic":True,"architecture":ARCH,"dimensions":DIMS,"parameters":n,"steps":STEPS,
              "batch":BATCH,"seed":SEED,"tokens":corpus.tokens,"labels":[list(v) for v in LABELS],
              "lexicon":corpus.man["lexicon"],"corpusSha256":corpus.sha,
              "weightsSha256":digest(args.out/"weights.pt"),"scoreFloor":MIN_SCORE,"marginFloor":MIN_MARGIN,
              "limitations":"Random-initialized bounded feasibility pilot, not a release or independent V9 evaluation.",
              "elapsedSeconds":round(time.perf_counter()-t,2)}
    (args.out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_SEQUENCE_TRAIN "+json.dumps({k:v for k,v in manifest.items() if k not in ("lexicon","tokens","labels")}),flush=True)
if __name__=="__main__":main()
