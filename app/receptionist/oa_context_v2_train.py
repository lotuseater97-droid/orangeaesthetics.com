"""Own compact nonlinear text model; PyTorch only during training."""
import argparse,base64,hashlib,json,time
from pathlib import Path
import os
for key in ("OPENBLAS_NUM_THREADS","OMP_NUM_THREADS","MKL_NUM_THREADS"):os.environ[key]="2"
import numpy as np
import torch
from torch import nn
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--initial",type=Path,required=True);p.add_argument("--data",type=Path,required=True);p.add_argument("--out",type=Path,required=True);a=p.parse_args()
    torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(20261253)
    m=json.loads((a.data/"manifest.json").read_text());rows=json.loads((a.data/"train.json").read_text())
    if m["synthetic"] is not True or m["schema"]!="oa-own-dialogue-mlp-v2" or (m["dimension"],m["width"])!=(2048,96) or not 0<len(rows)<=20000 or len(rows)!=m["trainRows"]:raise ValueError("Invalid corpus")
    labels=m["labels"];x=np.zeros((len(rows),2048),np.float32);y=np.zeros((len(rows),len(labels)),np.float32)
    for i,r in enumerate(rows):
        ids=r["ids"]
        if not ids or len(set(ids))!=len(ids) or any(type(j) is not int or not 0<=j<2048 for j in ids):raise ValueError("Invalid encoded row")
        x[i,ids]=1/np.sqrt(len(ids))
        for label in r["labels"]:y[i,labels.index(label)]=1
    x=torch.from_numpy(x);y=torch.from_numpy(y)
    model=nn.Sequential(nn.Linear(2048,96),nn.ReLU(),nn.Dropout(.12),nn.Linear(96,len(labels)))
    prior=json.loads(a.initial.read_text(encoding="utf8"))
    raw=base64.b64decode(prior["weights"],validate=True)
    if hashlib.sha256(raw).hexdigest()!="2a678344886397e2bbaa328fbc8bf179884c00a01da9c84621b4058e81bed9a5" or m["initialWeightsSha256"]!=prior["weightsSha256"] or prior["labels"]!=labels or len(raw)!=197771*4:raise ValueError("Changed initial learned weights")
    arr=np.frombuffer(raw,dtype="<f4");offset=0
    with torch.no_grad():
        for par in model.parameters():
            n=par.numel();par.copy_(torch.from_numpy(arr[offset:offset+n].copy()).reshape(par.shape));offset+=n
    if offset!=len(arr) or not np.isfinite(arr).all():raise ValueError("Invalid initial learned weights")
    # Replay English soft targets from the exact previous model, without held data.
    import copy
    teacher=copy.deepcopy(model).eval()
    if m.get("replayRows")!=5400:raise ValueError("Changed exact replay corpus")
    replay=torch.arange(len(rows))<m["replayRows"]
    with torch.no_grad():prior_logits=teacher(x)
    opt=torch.optim.AdamW(model.parameters(),lr=.00035,weight_decay=.001)
    checkpoint=a.initial.parent/"optimizer-checkpoint.pt"
    if hashlib.sha256(checkpoint.read_bytes()).hexdigest()!="8211c35dd4b3a743a6776437cbd8be854e97333409a35eb9c279e963ed258d96":raise ValueError("Changed prior factorized optimizer")
    saved=torch.load(checkpoint,map_location="cpu",weights_only=True)
    if saved["weightsSha256"]!=prior["weightsSha256"] or saved["trainSha256"]!=m["priorTrainSha256"] or saved["epochs"]!=24:raise ValueError("Changed factorized lineage")
    if set(saved["model"])!=set(model.state_dict()) or any(not torch.equal(v,model.state_dict()[k]) for k,v in saved["model"].items()):raise ValueError("Changed exact optimizer model state")
    opt.load_state_dict(saved["optimizer"])
    for group in opt.param_groups:group["lr"]=.00022
    pos=y.sum(0);weights=((len(rows)-pos)/pos.clamp(min=1)).sqrt().clamp(1,5)
    rng=np.random.default_rng(20261253);t=time.perf_counter()
    for ep in range(24):
        losses=[]
        for ids in np.array_split(rng.permutation(len(rows)),max(1,(len(rows)+127)//128)):
            logits=model(x[ids]);loss=nn.functional.binary_cross_entropy_with_logits(logits,y[ids],pos_weight=weights)
            mask=replay[ids]
            if bool(mask.any()):loss=loss+.45*nn.functional.mse_loss(logits[mask],prior_logits[ids][mask])
            fresh=~mask
            if bool(fresh.any()):
                z=logits[fresh];truth=y[ids][fresh].bool();pos=z.masked_fill(~truth,1e4).amin(1);neg=z.masked_fill(truth,-1e4).amax(1)
                loss=loss+.35*nn.functional.softplus(3.4692+neg-pos).mean()
            opt.zero_grad(set_to_none=True);loss.backward();opt.step();losses.append(float(loss.detach()))
        if ep==0 or (ep+1)%5==0:print("OA_CONTEXT_V2_EPOCH "+json.dumps({"epoch":ep+1,"loss":sum(losses)/len(losses)}),flush=True)
    model.eval();arrays=[p.detach().cpu().numpy().astype("<f4").ravel() for p in model.parameters()];blob=np.concatenate(arrays).astype("<f4").tobytes()
    bundle={**m,"parameters":len(blob)//4,"weightsSha256":hashlib.sha256(blob).hexdigest(),"weights":base64.b64encode(blob).decode(),"epochs":24,"elapsedSeconds":round(time.perf_counter()-t,3)}
    a.out.mkdir(parents=True,exist_ok=False);(a.out/"model.json").write_text(json.dumps(bundle),encoding="utf8")
    checkpoint=a.out/"optimizer-checkpoint.pt"
    torch.save({"synthetic":True,"model":model.state_dict(),"optimizer":opt.state_dict(),"epochs":24,"trainSha256":m["trainSha256"],"initialWeightsSha256":m["initialWeightsSha256"],"weightsSha256":bundle["weightsSha256"],"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state},checkpoint)
    (a.out/"optimizer-checkpoint.sha256").write_text(hashlib.sha256(checkpoint.read_bytes()).hexdigest()+"  optimizer-checkpoint.pt\n",encoding="utf8")
    print("OA_CONTEXT_V2_TRAIN "+json.dumps({k:v for k,v in bundle.items() if k!="weights"}),flush=True)
if __name__=="__main__":main()
