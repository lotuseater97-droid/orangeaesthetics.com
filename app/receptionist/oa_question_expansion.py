"""Append new, diverse full-question native speech. Training-only teacher assets.
No original corpus regeneration, no V9, no model-dependent row selection.
New phrase holdout and reserved full-task source identities remain disjoint.
"""
import argparse,audioop,hashlib,io,json,subprocess,time,wave
from collections import defaultdict,Counter
from pathlib import Path
from oa_sequence import np,digest,canonical_hash,features,MAX_FRAMES,MAX_PHONE_TOKENS
from oa_phone_metrics import normalized,BASE_SHA
from oa_phrase_prepare import symbols
from oa_phrase_frontend import Frontend
from oa_complete_corpus import FRONT_SHA,QUESTIONS_SHA,HELD_SOURCE
from oa_sequence_corpus import native_wave,fetch_file
from custom_speech_v2_assets import ASSETS,ROOT
from custom_speech_diversity import PIPER,prepare_synthetic_pcm
from custom_speech_v2_train import augment_v2
from oa_full_question_model import SEM
SCHEMA="oa-full-question-expansion-v1"
V4_SHA="b0ca36c9018eff688c39b2bc020f1019a20555cc15cfce10dff9f2e766a7282f"
# All these identities were explicitly authorized as synthetic training
# sources in earlier development. The old full-task source holdouts remain
# held here, not globally unseen to preceding short-guided checkpoints.
PROFILES={
 "en":[("en_GB-vctk-medium",11,"train"),("en_GB-vctk-medium",24,"train"),("en_GB-vctk-medium",45,"train"),("en_US-libritts-high",73,"train"),("en_US-libritts-high",347,"train"),("en_GB-vctk-medium",0,"source")],
 "es":[("es_MX-ald-medium",0,"train"),("es_ES-sharvard-medium",1,"train"),("es_ES-carlfm-x_low",0,"train"),("es_ES-sharvard-medium",0,"source")]
}
TRAIN_COND=("clean","phone6db","phone12db","phone18db")
DEV_COND=("clean","phone12db")
PHRASES_PER_LANG=192
def write(p,x):
    tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(x,ensure_ascii=False,indent=2),encoding="utf8");tmp.replace(p)
def sha(b):return hashlib.sha256(b).hexdigest()
def identity(lang,phones):return lang,tuple(phones)
def make_plan(lang,old,base,v4):
    bm=json.loads(base.read_text(encoding="utf8"))
    if digest(base)!=BASE_SHA or digest(old/"frontend.json")!=FRONT_SHA or digest(old/"questions.json")!=QUESTIONS_SHA:raise ValueError("Changed exact prior corpora")
    front=Frontend(old/"frontend.json",FRONT_SHA)
    oldq=json.loads((old/"questions.json").read_text(encoding="utf8"))
    used_text={(r["lang"],normalized(r["text"])) for r in oldq}
    used_phones={identity(r["lang"],r["phones"]) for r in oldq}
    for l,rs in bm["lookup"].items():
        used_text.update((l,normalized(t)) for t in rs)
        used_phones.update(identity(l,p) for p in rs.values())
    m=json.loads((v4/"manifest.json").read_text(encoding="utf8"))
    rows=[{k:r[k] for k in ("lang","text","labels")} for r in json.loads((v4/"train.json").read_text(encoding="utf8"))]
    if m["synthetic"] is not True or m["trainSha256"]!=V4_SHA or sha(json.dumps(rows,ensure_ascii=False,separators=(",",":")).encode())!=V4_SHA:raise ValueError("Changed exact V4 train corpus")
    ids={t:i for i,t in enumerate(front.tokens[:front.listener_tokens])}
    groups=defaultdict(list)
    for r in rows:
        if r["lang"]!=lang or not 14<=len(r["text"])<=85 or (lang,normalized(r["text"])) in used_text or not r["labels"] or any(x not in SEM for x in r["labels"]):continue
        if "unknown" in r["labels"] and len(r["labels"])!=1:continue
        # Balance complete intent families and length buckets, without
        # selecting only phrases our recognizer already understands.
        family="+".join(sorted(r["labels"]))
        groups[(family,min(2,(len(r["text"])-14)//24))].append(r)
    for g in groups.values():g.sort(key=lambda r:canonical_hash(["full-expand-v1",r]))
    selected=[]
    while len(selected)<PHRASES_PER_LANG and any(groups.values()):
        for key,pool in sorted(groups.items()):
            if not pool or len(selected)>=PHRASES_PER_LANG:continue
            r=pool.pop(0);t=(lang,normalized(r["text"]))
            if t in used_text:continue
            s=symbols(lang,r["text"])
            if not 12<=len(s)<=110 or any(x not in ids for x in s):continue
            phones=[ids[x] for x in s];k=identity(lang,phones)
            if k in used_phones:continue
            used_text.add(t);used_phones.add(k)
            part="held_phrase" if int(canonical_hash([lang,phones,"expanded-full-v1"])[:8],16)%5==0 else "train"
            selected.append({**r,"phones":phones,"part":part})
    if len(selected)!=PHRASES_PER_LANG or min(Counter(r["part"] for r in selected).values())<24:raise ValueError("Incomplete distinct phrase plan")
    if not {"train","held_phrase"}=={r["part"] for r in selected}:raise ValueError("Missing held phrase split")
    return front,selected
def asset(root,name):
    item=ASSETS.get(name) or PIPER.get(name)
    if not item or not item.get("sha256"):raise ValueError("Unpinned source")
    root.mkdir(parents=True,exist_ok=True)
    url=f"{ROOT}/resolve/{item['revision']}/{item['folder']}/"
    hashes={}
    for suffix,remote,cap in ((".MODEL_CARD","MODEL_CARD",64000),(".onnx.json",name+".onnx.json",200000),(".onnx",name+".onnx",150000000)):
        path=root/(name+suffix)
        if not path.exists():fetch_file(url+remote,path,cap)
        hashes[suffix]=digest(path)
    if hashes[".onnx"]!=item["sha256"]:raise ValueError("Changed pinned voice")
    card=(root/(name+".MODEL_CARD")).read_text(encoding="utf8")
    if "cardContains" in item and not all(v.lower() in card.lower() for v in item["cardContains"]):raise ValueError("Changed voice license")
    return {**item,"hashes":hashes}
def render(voice,sid,text,rng,need,conds):
    from piper_tts import SynthesisConfig
    why=""
    for attempt in range(5):
        # Whole utterance retry, not crop/keyword replacement. Faster and
        # slower alternatives address bounded native length and IPA density.
        scale=float(rng.uniform(.88,1.10)) if attempt==0 else (1.0,1.15,.83,.70)[attempt-1]
        out=io.BytesIO()
        try:
            with wave.open(out,"wb") as w:voice.synthesize_wav(text,w,syn_config=SynthesisConfig(speaker_id=sid,length_scale=scale,noise_scale=.5,noise_w_scale=.333))
            raw,rate=native_wave(out.getvalue())
            narrow=audioop.ratecv(raw,2,1,rate,8000,None)[0]
            pcm,quality=prepare_synthetic_pcm(narrow)
            variants=[]
            for cond in conds:
                augseed=int(rng.integers(0,2**32));b=augment_v2(pcm,np.random.default_rng(augseed),cond,len(conds)>2)
                f=features(b)
                if f is None or (len(f)+1)//2<need:raise ValueError("Complete phone sequence not covered by frames")
                variants.append((cond,b,f,augseed))
            return raw,rate,variants,quality,scale,attempt
        except ValueError as e:why=str(e)
    raise ValueError("No usable complete rendition: "+why)
def generate(out,assets,lang,name,sid,role,plan):
    from piper_tts import PiperVoice
    source=asset(assets,name);voice_id=f"piper:{name}:{sid}"
    if (role=="source")!=(voice_id in HELD_SOURCE):raise ValueError("Wrong full-source partition")
    allowed=source.get("train",source.get("ids",[]))
    if sid not in allowed or sid in source.get("dev",[]):raise ValueError("Reserved speaker")
    cfg=json.loads((assets/(name+".onnx.json")).read_text(encoding="utf8"))
    if not 0<=sid<cfg["num_speakers"]:raise ValueError("Unknown speaker identity")
    planned=[r for r in plan if role=="train" or r["part"]=="held_phrase"]
    ident={"synthetic":True,"schema":SCHEMA,"lang":lang,"voice":voice_id,"role":role,"source":source,"planSha256":canonical_hash(planned),"codeSha256":digest(Path(__file__))}
    folder=out/"shards"/canonical_hash(ident);folder.mkdir(parents=True,exist_ok=False)
    (folder/"MODEL_CARD").write_bytes((assets/(name+".MODEL_CARD")).read_bytes())
    voice=PiperVoice.load(str(assets/(name+".onnx")),use_cuda=False)
    meta=[];arrays=[];offset=foff=0;failures=[]
    with (folder/"native.pcm").open("wb") as native:
        for r in planned:
            part="dev_source" if role=="source" else "dev_phrase" if r["part"]=="held_phrase" else "train"
            conds=TRAIN_COND if part=="train" else DEV_COND
            rng=np.random.default_rng(int(canonical_hash([ident,r])[:16],16))
            need=len(r["phones"])+sum(a==b for a,b in zip(r["phones"],r["phones"][1:]))
            try:raw,rate,variants,quality,scale,attempt=render(voice,sid,r["text"],rng,need,conds)
            except ValueError as e:
                failures.append({"text":r["text"],"part":part,"reason":str(e)});continue
            native.write(raw)
            row={**r,"part":part,"voice":voice_id,"nativeRate":rate,"nativeOffset":offset,"nativeBytes":len(raw),"nativeSha256":sha(raw),"quality":quality,"lengthScale":scale,"attempt":attempt,"conditions":[]}
            offset+=len(raw)
            for cond,pcm,f,seed in variants:
                row["conditions"].append({"condition":cond,"offset":foff,"frames":len(f),"pcmSha256":sha(pcm),"augmentationSeed":seed})
                arrays.append(f.astype(np.float16));foff+=len(f)
            meta.append(row)
            if offset>160*1024*1024:raise ValueError("Native shard bound")
    if not arrays:raise ValueError("No native recordings")
    np.save(folder/"frames.npy",np.concatenate(arrays),allow_pickle=False)
    write(folder/"rows.json",meta);write(folder/"failures.json",failures)
    manifest={"identity":ident,"complete":not failures and len(meta)==len(planned),"plannedNative":len(planned),"nativeRows":len(meta),"conditionRows":sum(len(r["conditions"]) for r in meta),"frames":foff,"seconds":sum(r["nativeBytes"]/2/r["nativeRate"] for r in meta),"partCounts":dict(Counter(r["part"] for r in meta)),"conditionCounts":dict(Counter(r["part"] for r in meta for _ in r["conditions"])),"failures":len(failures),"files":{n:digest(folder/n) for n in ("native.pcm","frames.npy","rows.json","failures.json","MODEL_CARD")}}
    write(folder/"manifest.json",manifest)
    print("OA_EXPANSION_SHARD "+json.dumps({k:v for k,v in manifest.items() if k!="identity"}|{"voice":voice_id}),flush=True)
    return manifest
def verify(root,manifest):
    # Verify actual saved native and feature payloads and partitions before
    # a later training job consumes them; no failure row silently becomes training.
    plan=json.loads((root/"plan.json").read_text(encoding="utf8"))
    if digest(root/"plan.json")!=manifest["planSha256"]:raise ValueError("Changed expansion plan")
    lookup={r["text"]:r for r in plan}
    for sm in manifest["shards"]:
        ident=sm["identity"];folder=root/"shards"/canonical_hash(ident)
        if json.loads((folder/"manifest.json").read_text(encoding="utf8"))!=sm:raise ValueError("Changed expansion shard")
        for n,h in sm["files"].items():
            if digest(folder/n)!=h:raise ValueError("Changed payload "+n)
        rows=json.loads((folder/"rows.json").read_text(encoding="utf8"));f=np.load(folder/"frames.npy",mmap_mode="r",allow_pickle=False)
        if f.shape!=(sm["frames"],40) or f.dtype!=np.float16 or not np.isfinite(f).all() or len(rows)!=sm["nativeRows"]:raise ValueError("Invalid saved frame payload")
        offset=foff=0
        with (folder/"native.pcm").open("rb") as native:
            for r in rows:
                expected=lookup[r["text"]]
                part="dev_source" if ident["role"]=="source" else "dev_phrase" if expected["part"]=="held_phrase" else "train"
                if r["part"]!=part or (part=="dev_source" and expected["part"]!="held_phrase") or r["phones"]!=expected["phones"] or r["labels"]!=expected["labels"] or r["nativeOffset"]!=offset:raise ValueError("Partition or target changed")
                b=native.read(r["nativeBytes"])
                if sha(b)!=r["nativeSha256"]:raise ValueError("Changed native waveform")
                offset+=len(b)
                expected_cond=TRAIN_COND if part=="train" else DEV_COND
                if tuple(c["condition"] for c in r["conditions"])!=expected_cond:raise ValueError("Incomplete condition set")
                for c in r["conditions"]:
                    if c["offset"]!=foff or not 1<=c["frames"]<=MAX_FRAMES:raise ValueError("Changed frame offset")
                    foff+=c["frames"]
        if offset!=(folder/"native.pcm").stat().st_size or foff!=len(f):raise ValueError("Incomplete saved audio/features")
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--lang",choices=("en","es"),required=True)
    for n in ("old","base","v4","assets","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();front,plan=make_plan(a.lang,a.old,a.base,a.v4)
    a.out.mkdir(parents=True,exist_ok=False);write(a.out/"plan.json",plan)
    m={"synthetic":True,"schema":SCHEMA,"lang":a.lang,"complete":False,"tokens":front.tokens,"planSha256":digest(a.out/"plan.json"),"frontendSha256":FRONT_SHA,"v4TrainSha256":V4_SHA,"newPhrases":len(plan),"phrasePartitions":dict(Counter(r["part"] for r in plan)),"shards":[],"profileErrors":[]}
    write(a.out/"manifest.json",m)
    for name,sid,role in PROFILES[a.lang]:
        try:m["shards"].append(generate(a.out,a.assets,a.lang,name,sid,role,plan))
        except Exception as e:m["profileErrors"].append({"voice":f"piper:{name}:{sid}","error":str(e)})
        write(a.out/"manifest.json",m)
    verify(a.out,m)
    m["complete"]=not m["profileErrors"] and len(m["shards"])==len(PROFILES[a.lang]) and all(s["complete"] for s in m["shards"])
    m["nativeRows"]=sum(s["nativeRows"] for s in m["shards"]);m["conditionRows"]=sum(s["conditionRows"] for s in m["shards"])
    write(a.out/"manifest.json",m)
    print("OA_EXPANSION_RESULT "+json.dumps({k:v for k,v in m.items() if k not in ("tokens","shards")}|{"profiles":len(m["shards"]),"nativeHours":sum(s["seconds"] for s in m["shards"])/3600,"manifestSha256":digest(a.out/"manifest.json")}),flush=True)
    if not m["complete"]:raise ValueError("Incomplete planned recording expansion; verified completed data retained, failures explicitly listed")
if __name__=="__main__":main()
