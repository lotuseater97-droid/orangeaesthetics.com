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
from pathlib import Path
from custom_speech import np, LANGS, classes, VOCAB, UNKNOWN, normalize, DIM, features
from custom_speech_v2_train import expanded_negatives, speakers, render_entry, piper_pcm
from custom_speech_v5_train import FEATURE_HASHES, CORPUS_HASHES
from custom_speech_prepare import read_manifest, load_language

SEED=20261213
SCHEMA="oa-diversity-extension-v1"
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
KOKORO_VOICES={"ef_dora":"d9d69b0f","em_alex":"5eac53f7","em_santa":"aa8620cb"}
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

def validate_extension(x,y,meta,lang):
    check_voice_split(lang)
    labels=classes(lang)
    if x.ndim!=2 or x.shape[1]!=DIM or x.dtype!=np.float32 or len(x)>30000 or not np.isfinite(x).all():
        raise ValueError("Invalid extension features")
    if y.shape!=(len(x),) or y.dtype.kind not in "iu" or len(meta)!=len(x) or set(y.tolist())!=set(range(len(labels))):
        raise ValueError("Invalid extension labels")
    expected={(v,pron,label,p,cond) for v,pron in planned_voices(lang) for label,p in entries(lang) for cond in ALL_CONDITIONS}
    seen=set()
    for i,m in enumerate(meta):
        row=(m["voice"],m["pronunciation"],m["class"],m["phrase"],m["condition"])
        if row not in expected or row in seen or labels[int(y[i])]!=m["class"] or not re.fullmatch("[a-f0-9]{64}",m["pcmSha256"]):
            raise ValueError("Unexpected, repeated or mislabeled extension feature")
        seen.add(row)
    if seen!=expected:raise ValueError("Incomplete synthetic extension")

def prepare_lang(lang,root,out,kokoro):
    from piper_tts import PiperVoice
    rng=np.random.default_rng(SEED+LANGS.index(lang))
    labels=classes(lang);phrases=entries(lang);x=[];y=[];meta=[]
    last=None;loaded=None
    for speaker,pron in planned_voices(lang):
        before=len(y)
        if speaker.startswith("piper:"):
            _,name,sid=speaker.split(":")
            if name!=last:
                loaded=PiperVoice.load(str(root/(name+".onnx")),use_cuda=False);last=name
            def render_for(phrase,attempt):return piper_pcm(loaded,int(sid),phrase,rng,"train",retry=attempt)
        else:
            name=speaker.split(":")[1]
            def render_for(phrase,attempt):return kokoro.render(name,pron,phrase,rng,attempt)
        for label,phrase in phrases:
            length,retry,samples=render_entry(lambda attempt:render_for(phrase,attempt),rng,CONDITIONS,True,speaker,phrase)
            for cond,pcm,f in list(samples):
                if cond=="phone12db":
                    pp,pf=padded_variant(pcm,rng);samples.append(("phone12db-endpoint-pad",pp,pf))
            for cond,pcm,f in samples:
                x.append(f);y.append(labels.index(label))
                meta.append({"voice":speaker,"pronunciation":pron,"class":label,"phrase":phrase,"condition":cond,
                             "lengthScale":length,"renderRetries":retry,"pcmSha256":hashlib.sha256(pcm).hexdigest()})
                if len(y)>30000:raise ValueError("Extension exceeds sample bound")
        print("CUSTOM_V6_CORPUS "+json.dumps({"lang":lang,"voice":speaker,"pronunciation":pron,"samples":len(y)-before}),flush=True)
    x=np.stack(x);y=np.array(y,dtype=np.int64)
    validate_extension(x,y,meta,lang)
    ff=out/(lang+"-extension.npz");mf=out/(lang+"-extension.json")
    np.savez_compressed(ff,x=x,y=y,labels=np.array(labels))
    mf.write_text(json.dumps(meta,ensure_ascii=False),encoding="utf8")
    return {"samples":len(y),"newSpeakers":len({v for v,_ in planned_voices(lang)}),
            "featureSha256":digest(ff),"corpusSha256":digest(mf),
            "retriedSamples":sum(m["renderRetries"]>0 for m in meta)}

def read_extension(root,lang,manifest):
    if manifest.get("synthetic") is not True or manifest.get("schema")!=SCHEMA or manifest.get("seed")!=SEED:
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
    args=p.parse_args()
    for lang in LANGS:check_voice_split(lang)
    manifest=assets(args.assets);verify_assets(args.assets,manifest)
    args.out.mkdir(parents=True,exist_ok=False)
    result={"synthetic":True,"schema":SCHEMA,"seed":SEED,"assets":manifest,"languages":{},
            "limitations":"New synthetic profiles only; Latin American G2P variant is not proof of authentic accent. Downstream distribution rights remain open."}
    import shutil
    for name in PIPER:shutil.copyfile(args.assets/(name+".MODEL_CARD"),args.out/(name+".MODEL_CARD"))
    for name in ("README.md","VOICES.md"):shutil.copyfile(args.assets/("kokoro-"+name),args.out/("kokoro-"+name))
    for lang in LANGS:
        result["languages"][lang]=prepare_lang(lang,args.assets,args.out,Kokoro(args.assets) if lang=="es" else None)
        (args.out/"manifest.json").write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding="utf8")
        print("CUSTOM_V6_EXTENSION "+json.dumps({"lang":lang,**result["languages"][lang]}),flush=True)
if __name__=="__main__":main()
