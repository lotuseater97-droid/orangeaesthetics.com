"""Persist checksum-verified, reusable synthetic acoustic features before training.
This is training-only. No V9 data, real audio, or production integration.
"""
import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path
from custom_speech import np, LANGS, DIM, classes, VOCAB, UNKNOWN
from custom_speech_v2_train import corpus, validate_split, speakers, expanded_negatives
from custom_speech_v2_assets import verify

SEED=20261211
SCHEMA="oa-logmel-v1-retry1"

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def validate_split_arrays(x,y,meta,lang,split):
    expected_speakers={r[0] for r in speakers(lang,split)}
    known=classes(lang)
    if x.ndim!=2 or x.shape[1]!=DIM or x.dtype!=np.float32 or not np.isfinite(x).all() or len(x)>30000:
        raise ValueError("Invalid bounded features")
    if y.shape!=(len(x),) or y.dtype.kind not in "iu" or len(meta)!=len(x) or set(y.tolist())!=set(range(len(known))):
        raise ValueError("Missing labels or metadata")
    expected_conditions={"clean","phone12db","phone6db","phone18db"} if split=="train" else {"clean","phone12db"}
    negatives=set(expanded_negatives(lang,split))
    actual=set()
    for i,m in enumerate(meta):
        label=known[int(y[i])]
        if m["class"]!=label or m["voice"] not in expected_speakers or m["condition"] not in expected_conditions or not re.fullmatch("[a-f0-9]{64}",m["pcmSha256"]):
            raise ValueError("Unexpected corpus identity")
        if label==UNKNOWN:
            if m["phrase"] not in negatives:
                raise ValueError("Unexpected unknown phrase")
        elif m["phrase"] not in VOCAB[lang][label]["phrases"]:
            raise ValueError("Unexpected positive phrase")
        key=(label,m["phrase"],m["voice"],m["condition"])
        if key in actual:
            raise ValueError("Duplicate corpus sample identity")
        actual.add(key)
    expected={(label,p,v,c) for label in known for p in (negatives if label==UNKNOWN else VOCAB[lang][label]["phrases"])
              for v in expected_speakers for c in expected_conditions}
    if actual!=expected:
        raise ValueError("Incomplete or unexpected corpus sample coverage")

def load_language(root,lang,manifest):
    row=manifest["languages"][lang]
    feature_file=root/(lang+"-features.npz")
    meta_file=root/(lang+"-corpus.json")
    if feature_file.stat().st_size>180*1024*1024 or meta_file.stat().st_size>25*1024*1024:
        raise ValueError("Oversized synthetic feature cache")
    if digest(feature_file)!=row["featureSha256"] or digest(meta_file)!=row["corpusSha256"]:
        raise ValueError("Changed feature cache")
    import zipfile
    with zipfile.ZipFile(feature_file) as archive:
        if set(archive.namelist())!={"x.npy","y.npy","dx.npy","dy.npy","labels.npy"} or len(archive.infolist())!=5 or sum(i.file_size for i in archive.infolist())>220*1024*1024:
            raise ValueError("Invalid feature archive")
    with np.load(feature_file,allow_pickle=False) as z:
        if z["labels"].tolist()!=classes(lang):
            raise ValueError("Changed feature labels")
        x,y,dx,dy=(z[k] for k in ("x","y","dx","dy"))
    meta=json.loads(meta_file.read_text(encoding="utf8"))
    validate_split_arrays(x,y,meta["train"],lang,"train")
    validate_split_arrays(dx,dy,meta["dev"],lang,"dev")
    return x,y,meta["train"],dx,dy,meta["dev"]

def prepare(voices,out):
    validate_split()
    assets=verify(voices)
    out.mkdir(parents=True,exist_ok=False)
    manifest={"synthetic":True,"schema":SCHEMA,"seed":SEED,"voiceAssets":assets,
              "voiceSplit":{l:{s:[r[0] for r in speakers(l,s)] for s in ("train","dev")} for l in LANGS},
              "languages":{}}
    for name in assets:
        shutil.copyfile(voices/(name+".MODEL_CARD"),out/(name+".MODEL_CARD"))
    for i,lang in enumerate(LANGS):
        x,y,tm=corpus(lang,"train",voices,SEED+i)
        dx,dy,dm=corpus(lang,"dev",voices,SEED+100+i)
        validate_split_arrays(x,y,tm,lang,"train")
        validate_split_arrays(dx,dy,dm,lang,"dev")
        ff=out/(lang+"-features.npz")
        mf=out/(lang+"-corpus.json")
        np.savez_compressed(ff,x=x,y=y,dx=dx,dy=dy,labels=np.array(classes(lang)))
        mf.write_text(json.dumps({"train":tm,"dev":dm},ensure_ascii=False),encoding="utf8")
        row={"trainSamples":len(y),"devSamples":len(dy),
             "trainRetriedSamples":sum(m.get("renderRetries",0)>0 for m in tm),
             "devRetriedSamples":sum(m.get("renderRetries",0)>0 for m in dm),
             "featureSha256":digest(ff),"corpusSha256":digest(mf)}
        manifest["languages"][lang]=row
        # Write completed-language evidence even if a later language fails.
        (out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
        print("CUSTOM_FEATURE_CACHE "+json.dumps({"lang":lang,**row}),flush=True)

def read_manifest(root):
    validate_split()
    manifest=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    expected={l:{s:[r[0] for r in speakers(l,s)] for s in ("train","dev")} for l in LANGS}
    if manifest.get("synthetic") is not True or manifest.get("schema")!=SCHEMA or manifest.get("seed")!=SEED or manifest.get("voiceSplit")!=expected or set(manifest.get("languages",{}))!=set(LANGS):
        raise ValueError("Incomplete or incompatible synthetic feature corpus")
    return manifest

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--voices",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    args=p.parse_args()
    prepare(args.voices,args.out)
