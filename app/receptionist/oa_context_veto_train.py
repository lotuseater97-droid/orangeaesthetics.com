"""Train a separate veto from the exact frozen 6774-step intent residual.
It cannot authorize an action, change the old model, or train on held rows."""
import argparse,base64,json,time
from pathlib import Path
import numpy as np
import torch
from torch import nn
from oa_context_order_train import Residual,BASE,OPT,TRAIN,sha,write
ORDER="e9a1c7d697d6ecf4af3419d01c61c4e30bb929ac121cb9a8c330144e33b02d4b"
ORDER_OPT="6deb045050ae70fe43b098159a832d60d4adf51e04e38e51b29668c96009fe69"
OLD_TRAIN="d6507fb1ed0e23a3e1532f8d9f39a38cc9ad2e951bce1a7d318ae24d08740524"
DIM=2048; WIDTH=32; EPOCHS=8; SEED=20261766; INTENTS=("price","service_request")
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("data","prior","order","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    m=json.loads((a.data/"manifest.json").read_text());raw=(a.data/"train.json").read_bytes();pr=(a.data/"pairs.json").read_bytes()
    if m["schema"]!="oa-context-veto-data-v1" or m["canExecute"] is not False or m["parentOrderWeightsSha256"]!=ORDER or m["parentOrderOptimizerSha256"]!=ORDER_OPT or m["parentTrainSha256"]!=OLD_TRAIN or sha(raw)!=m["trainSha256"] or sha(pr)!=m["pairsSha256"]:raise ValueError("Changed train lineage")
    rows=json.loads(raw);pairs=json.loads(pr);labels=m["labels"]
    if len(rows)!=m["trainRows"] or m["replayRows"]!=23314 or len(pairs)!=m["oldPairs"]+m["newPairs"]:raise ValueError("Changed data")
    prior=json.loads((a.prior/"model.json").read_text());b=base64.b64decode(prior["weights"],validate=True)
    if sha(b)!=BASE or sha((a.prior/"optimizer-checkpoint.pt").read_bytes())!=OPT or prior["labels"]!=labels:raise ValueError("Changed base")
    old=nn.Sequential(nn.Linear(DIM,96),nn.ReLU(),nn.Dropout(.12),nn.Linear(96,len(labels)));arr=np.frombuffer(b,dtype="<f4");i=0
    with torch.no_grad():
        for par in old.parameters():
            n=par.numel();par.copy_(torch.from_numpy(arr[i:i+n].copy()).reshape(par.shape));i+=n
    if i!=len(arr):raise ValueError("Changed frozen shape")
    old.eval();old.requires_grad_(False)
    om=json.loads((a.order/"model.json").read_text());ob=base64.b64decode(om["weights"],validate=True);op=a.order/"optimizer-checkpoint.pt"
    if sha(ob)!=ORDER or sha(op.read_bytes())!=ORDER_OPT or om["trainSha256"]!=OLD_TRAIN:raise ValueError("Changed residual")
    state=torch.load(op,map_location="cpu",weights_only=True);res=Residual(len(labels));res.load_state_dict(state["model"],strict=True)
    def blob(net):return np.concatenate([v.detach().numpy().astype("<f4").ravel() for v in net.parameters()]).tobytes()
    if sha(blob(res))!=ORDER or state["steps"]!=6774:raise ValueError("Changed exact residual model")
    res.eval();res.requires_grad_(False)
    x=np.zeros((len(rows),DIM),np.float32);q=np.zeros_like(x);y=np.zeros((len(rows),2),np.float32);lang=np.zeros((len(rows),2),np.float32)
    for i,r in enumerate(rows):
        for f,v in (("ids",x),("orderIds",q)):
            ix=r[f]
            if not ix or len(set(ix))!=len(ix) or any(type(j) is not int or not 0<=j<DIM for j in ix):raise ValueError("Invalid train row")
            v[i,ix]=1/np.sqrt(len(ix))
        lang[i,("en","es").index(r["lang"])]=1
        for j,k in enumerate(INTENTS):y[i,j]=float(r["labels"]==[k])
    x=torch.from_numpy(x);q=torch.from_numpy(q);y=torch.from_numpy(y);lang=torch.from_numpy(lang)
    with torch.no_grad():z=old(x)+res(q);features=torch.cat((q,z,lang),dim=1)
    width=features.shape[1];net=nn.Sequential(nn.Linear(width,WIDTH),nn.ReLU(),nn.Linear(WIDTH,2))
    initial=sha(blob(net));opt=torch.optim.AdamW(net.parameters(),lr=.001,weight_decay=.002)
    rng=np.random.default_rng(SEED);steps=0;seen=set();pair_count=0;start=time.perf_counter()
    pos=[];neg=[];intent=[]
    for r in pairs:
        i,j=r["positive"],r["negative"];k=INTENTS.index(r["intent"])
        if rows[i]["labels"]!=[r["intent"]] or rows[j]["labels"]!=["unknown"]:raise ValueError("Changed pair")
        pos.append(i);neg.append(j);intent.append(k)
    pos=torch.tensor(pos);neg=torch.tensor(neg);intent=torch.tensor(intent)
    a.out.mkdir(parents=True,exist_ok=False)
    for ep in range(EPOCHS):
        chunks=np.array_split(rng.permutation(len(rows)),(len(rows)+127)//128);parts=np.array_split(rng.permutation(len(pairs)),len(chunks));losses=[]
        for ix,pi in zip(chunks,parts):
            seen.update(int(i) for i in ix if i>=23314)
            zz=net(features[ix]);target=y[ix];row=nn.functional.binary_cross_entropy_with_logits(zz,target,reduction="none")
            # Prioritize abstention on negatives; retain positive examples explicitly.
            weight=torch.where(target>0,1.5,2.0);em=torch.tensor(np.where(ix>=23314,3.,1.),dtype=row.dtype)
            loss=((row*weight).mean(-1)*em).sum()/em.sum()
            if len(pi):
                pp=net(features[pos[pi]]).gather(1,intent[pi,None]).squeeze(1)
                nnz=net(features[neg[pi]]).gather(1,intent[pi,None]).squeeze(1)
                loss=loss+.35*(nn.functional.softplus(2-pp+nnz)+nn.functional.softplus(nnz+1.5)).mean();pair_count+=len(pi)
            opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step();steps+=1;losses.append(float(loss.detach()))
        print("OA_CONTEXT_VETO_EPOCH "+json.dumps({"epoch":ep+1,"steps":steps,"loss":sum(losses)/len(losses),"newRowsSeen":len(seen)}),flush=True)
    b=blob(net)
    if sha(b)==initial or len(seen)!=m["distinctNewRows"] or pair_count!=EPOCHS*len(pairs) or any(p.grad is not None for p in [*old.parameters(),*res.parameters()]):raise ValueError("Incomplete learning")
    checkpoint=a.out/"optimizer-checkpoint.pt";torch.save({"model":net.state_dict(),"optimizer":opt.state_dict(),"steps":steps,"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"baseWeightsSha256":BASE,"parentOrderWeightsSha256":ORDER,"parentOrderOptimizerSha256":ORDER_OPT,"trainSha256":m["trainSha256"],"canExecute":False},checkpoint)
    report={"synthetic":True,"schema":"oa-context-veto-v1","canExecute":False,"baseWeightsSha256":BASE,"parentOrderWeightsSha256":ORDER,"parentOrderOptimizerSha256":ORDER_OPT,"trainSha256":m["trainSha256"],"dimension":width,"width":WIDTH,"parameters":len(b)//4,"weights":base64.b64encode(b).decode(),"weightsSha256":sha(b),"initialWeightsSha256":initial,"optimizerSha256":sha(checkpoint.read_bytes()),"intents":list(INTENTS),"threshold":.85,"steps":steps,"trainRows":len(rows),"distinctNewRows":len(seen),"pairPresentations":pair_count,"elapsedSeconds":round(time.perf_counter()-start,2)}
    write(a.out/"veto.json",report)
    with torch.no_grad():write(a.out/"parity.json",[{"lang":rows[i]["lang"],"text":rows[i]["text"],"logits":net(features[i:i+1])[0].tolist()} for i in (0,1,999,23314,len(rows)-1)])
    print("OA_CONTEXT_VETO_TRAIN "+json.dumps({k:v for k,v in report.items() if k!="weights"}),flush=True)
if __name__=="__main__":main()
