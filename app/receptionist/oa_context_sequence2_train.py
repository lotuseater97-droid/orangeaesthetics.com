"""Independent character-sequence veto. Own learned embeddings/convolution.
Uses only training rows and reserved contrast pairs, never held data."""
import argparse,base64,hashlib,json,time,unicodedata
from pathlib import Path
import numpy as np
import torch
from torch import nn
ALPHABET="abcdefghijklmnopqrstuvwxyz0123456789áéíóúüñ ¿?¡!.,;:-'\"/()";MAX=160;EMB=12;CH=24;K=5;EPOCHS=6;SEED=20262001;INTENTS=("price","service_request")
BASE="e9a1c7d697d6ecf4af3419d01c61c4e30bb929ac121cb9a8c330144e33b02d4b"
OPT="6deb045050ae70fe43b098159a832d60d4adf51e04e38e51b29668c96009fe69"
OLD="cdc30867003910f9fda27fd167cfb42e4155617126ba490d2985fac43df77a42"
PREVIOUS_WEIGHTS="1819c64721d937601e1a8e3c193c788c3aa7fd6023c4165926a14d2b5c67eb30"
PREVIOUS_OPTIMIZER="8fe19fd6232ead1c87daa5da809cb4ee4f218411b854e6110bd9545a781b16c2"
REPLAY=23826
def sha(b):return hashlib.sha256(b).hexdigest()
def write(p,x):p.write_text(json.dumps(x,ensure_ascii=False,separators=(",",":")),encoding="utf8")
def encode(text):
    text=unicodedata.normalize("NFC",text).lower()[:MAX]
    ids=[ALPHABET.index(c)+2 if c in ALPHABET else 1 for c in text]
    n=max(K,len(ids));return ids+[0]*(MAX-len(ids)),n
class SequenceVeto(nn.Module):
    def __init__(self):
        super().__init__();self.embedding=nn.Embedding(len(ALPHABET)+2,EMB,padding_idx=0);self.conv=nn.Conv1d(EMB,CH,K);self.out=nn.Linear(CH*4+2,2)
    def forward(self,x,n,lang):
        h=self.conv(self.embedding(x).transpose(1,2)).relu();pos=torch.arange(h.shape[-1],device=x.device)[None,:];length=n[:,None]-K+1
        valid=pos<length;seg=3*pos//length.clamp(min=1)
        pools=[h.masked_fill(~m[:,None,:],0).amax(-1) for m in [valid,*[valid&(seg==i) for i in range(3)]]]
        return self.out(torch.cat([*pools,lang],1))
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("data","out","resume"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    m=json.loads((a.data/"manifest.json").read_text());raw=(a.data/"train.json").read_bytes();pr=(a.data/"pairs.json").read_bytes()
    if m["schema"]!="oa-context-sequence-veto-data-v2" or m["canExecute"] is not False or m["parentOrderWeightsSha256"]!=BASE or m["parentOrderOptimizerSha256"]!=OPT or m["parentTrainSha256"]!=OLD or sha(raw)!=m["trainSha256"] or sha(pr)!=m["pairsSha256"]:raise ValueError("Changed train lineage")
    rows=json.loads(raw);pairs=json.loads(pr)
    if m["replayRows"]!=REPLAY or len(rows)!=m["trainRows"] or len(pairs)!=m["oldPairs"]+m["newPairs"]:raise ValueError("Changed train counts")
    enc=[encode(r["text"]) for r in rows];x=torch.tensor([v[0] for v in enc]);n=torch.tensor([v[1] for v in enc]);lang=nn.functional.one_hot(torch.tensor([("en","es").index(r["lang"]) for r in rows]),2).float()
    y=torch.tensor([[float(r["labels"]==[k]) for k in INTENTS] for r in rows])
    model=SequenceVeto();opt=torch.optim.AdamW(model.parameters(),lr=.0015,weight_decay=.001)
    def blob():return np.concatenate([v.detach().numpy().astype("<f4").ravel() for v in model.parameters()]).tobytes()
    resume=a.resume/"optimizer-checkpoint.pt";pm=json.loads((a.resume/"sequence.json").read_text())
    if sha(resume.read_bytes())!=PREVIOUS_OPTIMIZER or pm["optimizerSha256"]!=PREVIOUS_OPTIMIZER or pm["weightsSha256"]!=PREVIOUS_WEIGHTS or pm["trainSha256"]!=OLD or pm["steps"]!=1496 or pm["canExecute"] is not False:raise ValueError("Changed retained sequence checkpoint")
    saved=torch.load(resume,map_location="cpu",weights_only=True)
    if saved["steps"]!=1496 or saved["trainSha256"]!=OLD or saved["canExecute"] is not False:raise ValueError("Changed recovery metadata")
    model.load_state_dict(saved["model"]);opt.load_state_dict(saved["optimizer"])
    if sha(blob())!=PREVIOUS_WEIGHTS:raise ValueError("Recovered weights mismatch")
    torch.set_rng_state(saved["torchRng"])
    initial=sha(blob());rng=np.random.default_rng();rng.bit_generator.state=saved["numpyRng"];steps=saved["steps"];priorSteps=steps;seen=set();pc=0;start=time.perf_counter()
    pos=[];neg=[];intent=[]
    for r in pairs:
        i,j=r["positive"],r["negative"];k=INTENTS.index(r["intent"])
        if rows[i]["labels"]!=[r["intent"]] or rows[j]["labels"]!=["unknown"]:raise ValueError("Changed pair")
        pos.append(i);neg.append(j);intent.append(k)
    pos=torch.tensor(pos);neg=torch.tensor(neg);intent=torch.tensor(intent)
    def pred(ix):return model(x[ix],n[ix],lang[ix])
    a.out.mkdir(parents=True,exist_ok=False)
    for ep in range(EPOCHS):
        chunks=np.array_split(rng.permutation(len(rows)),(len(rows)+127)//128);parts=np.array_split(rng.permutation(len(pairs)),len(chunks));losses=[]
        for ix,pi in zip(chunks,parts):
            seen.update(int(i) for i in ix if i>=REPLAY)
            z=pred(ix);target=y[ix];row=nn.functional.binary_cross_entropy_with_logits(z,target,reduction="none");weight=torch.where(target>0,1.5,2.);em=torch.tensor(np.where(ix>=REPLAY,3.,1.),dtype=row.dtype)
            loss=((row*weight).mean(-1)*em).sum()/em.sum()
            if len(pi):
                pp=pred(pos[pi]).gather(1,intent[pi,None]).squeeze(1);nnz=pred(neg[pi]).gather(1,intent[pi,None]).squeeze(1)
                threshold=float(np.log(.85/.15))
                loss=loss+.35*(nn.functional.softplus(2-pp+nnz)+nn.functional.softplus(threshold+.7-pp)+nn.functional.softplus(nnz-threshold+.7)).mean();pc+=len(pi)
            opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True);opt.step();steps+=1;losses.append(float(loss.detach()))
        print("OA_CONTEXT_SEQUENCE_EPOCH "+json.dumps({"epoch":ep+1,"steps":steps,"loss":sum(losses)/len(losses),"newRowsSeen":len(seen)}),flush=True)
    b=blob()
    if sha(b)==initial or len(seen)!=m["distinctNewRows"] or pc!=EPOCHS*len(pairs):raise ValueError("Incomplete learning")
    ck=a.out/"optimizer-checkpoint.pt";torch.save({"model":model.state_dict(),"optimizer":opt.state_dict(),"steps":steps,"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"trainSha256":m["trainSha256"],"canExecute":False},ck)
    report={"synthetic":True,"schema":"oa-context-sequence-veto-v1","canExecute":False,"parentOrderWeightsSha256":BASE,"parentOrderOptimizerSha256":OPT,"trainSha256":m["trainSha256"],"alphabet":ALPHABET,"maxLength":MAX,"embedding":EMB,"channels":CH,"kernel":K,"parameters":len(b)//4,"weights":base64.b64encode(b).decode(),"weightsSha256":sha(b),"initialWeightsSha256":initial,"optimizerSha256":sha(ck.read_bytes()),"intents":list(INTENTS),"threshold":.85,"steps":steps,"additionalSteps":steps-priorSteps,"parentSequenceWeightsSha256":PREVIOUS_WEIGHTS,"parentSequenceOptimizerSha256":PREVIOUS_OPTIMIZER,"trainRows":len(rows),"distinctNewRows":len(seen),"pairPresentations":pc,"elapsedSeconds":round(time.perf_counter()-start,2)}
    write(a.out/"sequence.json",report)
    with torch.no_grad():write(a.out/"parity.json",[{"lang":rows[i]["lang"],"text":rows[i]["text"],"logits":pred([i])[0].tolist()} for i in (0,1,999,REPLAY,len(rows)-1)])
    print("OA_CONTEXT_SEQUENCE_TRAIN "+json.dumps({k:v for k,v in report.items() if k!="weights"}),flush=True)
if __name__=="__main__":main()
