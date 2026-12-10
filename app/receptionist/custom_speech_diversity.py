"""Append-only synthetic voice expansion for V6, separate from original corpus.
No production audio, cloning, held-out speaker assets, or runtime downloads.
Only the exact pinned public pretrained TTS assets are used in disposable CI.
"""
import argparse
import hashlib
import json
import re
import subprocess
import zipfile
import tempfile
import shutil
import math
from pathlib import Path
from custom_speech import np, LANGS, classes, VOCAB, UNKNOWN, normalize, DIM, features
from custom_speech_v2_train import expanded_negatives, speakers, augment_v2, MAX_RENDER_ATTEMPTS, piper_pcm
from custom_speech_v5_train import FEATURE_HASHES, CORPUS_HASHES
from custom_speech_prepare import read_manifest, load_language

SEED=20261213
SCHEMA="oa-diversity-extension-v2"
SHARD_SCHEMA="oa-synthetic-speaker-shard-v1"
RENDER_VERSION="whole-utterance-level-duration-repair-v1"
MAX_SHARD_SAMPLES=3000
MAX_EXTENSION_SAMPLES=30000
CONDITIONS=("clean","phone12db","phone6db","phone18db")
ALL_CONDITIONS=CONDITIONS+("phone12db-endpoint-pad",)
PIPER={
 "en_US-libritts-high":{"lang":"en","revision":"2f8dbe0bb0dde986411632bf014a13cdbe6596e7",
  "folder":"en/en_US/libritts/high","sha256":"9127a559e11603f10b366d1a20ac7426826081dbc521de4c2420c57728d73f0f",
  "ids":[0,73,181,347,593,827],"cardContains":["CC BY 4.0","Trained from scratch"],"dataset":"https://www.openslr.org/60/"},
 "es_ES-carlfm-x_low":{"lang":"es","revision":"a185cf53a85e4114be3335c6022e884a9fed202a",
  "folder":"es/es_ES/carlfm/x_low","sha256":"d69677323a907cd4963f42b29c20a98b5d6bfa7f3e64df339915e4650c00d125",
  "ids":[0],"cardContains":["Public domain","Trained from scratch"],"dataset":"https://github.com/carlfm01/my-speech-datasets"}
}
KOKORO_REPO="hexgrad/Kokoro-82M"
KOKORO_REV="f3ff3571791e39611d31c381e3a41a3af07b4987"
KOKORO_SHA="496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4"
KOKORO_VOICES={"ef_dora":"d9d69b0f8a2b87a345f269d89639f89dfbd1a6c9da0c498ae36dd34afcf35530","em_alex":"5eac53f767c3f31a081918ba531969aea850bed18fe56419b804d642c6973431","em_santa":"aa8620cb96cec705823efca0d956a63e158e09ad41aca934d354b7f0778f63cb"}
# One identity per voice pack even when pronunciation varies. es-419 is a
# phoneme-generation experiment, not evidence of authentic regional accents.
KOKORO_PRONUNCIATIONS=("es","es-419")

def digest(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()

def fetch_file(url,path,cap,expected=None):
    subprocess.run(["curl","--fail","--silent","--show-error","--location","--retry","2",
       "--max-time","240","--max-filesize",str(cap),"-o",str(path),url],check=True)
    if not 0<path.stat().st_size<=cap:raise ValueError("Invalid bounded training asset")
    sha=digest(path)
    if expected is not None and not sha.startswith(expected):raise ValueError("Changed pinned asset: "+path.name)
    return sha

def assets(root):
    root.mkdir(parents=True,exist_ok=False)
    out={"piper":{},"kokoro":{}}
    for name,item in PIPER.items():
        url=f"https://huggingface.co/rhasspy/piper-voices/resolve/{item['revision']}/{item['folder']}/"
        hashes={}
        # Fetch and inspect the immutable card before loading the weights.
        hashes["card"]=fetch_file(url+"MODEL_CARD",root/(name+".MODEL_CARD"),64000)
        card=(root/(name+".MODEL_CARD")).read_text(encoding="utf8")
        if not all(s.lower() in card.lower() for s in item["cardContains"]):
            raise ValueError("Unexpected training/license provenance: "+name)
        hashes["config"]=fetch_file(url+name+".onnx.json",root/(name+".onnx.json"),200000)
        config=json.loads((root/(name+".onnx.json")).read_text(encoding="utf8"))
        if any(not 0<=sid<config["num_speakers"] for sid in item["ids"]):raise ValueError("Invalid new speaker IDs")
        hashes["model"]=fetch_file(url+name+".onnx",root/(name+".onnx"),150000000,item["sha256"])
        out["piper"][name]={**item,"hashes":hashes,"numSpeakers":config["num_speakers"]}
    url=f"https://huggingface.co/{KOKORO_REPO}/resolve/{KOKORO_REV}/"
    hashes={}
    for filename,cap,expected in (("README.md",64000,None),("VOICES.md",64000,None),("config.json",64000,None),
                                 ("kokoro-v1_0.pth",350000000,KOKORO_SHA)):
        hashes[filename]=fetch_file(url+filename,root/("kokoro-"+filename),cap,expected)
    card=(root/"kokoro-README.md").read_text(encoding="utf8")
    if "apache-2.0" not in card.lower():raise ValueError("Unexpected Kokoro model license")
    for voice,prefix in KOKORO_VOICES.items():
        filename=voice+".pt"
        hashes[filename]=fetch_file(url+"voices/"+filename,root/filename,2000000,prefix)
    out["kokoro"]={"repo":KOKORO_REPO,"revision":KOKORO_REV,"license":"Apache-2.0 per upstream model card",
                   "hashes":hashes,"voices":list(KOKORO_VOICES),"pronunciations":list(KOKORO_PRONUNCIATIONS)}
    (root/"assets.json").write_text(json.dumps(out,indent=2),encoding="utf8")
    print("CUSTOM_V6_VOICES "+json.dumps(out),flush=True)
    return out

def verify_assets(root,manifest):
    for name,row in manifest["piper"].items():
        for suffix,key in ((".onnx","model"),(".onnx.json","config"),(".MODEL_CARD","card")):
            if digest(root/(name+suffix))!=row["hashes"][key]:raise ValueError("Changed new Piper asset")
        if row["hashes"]["model"]!=PIPER[name]["sha256"]:raise ValueError("Changed pinned Piper model")
    for name,sha in manifest["kokoro"]["hashes"].items():
        path=root/(name if name.endswith(".pt") else "kokoro-"+name)
        if digest(path)!=sha:raise ValueError("Changed new Kokoro asset")
    if manifest["kokoro"]["hashes"]["kokoro-v1_0.pth"]!=KOKORO_SHA:raise ValueError("Changed pinned Kokoro model")

def planned_voices(lang):
    rows=[(f"piper:{name}:{sid}","native") for name,item in PIPER.items() if item["lang"]==lang for sid in item["ids"]]
    if lang=="es":
        rows += [("kokoro:"+name,pron) for name in KOKORO_VOICES for pron in KOKORO_PRONUNCIATIONS]
    return rows

def entries(lang):
    pos=[(label,p) for label in classes(lang)[1:] for p in VOCAB[lang][label]["phrases"]]
    extra=(["the total on my receipt is nine dollars","my sister works in membership sales",
            "we discussed different treatment names at dinner","the label includes the word appointment",
            "I counted seven boxes and two bags","the first answer was wrong, not a request",
            "the article mentioned a medical office","our school has six classrooms"]
           if lang=="en" else
           ["el recibo dice nueve dólares","mi hermana trabaja vendiendo membresías",
            "hablamos de nombres de tratamientos durante la cena","la etiqueta contiene la palabra cita",
            "conté siete cajas y dos bolsas","la primera respuesta fue incorrecta, no es una solicitud",
            "el artículo hablaba de una oficina médica","la escuela tiene seis aulas",
            "la palabra personal aparece en un formulario","el folleto describe varios servicios"])
    approved={normalize(p) for _,p in pos}
    dev={normalize(p) for p in expanded_negatives(lang,"dev")}
    neg={}
    for phrase in expanded_negatives(lang,"train")+extra:
        key=normalize(phrase)
        if not key or key in approved or key in dev:raise ValueError("Conflicting extension negative")
        neg.setdefault(key,phrase)
    return pos+[(UNKNOWN,p) for p in neg.values()]

def check_voice_split(lang):
    train={r[0] for r in speakers(lang,"train")}
    dev={r[0] for r in speakers(lang,"dev")}
    new={v for v,_ in planned_voices(lang)}
    if train&new or dev&new or any("norman" in v or "claude" in v or "joe" in v or "davefx" in v for v in new):
        raise ValueError("Reserved or duplicate speaker in extension")

def padded_variant(pcm,rng):
    # Reproduce the demonstrated digital-padding domain shift without cropping
    # or changing a single nonzero speech sample. No new inference default.
    pre=int(rng.integers(0,7))*160
    tail=int(rng.integers(4,8))*160
    out=bytes(pre*2)+pcm+bytes(tail*2)
    if len(out)>128000:raise ValueError("Padded training sample too long")
    f=features(out)
    if f is None:raise ValueError("Padded training sample has no features")
    return out,f

def waveform_stats(pcm):
    """Match the existing feature validity checks, without changing them."""
    if type(pcm) is not bytes or not 0<len(pcm)<=128000 or len(pcm)%2:
        raise ValueError("Invalid bounded raw synthetic PCM")
    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768
    rms=float(np.sqrt(np.mean(x*x)))
    peak=float(np.max(np.abs(x)))
    levels=np.array([np.sqrt(np.mean(x[i:i+80]**2)) for i in range(0,len(x),80)])
    active=np.flatnonzero(levels>=max(.003,float(levels.max())*.06))
    active_seconds=0.0
    trimmed_seconds=0.0
    if len(active):
        active_seconds=(int(active[-1])-int(active[0])+1)*.01
        trimmed_seconds=(min(len(x),(int(active[-1])+7)*80)-max(0,(int(active[0])-6)*80))/8000
    reason=("under-100ms" if len(x)<800 else "low-rms" if rms<.003 else
            "no-active-frames" if not len(active) else "short-active-span" if trimmed_seconds<.16 else
            "long-active-span" if trimmed_seconds>7.8 else "eligible")
    return {"samples":len(x),"seconds":len(x)/8000,"rms":rms,"peak":peak,
            "acRms":float(np.std(x)),"activeSeconds":active_seconds,
            "trimmedSeconds":trimmed_seconds,"featureGate":reason}

def prepare_synthetic_pcm(pcm):
    """Training-only repair of usable, complete source waveforms.

    Reject near-silent/DC or implausibly short output. Level correction is
    bounded and never clips. Slow down the entire waveform if its active span
    is too short; do not prepend silence to trick the feature-duration check.
    No runtime threshold change, label change, speech cropping or word splice.
    """
    source=waveform_stats(pcm)
    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)
    if source["seconds"]<.08 or source["acRms"]<.0008 or source["peak"]<.004:
        raise ValueError("Unusable source waveform: "+json.dumps(source))
    gain=min(8.0,.025/max(source["rms"],1e-9),.95/max(source["peak"],1e-9)) if source["rms"]<.012 else 1.0
    gain=max(1.0,gain)
    if gain>1.0:x=x*gain
    data=np.round(x).astype("<i2").tobytes()
    leveled=waveform_stats(data)
    stretch=1.0
    # Give genuinely short full utterances room for the existing rate/gain
    # augmentations. Interpolation preserves the entire sequence and endpoints.
    if 0<leveled["activeSeconds"]<.22:
        stretch=min(3.0,.25/leveled["activeSeconds"])
        n=round((len(x)-1)*stretch)+1
        if n>62400:raise ValueError("Synthetic duration repair exceeds bound")
        x=np.interp(np.linspace(0,len(x)-1,n),np.arange(len(x)),x)
        data=np.round(x).astype("<i2").tobytes()
    final=waveform_stats(data)
    if features(data) is None:
        raise ValueError("Unusable repaired waveform: "+json.dumps({"source":source,"final":final,"gain":gain,"stretch":stretch}))
    return data,{"source":source,"prepared":final,"gain":round(gain,5),"stretch":round(stretch,5)}

def render_extended_entry(render,rng,speaker,phrase):
    """Commit a complete condition set or retry the original full phrase.
    Include the endpoint-padding condition inside the same bounded retry.
    """
    for attempt in range(MAX_RENDER_ATTEMPTS):
        try:
            raw,length=render(attempt)
            pcm,quality=prepare_synthetic_pcm(raw)
            samples=[]
            for cond in CONDITIONS:
                sample=augment_v2(pcm,rng,cond,True)
                f=features(sample)
                if f is None:
                    raise ValueError("Unusable augmented "+cond+": "+json.dumps(waveform_stats(sample)))
                samples.append((cond,sample,f))
                if cond=="phone12db":
                    pp,pf=padded_variant(sample,rng)
                    samples.append(("phone12db-endpoint-pad",pp,pf))
            return length,attempt,samples,quality
        except ValueError as exc:
            reason=str(exc)
            print("CUSTOM_V6_RENDER_RETRY "+json.dumps({"voice":speaker,"phrase":phrase,"attempt":attempt+1,"reason":reason}),flush=True)
    raise ValueError(f"Exhausted {MAX_RENDER_ATTEMPTS} full-utterance renders: {speaker}/{phrase}: {reason}")

class Kokoro:
    def __init__(self,root):
        import os
        os.environ["HF_HUB_OFFLINE"]="1"
        os.environ["TRANSFORMERS_OFFLINE"]="1"
        os.environ["TORCH_FORCE_WEIGHTS_ONLY_LOAD"]="1"
        import torch
        from kokoro import KModel,KPipeline
        from misaki.espeak import EspeakG2P
        torch.set_num_threads(2)
        self.torch=torch
        model=KModel(repo_id=KOKORO_REPO,config=str(root/"kokoro-config.json"),
                     model=str(root/"kokoro-kokoro-v1_0.pth")).cpu().eval()
        self.model=model
        self.pipes={}
        self.packs={}
        for pron in KOKORO_PRONUNCIATIONS:
            pipe=KPipeline(lang_code="e",repo_id=KOKORO_REPO,model=model,device="cpu")
            pipe.g2p=EspeakG2P(language=pron)
            self.pipes[pron]=pipe
        for name in KOKORO_VOICES:
            pack=torch.load(root/(name+".pt"),map_location="cpu",weights_only=True)
            if not isinstance(pack,torch.Tensor) or pack.ndim not in (2,3) or not bool(torch.isfinite(pack).all()):
                raise ValueError("Invalid voice pack")
            self.packs[name]=pack
    def render(self,name,pron,phrase,rng,attempt):
        speed=float(rng.uniform(.88,1.12)) if attempt==0 else max(.65,.95-.1*attempt)
        with self.torch.inference_mode():
            results=list(self.pipes[pron](phrase,voice=self.packs[name],speed=speed))
        if len(results)!=1:raise ValueError("Synthetic phrase was split")
        gs,ps,audio=tuple(results[0])
        if not ps or audio is None or not len(audio):raise ValueError("No synthetic speech")
        raw=audio.detach().cpu().numpy().reshape(-1)
        if not np.isfinite(raw).all() or not 0<len(raw)<=24000*8:raise ValueError("Invalid generated audio")
        pcm=np.clip(raw*32767,-32768,32767).astype("<i2").tobytes()
        data=subprocess.run(["ffmpeg","-v","error","-f","s16le","-ac","1","-ar","24000","-i","pipe:0",
                   "-ac","1","-ar","8000","-f","s16le","pipe:1"],input=pcm,stdout=subprocess.PIPE,
                   stderr=subprocess.PIPE,timeout=15,check=True).stdout
        return data,round(1/speed,4)

def validate_extension(x,y,meta,lang,profiles=None):
    check_voice_split(lang)
    labels=classes(lang)
    profiles=planned_voices(lang) if profiles is None else list(profiles)
    if not profiles or not set(profiles)<=set(planned_voices(lang)) or len(set(profiles))!=len(profiles):raise ValueError("Unexpected extension profiles")
    limit=MAX_SHARD_SAMPLES if len(profiles)==1 else MAX_EXTENSION_SAMPLES
    if x.ndim!=2 or x.shape[1]!=DIM or x.dtype!=np.float32 or len(x)>limit or not np.isfinite(x).all():
        raise ValueError("Invalid extension features")
    if y.shape!=(len(x),) or y.dtype.kind not in "iu" or len(meta)!=len(x) or set(y.tolist())!=set(range(len(labels))):
        raise ValueError("Invalid extension labels")
    expected={(v,pron,label,p,cond) for v,pron in profiles for label,p in entries(lang) for cond in ALL_CONDITIONS}
    seen=set()
    for i,m in enumerate(meta):
        row=(m["voice"],m["pronunciation"],m["class"],m["phrase"],m["condition"])
        if row not in expected or row in seen or labels[int(y[i])]!=m["class"] or not re.fullmatch("[a-f0-9]{64}",m["pcmSha256"]):
            raise ValueError("Unexpected, repeated or mislabeled extension feature")
        seen.add(row)
    if seen!=expected:raise ValueError("Incomplete synthetic extension")

def canonical_hash(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,ensure_ascii=False,separators=(",",":")).encode("utf8")).hexdigest()

def shard_identity(lang,speaker,pron,asset_manifest):
    """Each shard is tied to exact source voices, text, feature and augmentation
    code and render version. Independent seed: generation order cannot change it.
    Increment RENDER_VERSION when changing any synthesis/repair implementation.
    """
    if (speaker,pron) not in planned_voices(lang):raise ValueError("Unknown training profile")
    if speaker.startswith("piper:"):
        source=asset_manifest["piper"][speaker.split(":")[1]]
    else:
        source=asset_manifest["kokoro"]
    return {"synthetic":True,"schema":SHARD_SCHEMA,"renderer":RENDER_VERSION,
            "lang":lang,"voice":speaker,"pronunciation":pron,"seed":SEED,
            "assetSha256":canonical_hash(source),"labelsSha256":canonical_hash(classes(lang)),
            "phrasesSha256":canonical_hash(entries(lang)),"conditions":list(ALL_CONDITIONS),
            "featureCodeSha256":digest(Path(__file__).with_name("custom_speech.py")),
            "augmentationCodeSha256":digest(Path(__file__).with_name("custom_speech_v2_train.py"))}

def shard_path(out,identity):
    return out/"shards"/identity["lang"]/canonical_hash(identity)

def write_shard(out,identity,x,y,meta):
    lang=identity["lang"]
    validate_extension(x,y,meta,lang,[(identity["voice"],identity["pronunciation"])])
    target=shard_path(out,identity)
    target.parent.mkdir(parents=True,exist_ok=True)
    if target.exists():raise ValueError("Refusing to overwrite existing speaker shard")
    # Write all files into a temporary sibling and publish only as a complete
    # directory. Interrupted tmp directories are not resumable completed shards.
    tmp=Path(tempfile.mkdtemp(prefix=".incomplete-",dir=target.parent))
    try:
        ff=tmp/"features.npz";mf=tmp/"corpus.json"
        np.savez_compressed(ff,x=x,y=y,labels=np.array(classes(lang)))
        mf.write_text(json.dumps(meta,ensure_ascii=False),encoding="utf8")
        row={"identity":identity,"samples":len(y),"featureSha256":digest(ff),"corpusSha256":digest(mf),
             "complete":True}
        (tmp/"manifest.json").write_text(json.dumps(row,indent=2,ensure_ascii=False),encoding="utf8")
        tmp.rename(target)
    finally:
        if tmp.exists():shutil.rmtree(tmp)
    return row

def read_shard(out,identity):
    p=shard_path(out,identity)
    manifest_path=p/"manifest.json";ff=p/"features.npz";mf=p/"corpus.json"
    if any(f.is_symlink() for f in (p,manifest_path,ff,mf)) or manifest_path.stat().st_size>64000:
        raise ValueError("Invalid speaker shard paths")
    row=json.loads(manifest_path.read_text(encoding="utf8"))
    if row.get("complete") is not True or row.get("identity")!=identity:
        raise ValueError("Changed speaker shard identity")
    if ff.stat().st_size>16*1024*1024 or mf.stat().st_size>8*1024*1024 or digest(ff)!=row["featureSha256"] or digest(mf)!=row["corpusSha256"]:
        raise ValueError("Changed bounded speaker shard")
    with zipfile.ZipFile(ff) as z:
        if len(z.infolist())!=3 or set(z.namelist())!={"x.npy","y.npy","labels.npy"} or sum(i.file_size for i in z.infolist())>16*1024*1024:
            raise ValueError("Invalid speaker shard archive")
    with np.load(ff,allow_pickle=False) as z:
        if z["labels"].tolist()!=classes(identity["lang"]):raise ValueError("Changed shard labels")
        x,y=z["x"],z["y"]
    meta=json.loads(mf.read_text(encoding="utf8"))
    validate_extension(x,y,meta,identity["lang"],[(identity["voice"],identity["pronunciation"])])
    if row["samples"]!=len(y):raise ValueError("Changed shard sample count")
    return x,y,meta,row

def generate_profile(identity,render_for):
    lang=identity["lang"];speaker=identity["voice"];pron=identity["pronunciation"]
    seed=int(canonical_hash(identity)[:16],16)
    rng=np.random.default_rng(seed)
    labels=classes(lang);x=[];y=[];meta=[]
    for label,phrase in entries(lang):
        length,retry,samples,quality=render_extended_entry(lambda attempt:render_for(phrase,rng,attempt),rng,speaker,phrase)
        # Exact confirmed prior failure is now observable even on first-pass success.
        if (speaker=="piper:en_US-libritts-high:0" and phrase=="bye") or retry:
            print("CUSTOM_V6_RENDER_EVIDENCE "+json.dumps({"voice":speaker,"phrase":phrase,"retries":retry,**quality}),flush=True)
        for cond,pcm,f in samples:
            x.append(f);y.append(labels.index(label))
            meta.append({"voice":speaker,"pronunciation":pron,"class":label,"phrase":phrase,"condition":cond,
                         "lengthScale":length,"renderRetries":retry,"pcmSha256":hashlib.sha256(pcm).hexdigest(),
                         "seconds":len(pcm)/16000,"sourceSeconds":quality["source"]["seconds"],
                         "sourceRms":quality["source"]["rms"],"repairGain":quality["gain"],"repairStretch":quality["stretch"]})
            if len(y)>MAX_SHARD_SAMPLES:raise ValueError("Speaker shard exceeds sample bound")
    return np.stack(x),np.array(y,dtype=np.int64),meta

def prepare_lang(lang,root,out,asset_manifest):
    from piper_tts import PiperVoice
    xparts=[];yparts=[];meta=[];shards=[];failures=[]
    last=None;loaded=None;kokoro=None
    for speaker,pron in planned_voices(lang):
        identity=shard_identity(lang,speaker,pron,asset_manifest)
        try:
            reused=shard_path(out,identity).exists()
            if not reused:
                if speaker.startswith("piper:"):
                    _,name,sid=speaker.split(":")
                    if name!=last:
                        loaded=PiperVoice.load(str(root/(name+".onnx")),use_cuda=False);last=name
                    def render_for(phrase,rng,attempt):return piper_pcm(loaded,int(sid),phrase,rng,"train",retry=attempt)
                else:
                    if kokoro is None:kokoro=Kokoro(root)
                    name=speaker.split(":")[1]
                    def render_for(phrase,rng,attempt):return kokoro.render(name,pron,phrase,rng,attempt)
                xx,yy,mm=generate_profile(identity,render_for)
                write_shard(out,identity,xx,yy,mm)
            xx,yy,mm,row=read_shard(out,identity)
            xparts.append(xx);yparts.append(yy);meta.extend(mm)
            if len(meta)>MAX_EXTENSION_SAMPLES:raise ValueError("Current training batch exceeds in-memory extension bound")
            shards.append(row)
            print("CUSTOM_V6_SHARD "+json.dumps({"lang":lang,"voice":speaker,"pronunciation":pron,
                 "reused":reused,"samples":len(yy),"featureSha256":row["featureSha256"],
                 "corpusSha256":row["corpusSha256"]}),flush=True)
        except Exception as exc:
            # Do not accept or substitute a partially generated speaker. Finish
            # other independent profiles so their verified work survives.
            failures.append({"voice":speaker,"pronunciation":pron,"error":str(exc)})
            print("CUSTOM_V6_SHARD_FAILED "+json.dumps(failures[-1]),flush=True)
    if failures:
        (out/(lang+"-failures.json")).write_text(json.dumps(failures,indent=2,ensure_ascii=False),encoding="utf8")
        raise ValueError("Incomplete "+lang+" extension; "+str(len(failures))+" profile(s) failed; completed shards preserved")
    x=np.concatenate(xparts);y=np.concatenate(yparts)
    validate_extension(x,y,meta,lang)
    ff=out/(lang+"-extension.npz");mf=out/(lang+"-extension.json")
    np.savez_compressed(ff,x=x,y=y,labels=np.array(classes(lang)))
    mf.write_text(json.dumps(meta,ensure_ascii=False),encoding="utf8")
    failure_path=out/(lang+"-failures.json")
    if failure_path.exists():failure_path.unlink()
    return {"samples":len(y),"newSpeakers":len({v for v,_ in planned_voices(lang)}),
            "profiles":len(shards),"featureSha256":digest(ff),"corpusSha256":digest(mf),
            "retriedSamples":sum(m["renderRetries"]>0 for m in meta),
            "gainRepairedSamples":sum(m["repairGain"]>1 for m in meta),
            "durationRepairedSamples":sum(m["repairStretch"]>1 for m in meta),
            "utteranceConditionHours":round(sum(m["seconds"] for m in meta)/3600,6),
            "shards":[{"identity":r["identity"],"samples":r["samples"],
                       "featureSha256":r["featureSha256"],"corpusSha256":r["corpusSha256"]} for r in shards]}

def read_extension(root,lang,manifest):
    if manifest.get("synthetic") is not True or manifest.get("complete") is not True or manifest.get("schema")!=SCHEMA or manifest.get("seed")!=SEED:
        raise ValueError("Incompatible extension")
    row=manifest["languages"][lang];ff=root/(lang+"-extension.npz");mf=root/(lang+"-extension.json")
    if ff.stat().st_size>150*1024*1024 or mf.stat().st_size>30*1024*1024 or digest(ff)!=row["featureSha256"] or digest(mf)!=row["corpusSha256"]:
        raise ValueError("Changed bounded extension files")
    with zipfile.ZipFile(ff) as z:
        if set(z.namelist())!={"x.npy","y.npy","labels.npy"} or len(z.infolist())!=3 or sum(i.file_size for i in z.infolist())>180*1024*1024:
            raise ValueError("Invalid extension archive")
    with np.load(ff,allow_pickle=False) as z:
        if z["labels"].tolist()!=classes(lang):raise ValueError("Changed extension vocabulary")
        x,y=z["x"],z["y"]
    meta=json.loads(mf.read_text(encoding="utf8"));validate_extension(x,y,meta,lang)
    if row["samples"]!=len(y):raise ValueError("Changed extension sample count")
    return x,y,meta

def merge_training(base_root,extension_root,lang,bm,em):
    row=bm["languages"][lang]
    if row["featureSha256"]!=FEATURE_HASHES[lang] or row["corpusSha256"]!=CORPUS_HASHES[lang]:
        raise ValueError("Changed original corpus")
    x,y,tm,dx,dy,dm=load_language(base_root,lang,bm)
    nx,ny,nm=read_extension(extension_root,lang,em)
    if {m["voice"] for m in nm}&{m["voice"] for m in tm+dm}:raise ValueError("Training extension speaker overlap")
    return np.concatenate([x,nx]),np.concatenate([y,ny]),tm+nm,dx,dy,dm

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--assets",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--resume",action="store_true",help="Reuse only complete exact-identity verified speaker shards")
    args=p.parse_args()
    for lang in LANGS:check_voice_split(lang)
    manifest=assets(args.assets);verify_assets(args.assets,manifest)
    args.out.mkdir(parents=True,exist_ok=args.resume)
    result={"synthetic":True,"complete":False,"schema":SCHEMA,"seed":SEED,"renderer":RENDER_VERSION,
            "assets":manifest,"languages":{},"failures":[],
            "limitations":"New synthetic profiles only; Latin American G2P variant is not proof of authentic accent. Downstream distribution rights remain open."}
    for name in PIPER:shutil.copyfile(args.assets/(name+".MODEL_CARD"),args.out/(name+".MODEL_CARD"))
    for name in ("README.md","VOICES.md"):shutil.copyfile(args.assets/("kokoro-"+name),args.out/("kokoro-"+name))
    def persist():
        path=args.out/"manifest.json";tmp=args.out/"manifest.json.tmp"
        tmp.write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding="utf8");tmp.replace(path)
    persist()
    for lang in LANGS:
        try:
            result["languages"][lang]=prepare_lang(lang,args.assets,args.out,manifest)
            print("CUSTOM_V6_EXTENSION "+json.dumps({"lang":lang,**{k:v for k,v in result["languages"][lang].items() if k!="shards"}}),flush=True)
        except Exception as exc:
            result["failures"].append({"lang":lang,"error":str(exc)})
        persist()
    if result["failures"] or set(result["languages"])!=set(LANGS):
        raise ValueError("Incomplete bilingual extension; verified speaker shards saved for resume")
    result["complete"]=True;persist()
if __name__=="__main__":main()
