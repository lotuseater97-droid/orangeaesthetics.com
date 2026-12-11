"""Continue exact order residual optimizer with distinct request-family margins."""
import argparse,base64,hashlib,json,time
from pathlib import Path
import numpy as np
import torch
from torch import nn
from oa_context_order_train import Residual,BASE,OPT,TRAIN,sha,write
ORDER="10d54529384b215d2a4d503ee588ffc51066597f9bdab1f0e2928f22440d6c71"
ORDER_OPT="b65db4035e0fbd46413662be52c9cd70d168e2e1cea81f9061063be84673a676"
OLD_TRAIN="c55cd84c63233ded5315319c698aac84da7af293e40cce8f1c11a93be3667c29"
SEED=20261566
EPOCHS=6
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("data","prior","order","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    m=json.loads((a.data/"manifest.json").read_text());raw=(a.data/"train.json").read_bytes();pr=(a.data/"pairs.json").read_bytes()
    if m.get("schema")!="oa-context-ordered-selectivity-v4" or m.get("canExecute") is not False or m["baseWeightsSha256"]!=BASE or m["parentOrderWeightsSha256"]!=ORDER or m["parentOrderOptimizerSha256"]!=ORDER_OPT or m["parentTrainSha256"]!=OLD_TRAIN or sha(raw)!=m["trainSha256"] or sha(pr)!=m["pairsSha256"]:raise ValueError("Changed new training lineage")
    rows=json.loads(raw);pairs=json.loads(pr);labels=m["labels"];u=labels.index("unknown")
    if len(rows)!=m["trainRows"] or m["replayRows"]!=22802 or m["distinctNewRows"]!=len(rows)-22802 or len(pairs)!=m["oldPairs"]+m["newPairs"]:raise ValueError("Changed train corpus")
    prior=json.loads((a.prior/"model.json").read_text());b=base64.b64decode(prior["weights"],validate=True);cp=a.prior/"optimizer-checkpoint.pt"
    if sha(b)!=BASE or sha(cp.read_bytes())!=OPT or prior["trainSha256"]!=TRAIN or prior["labels"]!=labels:raise ValueError("Changed V9 foundation")
    old=nn.Sequential(nn.Linear(2048,96),nn.ReLU(),nn.Dropout(.12),nn.Linear(96,len(labels)));arr=np.frombuffer(b,dtype="<f4");i=0
    with torch.no_grad():
        for par in old.parameters():
            n=par.numel();par.copy_(torch.from_numpy(arr[i:i+n].copy()).reshape(par.shape));i+=n
    if i!=len(arr):raise ValueError("Changed frozen foundation shape")
    old.eval();old.requires_grad_(False)
    om=json.loads((a.order/"model.json").read_text());ob=base64.b64decode(om["weights"],validate=True);op=a.order/"optimizer-checkpoint.pt"
    if sha(ob)!=ORDER or sha(op.read_bytes())!=ORDER_OPT or om["trainSha256"]!=OLD_TRAIN or om["baseWeightsSha256"]!=BASE:raise ValueError("Changed ordered residual lineage")
    state=torch.load(op,map_location="cpu",weights_only=True)
    model=Residual(len(labels));model.load_state_dict(state["model"],strict=True)
    def blob(net):return np.concatenate([p.detach().numpy().astype("<f4").ravel() for p in net.parameters()]).tobytes()
    if sha(blob(model))!=ORDER or state["steps"]!=4590 or state["epochs"]!=6 or state["trainSha256"]!=OLD_TRAIN:raise ValueError("Changed exact residual optimizer model")
    opt=torch.optim.AdamW(model.parameters(),lr=.00025,weight_decay=.001);opt.load_state_dict(state["optimizer"])
    for g in opt.param_groups:g["lr"]=.00025
    torch.set_rng_state(state["torchRng"]);teacher=Residual(len(labels));teacher.load_state_dict(state["model"],strict=True);teacher.eval();teacher.requires_grad_(False)
    x=np.zeros((len(rows),2048),np.float32);q=np.zeros_like(x);y=np.zeros((len(rows),len(labels)),np.float32)
    for i,r in enumerate(rows):
        for field,v in (("ids",x),("orderIds",q)):
            ix=r[field]
            if not ix or len(set(ix))!=len(ix) or any(type(j) is not int or not 0<=j<2048 for j in ix):raise ValueError("Invalid ordered row")
            v[i,ix]=1/np.sqrt(len(ix))
        for lab in r["labels"]:y[i,labels.index(lab)]=1
    x=torch.from_numpy(x);q=torch.from_numpy(q);y=torch.from_numpy(y)
    with torch.no_grad():base=old(x);reference=base+teacher(q)
    pos=[];neg=[];intent=[]
    for r in pairs:
        i,j=r["positive"],r["negative"];lab=r["intent"]
        if not 20760<=i<j<len(rows) or rows[i]["labels"]!=[lab] or rows[j]["labels"]!=["unknown"] or rows[i]["lang"]!=r["lang"] or rows[j]["lang"]!=r["lang"]:raise ValueError("Changed contrast pair")
        pos.append(i);neg.append(j);intent.append(labels.index(lab))
    pos=torch.tensor(pos);neg=torch.tensor(neg);intent=torch.tensor(intent)
    weights=((len(rows)-y.sum(0))/y.sum(0).clamp(min=1)).sqrt().clamp(1,5)
    rng=np.random.default_rng(SEED);steps=0;presentations=0;seen=set();start=time.perf_counter();a.out.mkdir(parents=True,exist_ok=False)
    for epoch in range(EPOCHS):
        model.train();order=rng.permutation(len(rows));n=(len(order)+127)//128
        parts=np.array_split(rng.permutation(len(pairs)),n);losses=[]
        for ix,pi in zip(np.array_split(order,n),parts):
            seen.update(int(i) for i in ix if i>=22802)
            z=base[ix]+model(q[ix]);row=nn.functional.binary_cross_entropy_with_logits(z,y[ix],pos_weight=weights,reduction="none").mean(-1)
            emphasis=torch.tensor(np.where(ix>=22802,4.,1.),dtype=row.dtype);loss=(row*emphasis).sum()/emphasis.sum()
            # Train-only hard negative selectivity: suppress the most
            # plausible non-unknown label, not merely a paired intent.
            yy=y[ix];unknown=yy[:,u].bool()&(yy.sum(1)==1)
            nonunknown=z.masked_fill(torch.arange(len(labels))[None,:]==u,-1e4).amax(1)
            if bool(unknown.any()):
                bad=nonunknown[unknown];unk=z[unknown,u]
                loss=loss+.25*(nn.functional.softplus(bad-1.1)+nn.functional.softplus(1.5+bad-unk)).mean()
            positive=(~unknown)&(yy.sum(1)==1)
            if bool(positive.any()):
                good=z[positive].masked_fill(~yy[positive].bool(),-1e4).amax(1)
                bad=z[positive].masked_fill(yy[positive].bool(),-1e4).amax(1)
                loss=loss+.15*nn.functional.softplus(1.5-good+bad).mean()
            oldix=torch.tensor(ix<22802)
            if bool(oldix.any()):
                # Preserve strong retained decisions on old train rows.
                t=reference[ix][oldix];good=(t.sigmoid()>=.85)==y[ix][oldix].bool()
                loss=loss+.55*((z[oldix]-t).square()*good).sum()/good.sum().clamp(min=1)
            if len(pi):
                zp=base[pos[pi]]+model(q[pos[pi]]);zn=base[neg[pi]]+model(q[neg[pi]])
                k=intent[pi,None];p=zp.gather(1,k).squeeze(1);bad=zn.gather(1,k).squeeze(1)
                competitors=zp.masked_fill(torch.arange(len(labels))[None,:]==k,-1e4).max(1).values
                # Margin to ALL competing intents and paired reported/withdrawn request.
                contrast=nn.functional.softplus(2-p+competitors)+nn.functional.softplus(2-zn[:,u]+bad)+nn.functional.softplus(2-p+bad)
                e=torch.tensor(np.where(pi>=m["oldPairs"],4.,1.),dtype=contrast.dtype)
                loss=loss+.35*(contrast*e).sum()/e.sum();presentations+=len(pi)
            if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite new family learning")
            opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True);opt.step();steps+=1;losses.append(float(loss.detach()))
        print("OA_CONTEXT_SELECTIVITY_EPOCH "+json.dumps({"epoch":epoch+1,"steps":steps,"loss":sum(losses)/len(losses),"newRowsSeen":len(seen)}),flush=True)
    model.eval();b=blob(model)
    if len(seen)!=m["distinctNewRows"] or presentations!=EPOCHS*len(pairs) or sha(b)==ORDER or sha(op.read_bytes())!=ORDER_OPT or any(p.grad is not None for p in teacher.parameters()):raise ValueError("Incomplete new learned family or changed retained model")
    checkpoint=a.out/"optimizer-checkpoint.pt";torch.save({"model":model.state_dict(),"optimizer":opt.state_dict(),"epochs":EPOCHS,"steps":4590+steps,"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"baseWeightsSha256":BASE,"parentOrderWeightsSha256":ORDER,"parentOrderOptimizerSha256":ORDER_OPT,"trainSha256":m["trainSha256"],"canExecute":False},checkpoint)
    result={"synthetic":True,"schema":"oa-context-ordered-residual-v1","canExecute":False,"baseWeightsSha256":BASE,"baseOptimizerSha256":OPT,"parentOrderWeightsSha256":ORDER,"parentOrderOptimizerSha256":ORDER_OPT,"dimension":2048,"width":48,"labels":labels,"parameters":len(b)//4,"weightsSha256":sha(b),"weights":base64.b64encode(b).decode(),"optimizerSha256":sha(checkpoint.read_bytes()),"trainSha256":m["trainSha256"],"sourceTrainSha256":TRAIN,"epochs":EPOCHS,"steps":steps,"cumulativeSteps":4590+steps,"trainRows":len(rows),"distinctNewRows":len(seen),"newPairs":m["newPairs"],"pairPresentations":presentations,"elapsedSeconds":round(time.perf_counter()-start,2),"trainingObjective":"train-only hard maximum non-unknown false-label and positive all-competitor margin; exact optimizer resume, original guard unchanged"}
    write(a.out/"model.json",result)
    with torch.no_grad():write(a.out/"parity.json",[{"lang":rows[i]["lang"],"text":rows[i]["text"],"logits":model(q[i:i+1])[0].tolist()} for i in (0,1,999,20760,22802,len(rows)-1)])
    print("OA_CONTEXT_SELECTIVITY_TRAIN "+json.dumps({k:v for k,v in result.items() if k!="weights"}),flush=True)
if __name__=="__main__":main()
