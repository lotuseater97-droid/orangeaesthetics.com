"""Own bilingual context candidate with conflicting new gradients constrained by both old training replay languages."""
import argparse,base64,hashlib,json,time
from pathlib import Path
import os
for key in ("OPENBLAS_NUM_THREADS","OMP_NUM_THREADS","MKL_NUM_THREADS"):os.environ[key]="2"
import numpy as np
import torch
from torch import nn
from oa_context_replay_constraint import protect
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--initial",type=Path,required=True);p.add_argument("--data",type=Path,required=True);p.add_argument("--preferred",type=Path,required=True);p.add_argument("--alternate",type=Path,required=True);p.add_argument("--out",type=Path,required=True);a=p.parse_args()
    torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(20261304)
    m=json.loads((a.data/"manifest.json").read_text());rows=json.loads((a.data/"train.json").read_text())
    if m["synthetic"] is not True or m["schema"]!="oa-own-dialogue-mlp-v2" or (m["dimension"],m["width"])!=(2048,96) or not 0<len(rows)<=23000 or len(rows)!=m["trainRows"]:raise ValueError("Invalid corpus")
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
    if hashlib.sha256(raw).hexdigest()!="44c718233271635184de0c83d99f730f80acd533a371389d5f6fb5f7b0550c48" or m["initialWeightsSha256"]!=prior["weightsSha256"] or prior["labels"]!=labels or len(raw)!=197771*4:raise ValueError("Changed initial learned weights")
    arr=np.frombuffer(raw,dtype="<f4");offset=0
    with torch.no_grad():
        for par in model.parameters():
            n=par.numel();par.copy_(torch.from_numpy(arr[offset:offset+n].copy()).reshape(par.shape));offset+=n
    if offset!=len(arr) or not np.isfinite(arr).all():raise ValueError("Invalid initial learned weights")
    # Replay English soft targets from the exact previous model, without held data.
    import copy
    teacher=copy.deepcopy(model).eval()
    if m.get("replayRows")!=18600:raise ValueError("Changed exact replay corpus")
    replay=torch.arange(len(rows))<m["replayRows"]
    # All teacher selection is made on labeled TRAIN rows, not held scores.
    def retained(path,pin):
        j=json.loads(path.read_text(encoding="utf8"));raw=base64.b64decode(j["weights"],validate=True)
        if hashlib.sha256(raw).hexdigest()!=pin or j["labels"]!=labels:raise ValueError("Changed retained teacher")
        result=copy.deepcopy(teacher);values=np.frombuffer(raw,dtype="<f4");offset=0
        with torch.no_grad():
            for p in result.parameters():
                k=p.numel();p.copy_(torch.from_numpy(values[offset:offset+k].copy()).reshape(p.shape));offset+=k
        if offset!=len(values):raise ValueError("Changed teacher dimensions")
        return result.eval()
    preferred=retained(a.preferred,"6015af9a0b68f3edeffa003d58a1ad57d1170a702baf952c7dc63cf644369ce9")
    alternate=retained(a.alternate,"0e4c7c396aa8219013b97c6db1c9062fddd440de21930e766427230eec7ca660")
    with torch.no_grad():
        logits=torch.stack([f(x) for f in (teacher,preferred,alternate)])
        errors=nn.functional.binary_cross_entropy_with_logits(logits,y[None].expand_as(logits),reduction="none").mean(-1)
        selected=errors.argmin(0)
        prior_logits=logits[selected,torch.arange(len(rows))]
        choices=torch.bincount(selected[replay],minlength=3).tolist()
    opt=torch.optim.AdamW(model.parameters(),lr=.00035,weight_decay=.001)
    checkpoint=a.initial.parent/"optimizer-checkpoint.pt"
    if hashlib.sha256(checkpoint.read_bytes()).hexdigest()!="43b6f3f8da4a876ab7436883ce0c9a91bca2e48c9512d4ecfd8b9c14b121e11d":raise ValueError("Changed prior factorized optimizer")
    saved=torch.load(checkpoint,map_location="cpu",weights_only=True)
    if saved["weightsSha256"]!=prior["weightsSha256"] or saved["trainSha256"]!=m["priorTrainSha256"] or saved["epochs"]!=24:raise ValueError("Changed factorized lineage")
    if set(saved["model"])!=set(model.state_dict()) or any(not torch.equal(v,model.state_dict()[k]) for k,v in saved["model"].items()):raise ValueError("Changed exact optimizer model state")
    opt.load_state_dict(saved["optimizer"])
    if m["priorTrainSha256"]!="0b99e6658f5cca794e01755c465d28afdb426b0f79e1af44bd659853ae8ad9ff" or len(rows)!=20760:raise ValueError("Changed exact new training corpus")
    for group in opt.param_groups:group["lr"]=.00010
    pos=y.sum(0);weights=((len(rows)-pos)/pos.clamp(min=1)).sqrt().clamp(1,5)
    rng=np.random.default_rng(20261304);t=time.perf_counter()
    ids_en=np.array([i for i,r in enumerate(rows) if i<m["replayRows"] and r["lang"]=="en"])
    ids_es=np.array([i for i,r in enumerate(rows) if i<m["replayRows"] and r["lang"]=="es"])
    ids_new=np.arange(m["replayRows"],len(rows))
    a.out.mkdir(parents=True,exist_ok=False)
    params=list(model.parameters());projected=skipped=0
    for ep in range(24):
        losses=[];n=max((len(ids_en)+63)//64,(len(ids_es)+63)//64,(len(ids_new)+63)//64)
        enparts=np.array_split(rng.permutation(ids_en),n);esparts=np.array_split(rng.permutation(ids_es),n);newparts=np.array_split(rng.permutation(ids_new),n)
        for enids,esids,newids in zip(enparts,esparts,newparts):
            if not len(enids) or not len(esids) or not len(newids):raise ValueError("Incomplete language replay")
            opt.zero_grad(set_to_none=True)
            old_losses=[];old_grads=[]
            for ids in (enids,esids):
                z=model(x[ids]);loss=nn.functional.binary_cross_entropy_with_logits(z,y[ids],pos_weight=weights)+1.5*nn.functional.mse_loss(z,prior_logits[ids])
                old_losses.append(loss.detach());old_grads.append(torch.autograd.grad(loss,params))
            z=model(x[newids]);truth=y[newids].bool()
            per=nn.functional.binary_cross_entropy_with_logits(z,y[newids],pos_weight=weights,reduction="none").mean(1)
            yes=z.masked_fill(~truth,1e4).amin(1);no=z.masked_fill(truth,-1e4).amax(1)
            # Hardness comes exclusively from train-row margin violations.
            # A bounded equal-weight floor retains ordinary examples.
            hard=.5+torch.sigmoid((3.4692+no-yes).detach())
            loss=(per*hard).sum()/hard.sum().clamp(min=1e-6)
            # Train-only feature masking encourages paraphrase robustness rather
            # than dependence on one hashed word/character n-gram. Full text
            # targets remain intact; inference and safety thresholds unchanged.
            masked=x[newids]*(torch.rand_like(x[newids])>=.12)
            masked=masked/masked.norm(dim=1,keepdim=True).clamp(min=1e-6)
            corrupted=model(masked)
            robust=nn.functional.binary_cross_entropy_with_logits(corrupted,y[newids],pos_weight=weights)
            consistency=nn.functional.mse_loss(corrupted,z.detach())
            loss=loss+.25*nn.functional.softplus(3.4692+no-yes).mean()+.35*robust+.10*consistency
            ng,changed,dropped=protect(torch.autograd.grad(loss,params),old_grads);projected+=changed;skipped+=dropped
            for param,en_grad,es_grad,novel_grad in zip(params,*old_grads,ng):param.grad=(en_grad+es_grad)*.55+.40*novel_grad
            nn.utils.clip_grad_norm_(params,5.,error_if_nonfinite=True);opt.step()
            losses.append(float((old_losses[0]+old_losses[1])*.5+.5*loss.detach()))
        if (ep+1)%6==0:
            path=a.out/"partial-optimizer.pt";tmp=path.with_suffix(".tmp");torch.save({"synthetic":True,"epoch":ep+1,"model":model.state_dict(),"optimizer":opt.state_dict(),"trainSha256":m["trainSha256"],"initialWeightsSha256":m["initialWeightsSha256"],"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state},tmp);tmp.replace(path)
        if ep==0 or (ep+1)%5==0:print("OA_CONTEXT_V8_EPOCH "+json.dumps({"epoch":ep+1,"loss":sum(losses)/len(losses),"projected":projected,"droppedNovel":skipped}),flush=True)
    model.eval();arrays=[p.detach().cpu().numpy().astype("<f4").ravel() for p in model.parameters()];blob=np.concatenate(arrays).astype("<f4").tobytes()
    bundle={**m,"parameters":len(blob)//4,"weightsSha256":hashlib.sha256(blob).hexdigest(),"weights":base64.b64encode(blob).decode(),"epochs":24,"projectedBatches":projected,"droppedNovelBatches":skipped,"trainingMethod":"dual-language-projected-train-teacher-replay-v8","trainTeacherChoices":choices,"elapsedSeconds":round(time.perf_counter()-t,3)}
    (a.out/"model.json").write_text(json.dumps(bundle),encoding="utf8")
    checkpoint=a.out/"optimizer-checkpoint.pt"
    torch.save({"synthetic":True,"model":model.state_dict(),"optimizer":opt.state_dict(),"epochs":24,"trainSha256":m["trainSha256"],"initialWeightsSha256":m["initialWeightsSha256"],"weightsSha256":bundle["weightsSha256"],"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state},checkpoint)
    (a.out/"optimizer-checkpoint.sha256").write_text(hashlib.sha256(checkpoint.read_bytes()).hexdigest()+"  optimizer-checkpoint.pt\n",encoding="utf8")
    print("OA_CONTEXT_V8_TRAIN "+json.dumps({k:v for k,v in bundle.items() if k!="weights"}),flush=True)
if __name__=="__main__":main()
