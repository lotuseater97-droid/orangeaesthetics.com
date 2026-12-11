"""Learn a bounded sequence-position residual; retained V9 is immutable."""
import argparse,base64,hashlib,json,time
from pathlib import Path
import numpy as np
import torch
from torch import nn
BASE="e0f0bb479e54054ffa96ee1bfe40413276e1986f9585c5b03a9ff2875977f9e2"
OPT="c7fe2991d4d3d54fd138f2af9cbf66cd4df15b64ac94c2808a648951d6b3d04e"
TRAIN="543fb760edd2feb19609eb2fa3579a7182e8dfc4009d2e2a592129d91133086d"
PAIRS="8f2c307d680619b5ddeec202b1456511db96a61654d5010d4027425575df81c2"
SEED=20261325
EPOCHS=12
def sha(b):return hashlib.sha256(b).hexdigest()
def write(p,x):p.write_text(json.dumps(x,ensure_ascii=False),encoding="utf8")

class Residual(nn.Module):
    def __init__(self,labels):
        super().__init__();self.layers=nn.Sequential(nn.Linear(2048,48),nn.ReLU(),nn.Dropout(.1),nn.Linear(48,labels))
        nn.init.zeros_(self.layers[-1].weight);nn.init.zeros_(self.layers[-1].bias)
    def forward(self,x):return 3*torch.tanh(self.layers(x))

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("data","prior","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    m=json.loads((a.data/"manifest.json").read_text());r=(a.data/"train.json").read_bytes();pr=(a.data/"pairs.json").read_bytes()
    if m.get("schema")!="oa-context-order-train-v1" or m.get("canExecute") is not False or m["baseWeightsSha256"]!=BASE or m["sourceTrainSha256"]!=TRAIN or m["sourcePairsSha256"]!=PAIRS or sha(r)!=m["trainSha256"] or sha(pr)!=PAIRS:raise ValueError("Changed ordered train lineage")
    rows=json.loads(r);pairs=json.loads(pr);labels=m["labels"];u=labels.index("unknown")
    if len(rows)!=22296 or len(pairs)!=192:raise ValueError("Changed corpus")
    prior=json.loads((a.prior/"model.json").read_text());raw=base64.b64decode(prior["weights"],validate=True);cp=a.prior/"optimizer-checkpoint.pt"
    if sha(raw)!=BASE or sha(cp.read_bytes())!=OPT or prior["trainSha256"]!=TRAIN or prior["labels"]!=labels:raise ValueError("Changed frozen V9")
    old=nn.Sequential(nn.Linear(2048,96),nn.ReLU(),nn.Dropout(.12),nn.Linear(96,len(labels)))
    arr=np.frombuffer(raw,dtype="<f4");i=0
    with torch.no_grad():
        for par in old.parameters():
            n=par.numel();par.copy_(torch.from_numpy(arr[i:i+n].copy()).reshape(par.shape));i+=n
    saved=torch.load(cp,map_location="cpu",weights_only=True)
    if i!=len(arr) or saved["weightsSha256"]!=BASE or saved["trainSha256"]!=TRAIN or any(not torch.equal(v,saved["model"][k]) for k,v in old.state_dict().items()):raise ValueError("Changed old exact optimizer/weights")
    old.eval();old.requires_grad_(False)
    x=np.zeros((len(rows),2048),np.float32);q=np.zeros_like(x);y=np.zeros((len(rows),len(labels)),np.float32)
    for i,row in enumerate(rows):
        for field,v in (("ids",x),("orderIds",q)):
            ids=row[field]
            if not ids or len(set(ids))!=len(ids) or any(type(j) is not int or not 0<=j<2048 for j in ids):raise ValueError("Invalid ordered feature row")
            v[i,ids]=1/np.sqrt(len(ids))
        for lab in row["labels"]:y[i,labels.index(lab)]=1
    x=torch.from_numpy(x);q=torch.from_numpy(q);y=torch.from_numpy(y)
    with torch.no_grad():base=old(x)
    pos=[];neg=[];intent=[]
    for row in pairs:
        i,j=row["positive"],row["negative"];lab=row["intent"]
        if not 20760<=i<j<len(rows) or rows[i]["labels"]!=[lab] or rows[j]["labels"]!=["unknown"] or rows[i]["lang"]!=row["lang"] or rows[j]["lang"]!=row["lang"]:raise ValueError("Changed contrast pair")
        pos.append(i);neg.append(j);intent.append(labels.index(lab))
    pos=torch.tensor(pos);neg=torch.tensor(neg);intent=torch.tensor(intent)
    model=Residual(len(labels));opt=torch.optim.AdamW(model.parameters(),lr=.001,weight_decay=.001);initial={k:v.clone() for k,v in model.state_dict().items()}
    weights=((len(rows)-y.sum(0))/y.sum(0).clamp(min=1)).sqrt().clamp(1,5)
    rng=np.random.default_rng(SEED);steps=0;pair_presentations=0;start=time.perf_counter()
    a.out.mkdir(parents=True,exist_ok=False)
    for ep in range(EPOCHS):
        model.train();order=rng.permutation(len(rows));n=(len(order)+127)//128
        pairparts=np.array_split(rng.permutation(len(pairs)),n);losses=[]
        for ix,pi in zip(np.array_split(order,n),pairparts):
            delta=model(q[ix]);z=base[ix]+delta
            loss=nn.functional.binary_cross_entropy_with_logits(z,y[ix],pos_weight=weights)+.10*delta.square().mean()
            # Preserve strong correct old train predictions, allow correction
            # when the old model disagrees with a labeled train example.
            good=(base[ix].sigmoid()>=.85)==y[ix].bool()
            loss=loss+.15*(delta.square()*good).sum()/good.sum().clamp(min=1)
            if len(pi):
                zp=base[pos[pi]]+model(q[pos[pi]]);zn=base[neg[pi]]+model(q[neg[pi]])
                c=intent[pi,None];mp=zp.gather(1,c).squeeze(1)-zp[:,u];mn=zn[:,u]-zn.gather(1,c).squeeze(1)
                loss=loss+.35*(nn.functional.softplus(2-mp).mean()+nn.functional.softplus(2-mn).mean());pair_presentations+=len(pi)
            if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite ordered residual")
            opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True);opt.step();steps+=1;losses.append(float(loss.detach()))
        print("OA_CONTEXT_ORDER_EPOCH "+json.dumps({"epoch":ep+1,"steps":steps,"loss":sum(losses)/len(losses)}),flush=True)
    if pair_presentations!=EPOCHS*len(pairs) or all(torch.equal(v,model.state_dict()[k]) for k,v in initial.items()) or sha(cp.read_bytes())!=OPT:raise ValueError("No learned residual or changed retained optimizer")
    model.eval();blob=np.concatenate([p.detach().numpy().astype("<f4").ravel() for p in model.parameters()]).tobytes()
    checkpoint=a.out/"optimizer-checkpoint.pt";torch.save({"model":model.state_dict(),"optimizer":opt.state_dict(),"epochs":EPOCHS,"steps":steps,"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"baseWeightsSha256":BASE,"trainSha256":m["trainSha256"],"canExecute":False},checkpoint)
    result={"synthetic":True,"schema":"oa-context-ordered-residual-v1","canExecute":False,"baseWeightsSha256":BASE,"baseOptimizerSha256":OPT,"dimension":2048,"width":48,"labels":labels,"parameters":len(blob)//4,"weightsSha256":sha(blob),"weights":base64.b64encode(blob).decode(),"optimizerSha256":sha(checkpoint.read_bytes()),"trainSha256":m["trainSha256"],"sourceTrainSha256":TRAIN,"epochs":EPOCHS,"steps":steps,"trainRows":len(rows),"distinctTextRows":m["distinctTextRows"],"pairPresentations":pair_presentations,"elapsedSeconds":round(time.perf_counter()-start,2)}
    write(a.out/"model.json",result)
    with torch.no_grad():write(a.out/"parity.json",[{"lang":rows[i]["lang"],"text":rows[i]["text"],"logits":model(q[i:i+1])[0].tolist()} for i in (0,1,999,20760,20761,21142,21143)])
    print("OA_CONTEXT_ORDER_TRAIN "+json.dumps({k:v for k,v in result.items() if k!="weights"}),flush=True)
if __name__=="__main__":main()
