"""Own independent masked acoustic representation learner.
Training uses unlabeled feature matrices only. No pretrained replacement.
"""
import argparse,json,math,time,hashlib
from pathlib import Path
from oa_public_text_mask_data import load,write
from oa_full_hybrid_model import torch,nn
from oa_sequence import np,digest,canonical_hash
from oa_human_corpus import LANGS
WIDTH=128
STEPS=640
SEED=20261313

class MaskedAcoustic(nn.Module):
    # Same raw-front/residual widths as joint candidate; separate new weights.
    def __init__(self):
        super().__init__()
        self.front=nn.Conv1d(40,WIDTH,5,stride=2,padding=2)
        self.local=nn.ModuleList([nn.Conv1d(WIDTH,WIDTH,5,padding=2*d,dilation=d,groups=WIDTH) for d in (1,2,4,8)])
        self.mix=nn.ModuleList([nn.Linear(WIDTH,WIDTH) for _ in self.local])
        self.norm=nn.LayerNorm(WIDTH);self.predict=nn.Linear(WIDTH,40)
    def forward(self,f,valid):
        h=self.front(f.transpose(1,2)).transpose(1,2)*valid[:,:,None]
        for c,m in zip(self.local,self.mix):h=(h+nn.functional.gelu(m(c(h.transpose(1,2)).transpose(1,2))))*valid[:,:,None]
        return self.predict(self.norm(h))*valid[:,:,None]

def prepare_batch(arrays,seeds):
    # Pair consecutive original frames. Masks hide BOTH input frames per
    # selected downsampled target; no target frame in the raw input.
    lengths=torch.tensor([len(f) for f in arrays]);n=int((lengths.max()+1)//2)
    x=torch.zeros(len(arrays),2*n,40);valid0=torch.arange(2*n)[None,:]<lengths[:,None]
    for i,f in enumerate(arrays):x[i,:len(f)]=torch.from_numpy(f.copy())
    paired=valid0.reshape(len(arrays),n,2);valid=paired.any(2)
    target=(x.reshape(len(arrays),n,2,40)*paired[:,:,:,None]).sum(2)/paired.sum(2).clamp(min=1)[:,:,None]
    mask=torch.zeros_like(valid)
    for i,seed in enumerate(seeds):
        rng=np.random.default_rng(seed);k=int(valid[i].sum());starts=rng.random(k)<.075
        for j in np.flatnonzero(starts):mask[i,j:min(k,j+5)]=True
        if not bool(mask[i].any()):mask[i,k//2]=True
        if bool(mask[i,:k].all()):mask[i,0]=False
    if not bool(mask.any()) or bool((mask&~valid).any()):raise ValueError("Invalid mask")
    raw=x.masked_fill(mask.repeat_interleave(2,dim=1)[:,:,None],0.)
    return raw,valid,target,mask

def loss_fn(model,arrays,seeds):
    raw,v,target,mask=prepare_batch(arrays,seeds);z=model(raw,v)
    error=nn.functional.smooth_l1_loss(z[mask],target[mask])
    # Temporal gradients on adjacent masked targets only.
    pair=mask[:,1:]&mask[:,:-1]
    delta=nn.functional.l1_loss((z[:,1:]-z[:,:-1])[pair],(target[:,1:]-target[:,:-1])[pair]) if bool(pair.any()) else error*0
    return error+.15*delta

def evaluate(model,rows,arrays,mean):
    model.eval();absolute=baseline=0.;count=frames=0
    with torch.no_grad():
        for i in range(0,len(rows),6):
            rr=rows[i:i+6];seed=[int(canonical_hash(["masked-fixed-dev-v1",r["record"]["id"],r["record"]["lang"]])[:8],16) for r in rr]
            raw,v,target,mask=prepare_batch([arrays[r["key"]] for r in rr],seed)
            z=model(raw,v);absolute+=float((z[mask]-target[mask]).abs().sum())
            baseline+=float((target[mask]-mean).abs().sum());count+=int(mask.sum())*40;frames+=int(mask.sum())
    return {"rows":len(rows),"maskedFrames":frames,"MAE":absolute/count,"trainMeanBaselineMAE":baseline/count}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("data","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    m=load(a.data);records=json.loads((a.data/"masked-records.json").read_text(encoding="utf8"));arrays={}
    with np.load(a.data/"masked-features.npz",allow_pickle=False) as z:
        if set(z.files)!={r["key"] for r in records}:raise ValueError("Changed masked array index")
        for r in records:
            f=z[r["key"]]
            if f.dtype!=np.dtype("<f4") or f.ndim!=2 or f.shape[1]!=40 or not 1<=len(f)<=2052 or not np.isfinite(f).all() or hashlib.sha256(f.tobytes()).hexdigest()!=r["derivedFeatureSha256"]:raise ValueError("Changed masked feature")
            arrays[r["key"]]=f
    pools={(l,p):[r for r in records if (r["record"]["lang"],r["record"]["part"])==(l,p)] for l in LANGS for p in ("train","validation")}
    if any(not v for v in pools.values()):raise ValueError("Missing selected masked pool")
    train=[r for l in LANGS for r in pools[(l,"train")]]
    mean=torch.from_numpy((sum(arrays[r["key"]].sum(0,dtype=np.float64) for r in train)/sum(len(arrays[r["key"]]) for r in train)).astype(np.float32))
    a.out.mkdir(parents=True,exist_ok=False);model=MaskedAcoustic();opt=torch.optim.AdamW(model.parameters(),lr=.0008,weight_decay=.001)
    initial={k:v.clone() for k,v in model.state_dict().items()}
    before={l:evaluate(model,pools[(l,"validation")],arrays,mean) for l in LANGS}
    rng=np.random.default_rng(SEED);decks={l:[] for l in LANGS};seen={l:set() for l in LANGS};losses=[];start=time.perf_counter()
    for step in range(STEPS):
        model.train();rr=[]
        for l in LANGS:
            for _ in range(3):
                if not decks[l]:decks[l]=rng.permutation(len(pools[(l,"train")])).tolist()
                i=decks[l].pop();seen[l].add(i);rr.append(pools[(l,"train")][i])
        seeds=rng.integers(0,2**32,size=len(rr)).tolist();loss=loss_fn(model,[arrays[r["key"]] for r in rr],seeds)
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite masked acoustic learning")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True);opt.step();losses.append(float(loss.detach()))
        if (step+1)%128==0:
            tmp=a.out/"partial.tmp";torch.save({"model":model.state_dict(),"optimizer":opt.state_dict(),"step":step+1,"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":decks,"seen":{l:sorted(v) for l,v in seen.items()},"sourceManifestSha256":digest(a.data/"manifest.json"),"canExecute":False},tmp);tmp.replace(a.out/"checkpoint.pt")
            print("OA_PUBLIC_MASK_STEP "+json.dumps({"step":step+1,"meanLoss":sum(losses)/len(losses),"distinct":{l:len(v) for l,v in seen.items()}}),flush=True);losses=[]
    if any(len(seen[l])!=len(pools[(l,"train")]) for l in LANGS) or all(torch.equal(v,model.state_dict()[k]) for k,v in initial.items()):raise ValueError("Incomplete masked learning")
    after={l:evaluate(model,pools[(l,"validation")],arrays,mean) for l in LANGS}
    w=a.out/"weights.pt";torch.save(model.state_dict(),w)
    result={"schema":"oa-own-masked-acoustic-v1","publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"sourceManifestSha256":digest(a.data/"manifest.json"),"weightsSha256":digest(w),"checkpointSha256":digest(a.out/"checkpoint.pt"),"steps":STEPS,"parameters":sum(p.numel() for p in model.parameters()),"distinctTrainRows":{l:len(seen[l]) for l in LANGS},"distinctTrainHours":{l:sum(pools[(l,"train")][i]["record"]["seconds"] for i in seen[l])/3600 for l in LANGS},"newOriginalHours":0,"before":before,"after":after,"elapsedSeconds":round(time.perf_counter()-start,2),"limitations":"Independent masked reconstruction pretraining on previously selected public original recordings; not ASR accuracy or new hours. No labels in acoustic objective. Separate candidate not transferred until independently compared."}
    write(a.out/"manifest.json",result);print("OA_PUBLIC_MASK_RESULT "+json.dumps(result),flush=True)
if __name__=="__main__":main()
