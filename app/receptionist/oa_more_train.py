"""Continue the exact 50M checkpoint with verified append-only features.
A bounded additional phase, class-balanced and language/condition balanced.
No random reinitialization, no holdout training or inference changes.
"""
import argparse
import json
import time
from pathlib import Path
from oa_sequence import np,ARCH,DIMS,LABELS,LANGS,UNKNOWN,MIN_SCORE,MIN_MARGIN,digest,canonical_hash,collapse_ctc
from oa_sequence_train import Corpus,SequenceModel,parameters,torch,nn,collate,restore
from oa_sequence_corpus import read_shard
from oa_more_speech import NEW,EXT_SCHEMA,BASE_SHA,voice_id,new_identity
ORIGINAL_CHECKPOINT="93035c5123003b8886fd7c3085dc4b0db611e44f936fa29479a255cc879ce021"
ORIGINAL_WEIGHTS="854c1e29055b83ec9b5f5bacbe97ce1e1ce6caa76e883d2e397b0d6d85df146c"
PHASE="balanced-extension-v1"
STEPS=1024
SAVE_EVERY=128
SEED=20261217
BATCH=4

class Combined:
    def __init__(self,base,extension):
        self.base=Corpus(base)
        if self.base.sha!=BASE_SHA:raise ValueError("Changed original corpus")
        self.tokens=self.base.tokens;self.man=self.base.man
        mf=extension/"manifest.json"
        if mf.stat().st_size>2*1024*1024:raise ValueError("Oversized extension")
        m=json.loads(mf.read_text(encoding="utf8"))
        if m.get("synthetic") is not True or m.get("complete") is not True or m.get("schema")!=EXT_SCHEMA or m.get("baseSha256")!=BASE_SHA or m.get("phonePlanSha256")!=self.man["phonePlanSha256"]:raise ValueError("Invalid extension identity")
        self.sha=canonical_hash({"base":BASE_SHA,"extension":digest(mf),"phase":PHASE})
        self.extension_sha=digest(mf)
        self.shards=list(self.base.shards)
        expected={voice_id(n,s):(lang,n,s,pron) for lang,rows in NEW.items() for n,s,pron in rows}
        for row in m["shards"]:
            v=row["identity"]["voice"]
            if v not in expected:raise ValueError("Unexpected or duplicate extension profile")
            lang,n,s,pron=expected.pop(v);source=m["assets"]["kokoro"] if n=="kokoro" else m["assets"]["piper"][n]
            ident=new_identity(lang,n,s,pron,source,self.man["phonePlanSha256"])
            f,meta,verified=read_shard(extension/"shards"/canonical_hash(ident),ident,len(self.tokens),self.man["lookup"])
            if row!=verified:raise ValueError("Changed extension shard manifest")
            self.shards.append((f,meta))
        if expected:raise ValueError("Incomplete extension")
        self.groups={};self.voices=set();self.rows=0
        for i,(_,rows) in enumerate(self.shards):
            for j,r in enumerate(rows):
                self.groups.setdefault((r["lang"],r["label"],r["condition"]),{}).setdefault(r["voice"],[]).append((i,j))
                self.voices.add(r["voice"]);self.rows+=1
        self.labels={lang:[l for ln,l in LABELS if ln==lang and l!=UNKNOWN] for lang in LANGS}
        for lang in LANGS:
            for label in self.labels[lang]+[UNKNOWN]:
                for c in ("clean","phone12db"):
                    if (lang,label,c) not in self.groups:raise ValueError("Missing balanced group")
    def example(self,loc):
        k,i=loc;f,meta=self.shards[k];r=meta[i]
        return np.asarray(f[r["offset"]:r["offset"]+r["frames"]],dtype=np.float32),r
    def batch(self,step):
        rng=np.random.default_rng(SEED+step);locs=[]
        for lang in LANGS:
            # Cycle supported labels rather than sampling dominant unknowns.
            # Every third supported slot becomes unknown; do not omit negatives.
            for j in range(2):
                if j==1 and step%3!=0:label=UNKNOWN
                else:
                    # Deterministic label coverage with phase offset across languages.
                    label=self.labels[lang][(step*2+j+LANGS.index(lang)*7)%len(self.labels[lang])]
                cond="clean" if step<128 and rng.random()<.75 else ("clean" if rng.random()<.5 else "phone12db")
                g=self.groups[(lang,label,cond)]
                voices=sorted(g);v=voices[int(rng.integers(len(voices)))];pool=g[v]
                locs.append(pool[int(rng.integers(len(pool)))])
        rng.shuffle(locs)
        return collate([self.example(x) for x in locs]),locs

def loss_for(model,batch):
    f,l,lang,y,p,pl=batch
    phon,logits,count=model(f,l,lang)
    ctc=nn.functional.ctc_loss(phon.log_softmax(-1).transpose(0,1),p,count,pl,blank=0,zero_infinity=False)
    intent=nn.functional.cross_entropy(logits,y)
    return intent+ctc,intent,ctc

def save(path,model,opt,step,corpus):
    tmp=path.with_suffix(".tmp")
    torch.save({"architecture":ARCH,"phase":PHASE,"corpusSha256":corpus.sha,
        "tokens":corpus.tokens,"dimensions":DIMS,"step":step,"model":model.state_dict(),
        "optimizer":opt.state_dict(),"seed":SEED,"labels":[list(x) for x in LABELS]},tmp)
    tmp.replace(path)
    m={"synthetic":True,"phase":PHASE,"architecture":ARCH,"corpusSha256":corpus.sha,"step":step,
       "bytes":path.stat().st_size,"sha256":digest(path),"parameters":parameters(model)}
    mf=path.with_name("checkpoint.json");tmp=mf.with_suffix(".tmp")
    tmp.write_text(json.dumps(m,indent=2),encoding="utf8");tmp.replace(mf)
    print("OA_MORE_CHECKPOINT "+json.dumps(m),flush=True)

def resume(path,model,opt,c):
    m=json.loads(path.with_name("checkpoint.json").read_text(encoding="utf8"))
    if path.stat().st_size>800*1024*1024 or digest(path)!=m["sha256"]:raise ValueError("Changed checkpoint")
    state=torch.load(path,map_location="cpu",weights_only=True)
    if state["architecture"]!=ARCH or state["phase"]!=PHASE or state["corpusSha256"]!=c.sha or state["tokens"]!=c.tokens or state["dimensions"]!=DIMS or state["seed"]!=SEED or state["labels"]!=[list(x) for x in LABELS]:raise ValueError("Checkpoint identity mismatch")
    step=state["step"]
    if type(step) is not int or not 0<=step<=STEPS or step!=m["step"]:raise ValueError("Invalid checkpoint step")
    model.load_state_dict(state["model"],strict=True);opt.load_state_dict(state["optimizer"])
    if any(not bool(torch.isfinite(p).all()) for p in model.parameters()):raise ValueError("Invalid checkpoint values")
    return step

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for x in ("base","extension","initial","out"):p.add_argument("--"+x,type=Path,required=True)
    p.add_argument("--resume",type=Path)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=Combined(a.base,a.extension);a.out.mkdir(parents=True,exist_ok=False)
    model=SequenceModel(len(c.tokens),**DIMS).cpu();opt=torch.optim.AdamW(model.parameters(),lr=.00018,weight_decay=.001)
    if a.resume:start=resume(a.resume,model,opt,c)
    else:
        if digest(a.initial)!=ORIGINAL_CHECKPOINT:raise ValueError("Changed original 192-step checkpoint")
        if restore(a.initial,model,opt,c.base)!=192:raise ValueError("Wrong initial training step")
        start=0
    print("OA_MORE_TRAIN_START "+json.dumps({"parameters":parameters(model),"voices":len(c.voices),"rows":c.rows,
        "baseSha256":BASE_SHA,"extensionSha256":c.extension_sha,"corpusSha256":c.sha,"phase":PHASE,"resumeStep":start}),flush=True)
    model.train();t=time.perf_counter();last=[];unique=set()
    for step in range(start,STEPS):
        torch.manual_seed(SEED+step)
        batch,locs=c.batch(step);unique.update(locs)
        for group in opt.param_groups:group["lr"]=.00018*(1-.65*step/STEPS)
        total,intent,ctc=loss_for(model,batch)
        if not bool(torch.isfinite(total)):raise ValueError("Nonfinite objective")
        opt.zero_grad(set_to_none=True);total.backward();nn.utils.clip_grad_norm_(model.parameters(),5.0);opt.step()
        last.append((float(total.detach()),float(intent.detach()),float(ctc.detach())))
        if step==start or (step+1)%32==0:
            print("OA_MORE_STEP "+json.dumps({"step":step+1,"steps":STEPS,"loss":np.mean(last,axis=0).tolist(),
                "uniqueExamplesThisRun":len(unique),"elapsedSeconds":round(time.perf_counter()-t,2)}),flush=True);last=[]
        if (step+1)%SAVE_EVERY==0:save(a.out/"checkpoint.pt",model,opt,step+1,c)
    if start==STEPS:save(a.out/"checkpoint.pt",model,opt,start,c)
    model.eval();torch.save(model.state_dict(),a.out/"weights.pt")
    m={"synthetic":True,"architecture":ARCH,"dimensions":DIMS,"parameters":parameters(model),"steps":192+STEPS,
       "additionalSteps":STEPS,"phase":PHASE,"batch":BATCH,"seed":SEED,"tokens":c.tokens,
       "labels":[list(x) for x in LABELS],"lexicon":c.man["lexicon"],"corpusSha256":c.sha,
       "baseSha256":BASE_SHA,"extensionSha256":c.extension_sha,"initialCheckpointSha256":ORIGINAL_CHECKPOINT,
       "initialWeightsSha256":ORIGINAL_WEIGHTS,"weightsSha256":digest(a.out/"weights.pt"),
       "scoreFloor":MIN_SCORE,"marginFloor":MIN_MARGIN,"elapsedSeconds":round(time.perf_counter()-t,2),
       "limitations":"Bounded continued training; no independent V9 or release acceptance."}
    (a.out/"manifest.json").write_text(json.dumps(m,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_MORE_TRAIN "+json.dumps({k:v for k,v in m.items() if k not in ("tokens","labels","lexicon")}),flush=True)
if __name__=="__main__":main()
