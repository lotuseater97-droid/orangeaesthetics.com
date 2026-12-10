"""V5 speaker-invariance experiment: fine-tune exact V4 weights on saved features.
The V4 NumPy runtime architecture, bounded loaders and rejection floors are
unchanged. Only training data are used for pair sampling and hard-negative
mining. Development voices are evaluation only; V9 is untouched.
"""
import argparse
import hashlib
import json
import shutil
import time
from pathlib import Path
from collections import defaultdict
from custom_speech import np, LANGS, classes, SOURCE, MIN_SCORE, MIN_MARGIN
from custom_speech_cnn import ARCH_WIDE, inputs, forward_cnn, save_cnn, load_cnn
from custom_speech_prepare import read_manifest, load_language
from custom_speech_v3_train import CommandCNN, torch_probs, predict_batched, summarize, torch, nn

SEED=20261212
EPOCHS=30
BATCH_PAIRS=40
NEGATIVES=40
BATCHES=72
NEURAL_FRACTION=.75
PAIR_WEIGHT=.15
TEMPERATURE=.12
V4_HASHES={"en":"14193f7ef61258dc08bc0a1b85007b7b40cf214633c1196c7e2da94c048103dd",
           "es":"188da3d8ec4640633f4e65c09653c699c632d0b8d61da4d1c93fdd75cb25d873"}
FEATURE_HASHES={"en":"2422be2ffed9ba02ec8c4ce4fde7b53fa8fa83061b07a898eae6b7abced8f891",
                "es":"2dd1fd8b186940806b5687726e237d880d5b1b80aa14befcaf5506bb5d83c34e"}
CORPUS_HASHES={"en":"3ed8de8e5f90fd7865c10e8b5ada62d60b955c646598922b9b4661266018ca4a",
               "es":"f2a23772ebe62c8e158e25c37b30ac8591b0b309fe1234ba9defb9c6df4521e9"}

def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

class SpeakerPairs:
    """Balanced commands, equal speaker sampling within synth groups, explicit
    same-phrase/different-voice pairs. Unknown speech is never a positive pair.
    """
    def __init__(self,y,meta,hard,rng):
        self.y=y;self.meta=meta;self.rng=rng
        self.voices=np.array([m["voice"] for m in meta])
        self.speaker_ids=np.unique(self.voices,return_inverse=True)[1]
        self.positive=defaultdict(lambda:defaultdict(lambda:defaultdict(list)))
        self.unknown=defaultdict(list)
        self.hard=defaultdict(list)
        hard_set=set(int(i) for i in hard)
        for i,(label,m) in enumerate(zip(y,meta)):
            voice=m["voice"]
            if label:
                self.positive[int(label)][m["phrase"]][voice].append(i)
            else:
                self.unknown[voice].append(i)
                if i in hard_set:self.hard[voice].append(i)
        if set(self.positive)!=set(range(1,int(y.max())+1)) or not self.unknown:
            raise ValueError("Every command and unknown class required")
        if any(len(voices)<2 for phrases in self.positive.values() for voices in phrases.values()):
            raise ValueError("Every approved phrase needs distinct training speakers")
        if not any(v.startswith(("piper:","kokoro:")) for v in self.unknown):
            raise ValueError("Neural training voices required")
        self.labels=sorted(self.positive)
    def pick_voice(self,voices,exclude=None):
        allowed=sorted(v for v in voices if v!=exclude)
        if not allowed:raise ValueError("Distinct voice required")
        neural=[v for v in allowed if v.startswith(("piper:","kokoro:"))]
        other=[v for v in allowed if not v.startswith(("piper:","kokoro:"))]
        if neural and other:allowed=neural if self.rng.random()<NEURAL_FRACTION else other
        return str(self.rng.choice(allowed))
    def batch(self):
        pairs=[]
        # Randomize a balanced class cycle so rare command labels are not lost.
        labels=np.resize(self.rng.permutation(self.labels),BATCH_PAIRS)
        for label in labels:
            phrases=self.positive[int(label)]
            phrase=str(self.rng.choice(sorted(phrases)))
            pool=phrases[phrase]
            a=self.pick_voice(pool);b=self.pick_voice(pool,exclude=a)
            pairs.append((int(self.rng.choice(pool[a])),int(self.rng.choice(pool[b]))))
        neg=[]
        for j in range(NEGATIVES):
            pool=self.hard if j<NEGATIVES//2 and self.hard else self.unknown
            v=self.pick_voice(pool);neg.append(int(self.rng.choice(pool[v])))
        idx=np.array([i for pair in pairs for i in pair]+neg,dtype=np.int64)
        self.rng.shuffle(idx)
        return idx,pairs

def encode(model,grid,duration):
    grid=torch.relu(model.c1(grid))
    grid=torch.relu(model.c2(grid))
    grid=torch.relu(model.c3(grid))
    return torch.relu(model.d1(torch.cat((grid.flatten(1),duration),dim=1)))

def pair_loss(hidden,y,speaker):
    # Positive anchors must share a command but have different training voices.
    # All other command classes and unknown speech are contrasts. Same-class,
    # same-speaker duplicates are ignored rather than treated as negatives.
    unit=nn.functional.normalize(hidden,dim=1,eps=1e-8)
    similarity=unit@unit.T/TEMPERATURE
    same=y[:,None]==y[None,:]
    different_voice=speaker[:,None]!=speaker[None,:]
    positives=same&different_voice&(y[:,None]!=0)
    allowed=(~same)|positives
    usable=positives.any(dim=1)
    if not bool(usable.any()):raise ValueError("No cross-speaker positive pairs")
    scores=similarity[usable]
    mask=allowed[usable];pos=positives[usable]
    log_den=torch.logsumexp(scores.masked_fill(~mask,float("-inf")),dim=1)
    mean_pos=(scores*pos).sum(dim=1)/pos.sum(dim=1)
    return (log_den-mean_pos).mean()

def restore(model,weights):
    with torch.no_grad():
        for layer,w,b in zip((model.c1,model.c2,model.c3,model.d1,model.d2),weights[::2],weights[1::2]):
            layer.weight.copy_(torch.from_numpy(w))
            layer.bias.copy_(torch.from_numpy(b))
    model.eval()
    return model

def train_candidate(x,y,meta,weights,seed,epochs=EPOCHS,batches=BATCHES):
    torch.manual_seed(seed);rng=np.random.default_rng(seed)
    model=restore(CommandCNN(int(y.max())+1,ARCH_WIDE).cpu(),weights)
    sample=x[:min(64,len(x))]
    np.testing.assert_allclose(torch_probs(model,sample),forward_cnn(sample,weights,ARCH_WIDE),rtol=2e-4,atol=2e-5)
    # Mine only training negatives that V4 incorrectly favors. The mining
    # cutoff is not an inference confidence threshold and is never applied to dev.
    unknown=np.flatnonzero(y==0)
    pred=predict_batched(lambda f:forward_cnn(f,weights,ARCH_WIDE),x[unknown])
    hard=unknown[(pred.argmax(axis=1)!=0)&(pred.max(axis=1)>=.65)]
    sampler=SpeakerPairs(y,meta,hard,rng)
    grid,duration=inputs(x,ARCH_WIDE)
    grid=torch.from_numpy(np.ascontiguousarray(grid))
    duration=torch.from_numpy(duration.copy())
    target=torch.from_numpy(y.astype(np.int64))
    sid=torch.from_numpy(sampler.speaker_ids.astype(np.int64))
    opt=torch.optim.AdamW(model.parameters(),lr=.0006,weight_decay=.0004)
    schedule=torch.optim.lr_scheduler.CosineAnnealingLR(opt,T_max=epochs,eta_min=.00008)
    usage=defaultdict(int)
    model.train()
    for ep in range(epochs):
        ce_total=pair_total=0.0
        for _ in range(batches):
            ix,pairs=sampler.batch()
            for i in ix:usage[meta[i]["voice"]]+=1
            yy=target[ix];ss=sid[ix]
            hidden=encode(model,grid[ix],duration[ix])
            logits=model.d2(model.drop(hidden))
            ce=nn.functional.cross_entropy(logits,yy)
            contrast=pair_loss(hidden,yy,ss)
            loss=ce+PAIR_WEIGHT*contrast
            if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite training loss")
            opt.zero_grad(set_to_none=True);loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(),5.0)
            opt.step()
            ce_total+=float(ce.detach());pair_total+=float(contrast.detach())
        schedule.step()
        if ep==0 or (ep+1)%5==0 or ep+1==epochs:
            print("CUSTOM_V5_EPOCH "+json.dumps({"epoch":ep+1,"crossEntropy":round(ce_total/batches,5),
                "crossSpeakerLoss":round(pair_total/batches,5),"examples":batches*(BATCH_PAIRS*2+NEGATIVES)}),flush=True)
    model.eval()
    return model,{"hardTrainingNegatives":int(len(hard)),"totalTrainingNegatives":int(len(unknown)),
                  "sampledBySpeaker":dict(sorted(usage.items()))}

def detailed(p,y,meta,lang):
    names=classes(lang)
    raw=json.loads(SOURCE.read_text(encoding="utf8"))
    treatment=set(raw["selection"][lang]);numbers=set(raw["numbers"][lang])
    group=lambda name:"unknown" if name==names[0] else "treatment" if name in treatment else "digit" if name in numbers else "admin"
    order=np.argsort(p,axis=1);top=order[:,-1];second=order[:,-2]
    scores=p[np.arange(len(y)),top];margins=scores-p[np.arange(len(y)),second]
    accepted=(top!=0)&(scores>=MIN_SCORE)&(margins>=MIN_MARGIN)
    rows={}
    for voice in ["all",*sorted({m["voice"] for m in meta})]:
        for cond in ("clean","phone12db"):
            for category in ("digit","treatment","admin","unknown"):
                mask=np.array([(voice=="all" or m["voice"]==voice) and m["condition"]==cond and group(names[int(y[i])])==category for i,m in enumerate(meta)])
                rows[voice+":"+cond+":"+category]={"total":int(mask.sum()),
                    "correctAccepted":int((mask&accepted&(top==y)).sum()),
                    "wrongAccepted":int((mask&accepted&(top!=y)).sum()),
                    "rejected":int((mask&~accepted).sum())}
    confusion=defaultdict(int)
    for i in np.flatnonzero(accepted&(top!=y)):
        m=meta[i];confusion[(m["voice"],m["condition"],names[int(y[i])],names[int(top[i])])]+=1
    return rows,[{"voice":k[0],"condition":k[1],"expected":k[2],"predicted":k[3],"count":v}
                 for k,v in sorted(confusion.items(),key=lambda item:(-item[1],item[0]))]

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--features-in",type=Path,required=True)
    p.add_argument("--baseline",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    args=p.parse_args()
    torch.set_num_threads(2);torch.set_num_interop_threads(1)
    fm=read_manifest(args.features_in)
    baseline=json.loads((args.baseline/"manifest.json").read_text(encoding="utf8"))
    if baseline.get("synthetic") is not True or baseline.get("architecture")!=ARCH_WIDE or baseline.get("trainingVersion")!="v4-cpu-cnn":
        raise ValueError("Expected exact saved V4 model")
    args.out.mkdir(parents=True,exist_ok=False)
    manifest={"synthetic":True,"architecture":ARCH_WIDE,"trainingVersion":"v5-cross-speaker-finetune",
        "seed":SEED,"epochs":EPOCHS,"batchesPerEpoch":BATCHES,"pairWeight":PAIR_WEIGHT,"pairTemperature":TEMPERATURE,
        "neuralSpeakerSamplingPreference":NEURAL_FRACTION,"scoreFloor":MIN_SCORE,"marginFloor":MIN_MARGIN,
        "baselineRun":48498497554,"baselineWeights":V4_HASHES,"featureSchema":fm["schema"],
        "voiceSplit":fm["voiceSplit"],"voiceAssets":fm["voiceAssets"],"torch":torch.__version__,"numpy":np.__version__,
        "limitations":"Synthetic known-vocabulary development only; no new speakers added; no V9 access; no commercial or office acceptance.",
        "languages":{}}
    for name in fm["voiceAssets"]:
        shutil.copyfile(args.features_in/(name+".MODEL_CARD"),args.out/(name+".MODEL_CARD"))
    for i,lang in enumerate(LANGS):
        t=time.perf_counter()
        fr=fm["languages"][lang]
        if fr["featureSha256"]!=FEATURE_HASHES[lang] or fr["corpusSha256"]!=CORPUS_HASHES[lang]:
            raise ValueError("Unexpected cached feature identity")
        oldpath=args.baseline/(lang+".npz")
        if digest(oldpath)!=V4_HASHES[lang] or baseline["languages"][lang]["weightsSha256"]!=V4_HASHES[lang]:
            raise ValueError("Unexpected V4 weight identity")
        if baseline["languages"][lang]["featureSha256"]!=FEATURE_HASHES[lang]:
            raise ValueError("V4 was not trained on the specified corpus")
        x,y,tm,dx,dy,dm=load_language(args.features_in,lang,fm)
        old=load_cnn(oldpath,lang,ARCH_WIDE)
        model,sampling=train_candidate(x,y,tm,old,SEED+i)
        newpath=args.out/(lang+".npz")
        save_cnn(newpath,lang,model.arrays(),ARCH_WIDE)
        new=load_cnn(newpath,lang,ARCH_WIDE)
        np.testing.assert_allclose(forward_cnn(dx[:64],new,ARCH_WIDE),torch_probs(model,dx[:64]),rtol=2e-4,atol=2e-5)
        op=predict_batched(lambda f:forward_cnn(f,old,ARCH_WIDE),dx)
        npred=predict_batched(lambda f:forward_cnn(f,new,ARCH_WIDE),dx)
        os,oe=summarize(op,dy,dm,lang);ns,ne=summarize(npred,dy,dm,lang)
        og,oc=detailed(op,dy,dm,lang);ng,nc=detailed(npred,dy,dm,lang)
        (args.out/(lang+"-development-comparison.json")).write_text(json.dumps({"v4":og,"v5":ng,"v4Confusions":oc,"v5Confusions":nc,"v4Errors":oe,"v5Errors":ne},ensure_ascii=False),encoding="utf8")
        row={"weightsSha256":digest(newpath),"bytes":newpath.stat().st_size,"parameters":sum(w.size for w in new),
            "trainSamples":len(y),"devSamples":len(dy),"featureSha256":fr["featureSha256"],"corpusSha256":fr["corpusSha256"],
            "sampling":sampling,"v4Development":os,"v5Development":ns,"v4AcceptedErrors":len(oe),"v5AcceptedErrors":len(ne),
            "exportParity":True,"elapsedSeconds":round(time.perf_counter()-t,2)}
        manifest["languages"][lang]=row
        (args.out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
        print("CUSTOM_V5_TRAIN "+json.dumps({"lang":lang,**row}),flush=True)
        print("CUSTOM_V5_GROUPS "+json.dumps({"lang":lang,"v4":{k:v for k,v in og.items() if k.startswith("all:")},"v5":{k:v for k,v in ng.items() if k.startswith("all:")},"v4TopConfusions":oc[:12],"v5TopConfusions":nc[:12]}),flush=True)
    print("CUSTOM_V5_TOTAL "+json.dumps({"bytes":sum(r["bytes"] for r in manifest["languages"].values()),
        "parameters":sum(r["parameters"] for r in manifest["languages"].values())}),flush=True)
if __name__=="__main__":
    main()
