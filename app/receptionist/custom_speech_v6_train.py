"""Controlled diverse-voice candidate from exact V4 initialization.
Reuse original development features and saved V5 as separate comparator;
never include development rows in optimization. No inference changes.
"""
import argparse
import json
import shutil
import time
from pathlib import Path
from custom_speech import np,LANGS,MIN_SCORE,MIN_MARGIN,classes
from custom_speech_cnn import ARCH_WIDE,load_cnn,save_cnn,forward_cnn
from custom_speech_prepare import read_manifest
from custom_speech_diversity import merge_training,digest,SCHEMA
from custom_speech_v5_train import (V4_HASHES,train_candidate,detailed,torch,predict_batched,
                                    summarize,torch_probs,EPOCHS,BATCHES,PAIR_WEIGHT,TEMPERATURE)
V5_HASHES={"en":"6786f3b9234b7b904c441ee415fd0dbeedb82dcb87e55be8bb0fd0f3b4b6531c",
           "es":"659999de0d65b01a66f2d1c5b486e105fc6d4abeeb5f25d7d3663791baa7d64c"}
SEED=20261212 # same warm-start optimization as the V5 experiment

def checked_bundle(root,version,hashes,lang):
    man=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    path=root/(lang+".npz")
    if man.get("synthetic") is not True or man.get("architecture")!=ARCH_WIDE or man.get("trainingVersion")!=version or man["languages"][lang]["weightsSha256"]!=hashes[lang] or digest(path)!=hashes[lang]:
        raise ValueError("Changed comparison model")
    return load_cnn(path,lang,ARCH_WIDE)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    for arg in ("features-in","extension","baseline","v5","out"):p.add_argument("--"+arg,type=Path,required=True)
    args=p.parse_args()
    torch.set_num_threads(2);torch.set_num_interop_threads(1)
    bm=read_manifest(args.features_in);em=json.loads((args.extension/"manifest.json").read_text(encoding="utf8"))
    if em.get("complete") is not True or em.get("schema")!=SCHEMA or set(em.get("languages",{}))!=set(LANGS):raise ValueError("Incomplete diverse corpus")
    args.out.mkdir(parents=True,exist_ok=False)
    manifest={"synthetic":True,"architecture":ARCH_WIDE,"trainingVersion":"v6-diverse-voice-finetune",
              "seed":SEED,"epochs":EPOCHS,"batchesPerEpoch":BATCHES,"pairWeight":PAIR_WEIGHT,"pairTemperature":TEMPERATURE,
              "baselineWeights":V4_HASHES,"v5ComparatorWeights":V5_HASHES,
              "scoreFloor":MIN_SCORE,"marginFloor":MIN_MARGIN,"originalVoiceSplit":bm["voiceSplit"],
              "originalVoiceAssets":bm["voiceAssets"],"extension":em,"numpy":np.__version__,"torch":torch.__version__,
              "limitations":"Synthetic development only; no production or V9 evaluation; distribution rights and representative office acceptance pending.",
              "languages":{}}
    for name in bm["voiceAssets"]:shutil.copyfile(args.features_in/(name+".MODEL_CARD"),args.out/(name+".MODEL_CARD"))
    for card in args.extension.glob("*.MODEL_CARD"):shutil.copyfile(card,args.out/card.name)
    for name in ("kokoro-README.md","kokoro-VOICES.md"):shutil.copyfile(args.extension/name,args.out/name)
    for i,lang in enumerate(LANGS):
        t=time.perf_counter()
        old=checked_bundle(args.baseline,"v4-cpu-cnn",V4_HASHES,lang)
        fifth=checked_bundle(args.v5,"v5-cross-speaker-finetune",V5_HASHES,lang)
        x,y,tm,dx,dy,dm=merge_training(args.features_in,args.extension,lang,bm,em)
        model,sampling=train_candidate(x,y,tm,old,SEED+i)
        newpath=args.out/(lang+".npz")
        save_cnn(newpath,lang,model.arrays(),ARCH_WIDE);new=load_cnn(newpath,lang,ARCH_WIDE)
        np.testing.assert_allclose(forward_cnn(dx[:64],new,ARCH_WIDE),torch_probs(model,dx[:64]),rtol=2e-4,atol=2e-5)
        row={"weightsSha256":digest(newpath),"bytes":newpath.stat().st_size,"parameters":sum(w.size for w in new),
             "trainSamples":len(y),"devSamples":len(dy),"newSamples":em["languages"][lang]["samples"],
             "extensionFeatureSha256":em["languages"][lang]["featureSha256"],"originalFeatureSha256":bm["languages"][lang]["featureSha256"],
             "sampling":sampling,"exportParity":True,"elapsedSeconds":round(time.perf_counter()-t,2)}
        details={};brief={}
        for version,weights in (("v4",old),("v5",fifth),("v6",new)):
            pred=predict_batched(lambda f:forward_cnn(f,weights,ARCH_WIDE),dx)
            stats,errors=summarize(pred,dy,dm,lang);groups,confusions=detailed(pred,dy,dm,lang)
            row[version+"Development"]=stats;row[version+"AcceptedErrors"]=len(errors)
            details[version]={"groups":groups,"confusions":confusions,"errors":errors}
            brief[version]={"groups":{k:v for k,v in groups.items() if k.startswith("all:")},"topConfusions":confusions[:12]}
        (args.out/(lang+"-development-comparison.json")).write_text(json.dumps(details,ensure_ascii=False),encoding="utf8")
        manifest["languages"][lang]=row
        (args.out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
        print("CUSTOM_V6_TRAIN "+json.dumps({"lang":lang,**row}),flush=True)
        print("CUSTOM_V6_GROUPS "+json.dumps({"lang":lang,**brief}),flush=True)
    print("CUSTOM_V6_TOTAL "+json.dumps({"bytes":sum(r["bytes"] for r in manifest["languages"].values()),
       "parameters":sum(r["parameters"] for r in manifest["languages"].values())}),flush=True)
if __name__=="__main__":main()
