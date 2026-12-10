"""Train the compact OA-v3 CNN on CPU; export plain NumPy inference weights.
Train/dev speaker plan is unchanged from v2. Never load v9 assets or phrases
as evaluation data here. Feature cache is separate synthetic development evidence,
not a runtime dependency. No production audio or paid compute.
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import time
from pathlib import Path
from custom_speech import (np, LANGS, classes, DIM, MIN_SCORE, MIN_MARGIN,
                           UNKNOWN, load_model, forward)
from custom_speech_cnn import (ARCH, ARCH_WIDE, SPECS, flat_size, inputs, forward_cnn, save_cnn,
                               load_cnn, shapes)
from custom_speech_v2_train import validate_split, speakers
from custom_speech_prepare import read_manifest, load_language
import torch
from torch import nn

SEED=20261211
EPOCHS=36
BATCH=128
THREADS=2
UNKNOWN_FRACTION=.32

class CommandCNN(nn.Module):
    def __init__(self,n,arch=ARCH):
        super().__init__()
        self.arch=arch
        spec=SPECS[arch]
        c1,c2,c3=spec["channels"]
        s1,s2,s3=spec["strides"]
        self.c1=nn.Conv2d(spec["inputs"],c1,3,stride=s1,padding=1)
        self.c2=nn.Conv2d(c1,c2,3,stride=s2,padding=1)
        self.c3=nn.Conv2d(c2,c3,3,stride=s3,padding=1)
        self.d1=nn.Linear(flat_size(arch),spec["dense"])
        self.d2=nn.Linear(spec["dense"],n)
        self.drop=nn.Dropout(.15)
    def forward(self,grid,duration):
        grid=torch.relu(self.c1(grid))
        grid=torch.relu(self.c2(grid))
        grid=torch.relu(self.c3(grid))
        joined=torch.cat((grid.flatten(1),duration),dim=1)
        return self.d2(self.drop(torch.relu(self.d1(joined))))
    def arrays(self):
        return [p.detach().cpu().numpy().astype(np.float32,copy=True) for layer in
                (self.c1,self.c2,self.c3,self.d1,self.d2) for p in (layer.weight,layer.bias)]

def balanced_epoch(y,rng):
    n=int(y.max())+1
    groups=[np.flatnonzero(y==i) for i in range(n)]
    if any(len(g)==0 for g in groups):
        raise ValueError("Every class requires examples")
    per_class=min(192,max(64,int(np.median([len(g) for g in groups[1:]]))))
    positive=(n-1)*per_class
    negative=int(round(positive*UNKNOWN_FRACTION/(1-UNKNOWN_FRACTION)))
    counts=[negative]+[per_class]*(n-1)
    idx=np.concatenate([rng.choice(g,k,replace=len(g)<k) for g,k in zip(groups,counts)])
    rng.shuffle(idx)
    return idx

def train_cnn(x,y,n,seed,epochs=EPOCHS,arch=ARCH):
    if x.ndim!=2 or x.shape[1]!=DIM or len(x)!=len(y) or set(y.tolist())!=set(range(n)):
        raise ValueError("All classes and bounded training features required")
    torch.manual_seed(seed)
    rng=np.random.default_rng(seed)
    model=CommandCNN(n,arch).cpu()
    opt=torch.optim.AdamW(model.parameters(),lr=.002,weight_decay=.0004)
    schedule=torch.optim.lr_scheduler.CosineAnnealingLR(opt,T_max=epochs,eta_min=.0002)
    grid,duration=inputs(x,arch)
    grid=torch.from_numpy(np.ascontiguousarray(grid))
    duration=torch.from_numpy(duration.copy())
    target=torch.from_numpy(y.astype(np.int64))
    model.train()
    for epoch in range(epochs):
        ids=balanced_epoch(y,rng)
        total=0.0
        for i in range(0,len(ids),BATCH):
            ix=ids[i:i+BATCH]
            xx=grid[ix].clone()
            # Mild time/frequency-band dropout during training only. Do not
            # truncate utterances or remove a whole word/negation.
            if rng.random()<.4:
                f=int(rng.integers(0,xx.shape[-1]))
                xx[:,:,:,f]=0
            opt.zero_grad(set_to_none=True)
            logits=model(xx,duration[ix])
            loss=nn.functional.cross_entropy(logits,target[ix])
            loss.backward()
            opt.step()
            total+=float(loss.detach())*len(ix)
        schedule.step()
        if epoch==0 or (epoch+1)%6==0 or epoch+1==epochs:
            print("CUSTOM_CNN_EPOCH "+json.dumps({"architecture":arch,"epoch":epoch+1,"loss":round(total/len(ids),5),
                                                "examples":len(ids)}),flush=True)
    model.eval()
    return model

def torch_probs(model,x):
    grid,duration=inputs(x,model.arch)
    with torch.no_grad():
        return torch.softmax(model(torch.from_numpy(np.ascontiguousarray(grid)),
                                   torch.from_numpy(duration.copy())),dim=1).numpy()

def predict_batched(predict,x):
    return np.concatenate([predict(x[i:i+64]) for i in range(0,len(x),64)])

def summarize(p,y,meta,lang):
    labels=classes(lang)
    order=np.argsort(p,axis=1)
    top,second=order[:,-1],order[:,-2]
    scores=p[np.arange(len(y)),top]
    margin=scores-p[np.arange(len(y)),second]
    accepted=(top!=0)&(scores>=MIN_SCORE)&(margin>=MIN_MARGIN)
    result={}
    groups={"all":np.ones(len(y),dtype=bool)}
    for speaker in sorted({m["voice"] for m in meta}):
        groups[speaker]=np.array([m["voice"]==speaker for m in meta])
    for synth in ("piper","espeak"):
        groups[synth]=np.array([m["voice"].startswith(synth+":") for m in meta])
    for group,mask in groups.items():
        rows={}
        for condition in ("clean","phone12db"):
            sel=mask&np.array([m["condition"]==condition for m in meta])
            pos=sel&(y!=0);neg=sel&(y==0)
            rows[condition]={"supported":int(pos.sum()),"correct":int((pos&accepted&(top==y)).sum()),
                             "wrongAccepted":int((pos&accepted&(top!=y)).sum()),"negative":int(neg.sum()),
                             "falseAccept":int((neg&accepted).sum()),"rejectedSupported":int((pos&~accepted).sum())}
        result[group]=rows
    # Report exact mistakes on development data, not just aggregate success.
    errors=[]
    for i in np.flatnonzero(accepted&(top!=y)):
        errors.append({**meta[i],"expected":labels[int(y[i])],"predicted":labels[int(top[i])],
                       "score":round(float(scores[i]),6),"margin":round(float(margin[i]),6)})
    return result,errors

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--features-in",type=Path,required=True)
    p.add_argument("--architecture",choices=(ARCH,ARCH_WIDE),default=ARCH)
    p.add_argument("--baseline",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--epochs",type=int,choices=range(1,61),default=EPOCHS)
    args=p.parse_args()
    validate_split()
    torch.set_num_threads(THREADS)
    torch.set_num_interop_threads(1)
    feature_manifest=read_manifest(args.features_in)
    assets=feature_manifest["voiceAssets"]
    arch=args.architecture
    version="v3" if arch==ARCH else "v4"
    args.out.mkdir(parents=True,exist_ok=False)
    manifest={"synthetic":True,"architecture":arch,"trainingVersion":version+"-cpu-cnn","seed":SEED,
              "epochs":args.epochs,"torch":torch.__version__,"numpy":np.__version__,
              "trainingThreads":THREADS,"scoreFloor":MIN_SCORE,"marginFloor":MIN_MARGIN,
              "unknownSampleFraction":UNKNOWN_FRACTION,"voiceAssets":assets,
              "voiceSplit":{l:{s:[r[0] for r in speakers(l,s)] for s in ("train","dev")} for l in LANGS},
              "limitations":"Known vocabulary and synthetic development speakers only; v9 untouched; licensing and office acceptance open.",
              "languages":{}}
    baseline=json.loads((args.baseline/"manifest.json").read_text(encoding="utf8"))
    if baseline.get("synthetic") is not True or baseline.get("trainingVersion")!="v2-mixed-speakers":
        raise ValueError("Expected actual v2 baseline bundle")
    for name in assets:
        shutil.copyfile(args.features_in/(name+".MODEL_CARD"),args.out/(name+".MODEL_CARD"))
    for i,lang in enumerate(LANGS):
        t=time.perf_counter()
        x,y,tm,dx,dy,dm=load_language(args.features_in,lang,feature_manifest)
        feature_row=feature_manifest["languages"][lang]
        model=train_cnn(x,y,len(classes(lang)),SEED+200+i,args.epochs,arch)
        weights=model.arrays()
        path=args.out/(lang+".npz")
        save_cnn(path,lang,weights,arch)
        restored=load_cnn(path,lang,arch)
        # Real exported inference parity, not approximate or fake worker scores.
        sample=dx[:min(64,len(dx))]
        np.testing.assert_allclose(forward_cnn(sample,restored,arch),torch_probs(model,sample),rtol=2e-4,atol=2e-5)
        pred=predict_batched(lambda f:forward_cnn(f,restored,arch),dx)
        old_path=args.baseline/(lang+".npz")
        if hashlib.sha256(old_path.read_bytes()).hexdigest()!=baseline["languages"][lang]["weightsSha256"]:
            raise ValueError("Changed v2 baseline")
        old=load_model(old_path,lang)
        oldpred=predict_batched(lambda f:forward(f,old),dx)
        stats,errors=summarize(pred,dy,dm,lang)
        oldstats,olderrors=summarize(oldpred,dy,dm,lang)
        error_file=args.out/(lang+"-development-errors.json")
        error_file.write_text(json.dumps({"v2":olderrors,version:errors},ensure_ascii=False),encoding="utf8")
        row={"trainSamples":len(y),"devSamples":len(dy),"parameters":sum(w.size for w in restored),
             "bytes":path.stat().st_size,"weightsSha256":hashlib.sha256(path.read_bytes()).hexdigest(),
             "featureSha256":feature_row["featureSha256"],
             "corpusSha256":feature_row["corpusSha256"],
             "elapsedSeconds":round(time.perf_counter()-t,2),"v2Development":oldstats,"candidateDevelopment":stats,
             "v2AcceptedErrors":len(olderrors),"candidateAcceptedErrors":len(errors),"exportParity":True}
        manifest["languages"][lang]=row
        (args.out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
        print("CUSTOM_CNN_TRAIN "+json.dumps({"architecture":arch,"lang":lang,**row}),flush=True)
    (args.out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("CUSTOM_CNN_TOTAL "+json.dumps({"architecture":arch,"bytes":sum(r["bytes"] for r in manifest["languages"].values()),
          "parameters":sum(r["parameters"] for r in manifest["languages"].values()),
          "trainSamples":sum(r["trainSamples"] for r in manifest["languages"].values()),
          "devSamples":sum(r["devSamples"] for r in manifest["languages"].values())}),flush=True)
if __name__=="__main__":
    main()
