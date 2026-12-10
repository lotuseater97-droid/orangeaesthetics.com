"""V2 corpus-first experiment: mixed synthesizers, separate speakers, hard negatives.
Architecture, runtime dependencies and rejection floors unchanged from v1.
Only synthetic phrases; no production voice data. Training is offline after the
explicit pinned voice asset preparation step. V9 is not read by this script.
"""
import argparse
import audioop
import hashlib
import io
import json
import math
import shutil
import subprocess
import time
import wave
from pathlib import Path
from custom_speech import (LANGS,VOCAB,UNKNOWN,classes,normalize,features,train,
                           save_model,MIN_SCORE,MIN_MARGIN,np)
from custom_speech_train import VOICES,negative_phrases,synthesize,evaluate
from custom_speech_v2_assets import ASSETS,verify

UNKNOWN_WEIGHT=4
MAX_PER_CLASS=192
SEED=20261210
NAMES={"en":["Botox","Dysport","Xeomin","dermal fillers","microneedling","PRP","laser hair removal","IV therapy","NAD plus"],
       "es":["Botox","Dysport","Xeomin","rellenos dérmicos","microagujas","PRP","depilación láser","terapia intravenosa","NAD plus"]}
NUMBERS={"en":["zero","one","two","three","four","five","six","seven","eight","nine"],
         "es":["cero","uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve"]}
ADMIN={"en":["appointment","pricing","membership","callback","business hours","Spanish","services"],
       "es":["cita","precio","membresía","llamada","horario","inglés","servicios"]}

def expanded_negatives(lang,split):
    out=list(negative_phrases(lang,split))
    for word in NAMES[lang]+ADMIN[lang]:
        if lang=="en":
            out += ([f"don't select {word}",f"I heard the word {word} on the radio",f"not {word} today"] if split=="train"
                    else [f"anything except {word} please",f"someone mentioned {word} at lunch"])
        else:
            out += ([f"no elijas {word}",f"escuché la palabra {word} en la radio",f"hoy no {word}"] if split=="train"
                    else [f"cualquier cosa menos {word} por favor",f"alguien mencionó {word} durante la comida"])
    nums=NUMBERS[lang]
    for i,w in enumerate(nums):
        next_word=nums[(i+3)%10]
        if lang=="en":
            out += ([f"not option {w}",f"I bought {w} apples",f"{w} or {next_word}",f"the number is {w} {next_word} {w}"] if split=="train"
                    else [f"don't choose number {w}",f"there are {w} chairs",f"{next_word} and then {w}"])
        else:
            out += ([f"no la opción {w}",f"compré {w} manzanas",f"{w} o {next_word}",f"el número es {w} {next_word} {w}"] if split=="train"
                    else [f"no marques el número {w}",f"hay {w} sillas",f"{next_word} y después {w}"])
    out += ({"en":["boat docks","see a man","this port","one moment please","can you hear the music","my friend said hello","I have to leave now"],
             "es":["tengo tos","se oye mal","dos puertos","un momento por favor","se escucha música","mi amiga dijo hola","me tengo que ir"]}[lang]
            if split=="train" else
            {"en":["the boat is at the dock","see my cousin","the airport is busy","which shirt looks better","call the taxi"],
             "es":["el barco está en el puerto","veo a mi primo","el aeropuerto está ocupado","qué camisa se ve mejor","llama al taxi"]}[lang])
    # No exact approved aliases are ever labeled unknown.
    approved={normalize(p) for row in VOCAB[lang].values() for p in row["phrases"]}
    unique={}
    for text in out:
        key=normalize(text)
        if not key or key in approved:
            raise ValueError("Conflicting negative text: "+text)
        unique.setdefault(key,text)
    return list(unique.values())

def speakers(lang,split):
    rows=[("espeak:"+v,None,None,v) for v in VOICES[lang][split]]
    for name,asset in ASSETS.items():
        if asset["lang"]==lang:
            rows.extend((f"piper:{name}:{sid}",name,sid,None) for sid in asset[split])
    return rows

def validate_split():
    for lang in LANGS:
        assert not {r[0] for r in speakers(lang,"train")}.intersection(r[0] for r in speakers(lang,"dev"))
        assert not {normalize(x) for x in expanded_negatives(lang,"train")}.intersection(normalize(x) for x in expanded_negatives(lang,"dev"))

def piper_pcm(voice,sid,phrase,rng,split,retry=0):
    from piper_tts import SynthesisConfig
    wav=io.BytesIO()
    length=(float(rng.uniform(.80,1.22)) if split=="train" else 1.0) if retry==0 else (1.05+.15*retry)
    # Use each explicit speaker id; no voice substitution or silent fallback.
    with wave.open(wav,"wb") as output:
        voice.synthesize_wav(phrase,output,syn_config=SynthesisConfig(
            speaker_id=sid,length_scale=length,noise_scale=.5,noise_w_scale=.333))
    # Match the real fixture generator's telephone sample-rate conversion.
    pcm=subprocess.run(["ffmpeg","-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],
                       input=wav.getvalue(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                       timeout=15,check=True).stdout
    if not 0<len(pcm)<=128000 or len(pcm)%2:
        raise ValueError("Invalid bounded synthetic voice sample")
    return pcm,length

def augment_v2(pcm,rng,condition,training):
    if condition not in ("clean","phone12db","phone6db","phone18db"):
        raise ValueError("Unknown augmentation condition")
    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)
    if training:
        # Gentle pitch/rate perturbation and telephone channel variation; don't
        # crop away negations or fragments. Keep complete utterances.
        speed=float(rng.uniform(.90,1.10))
        src=np.arange(len(x))
        dest=np.arange(0,len(x)-1,speed)
        x=np.interp(dest,src,x).astype(np.float32)
        if len(x)>128:
            tilt=float(rng.uniform(-.12,.32))
            x[1:]=x[1:]-tilt*x[:-1]
            delay=int(rng.integers(32,121))
            if len(x)>delay:
                x[delay:]+=float(rng.uniform(0,.16))*x[:-delay]
        x*=float(rng.uniform(.45,1.15))
    if condition!="clean":
        snr={"phone12db":12,"phone6db":6,"phone18db":18}[condition]
        rms=float(np.sqrt(np.mean(x*x)))
        # Same fixed nominal SNR in development; train across SNRs and channel shapes.
        noise=rng.uniform(-1,1,len(x)) if not training else rng.normal(0,1,len(x))
        noise=noise/max(1e-9,float(np.sqrt(np.mean(noise*noise))))
        x=x+noise*max(1,rms/(10**(snr/20)))
    x=np.clip(x,-32768,32767).astype("<i2").tobytes()
    return audioop.ulaw2lin(audioop.lin2ulaw(x,2),2) if condition!="clean" else x

MAX_RENDER_ATTEMPTS=4

def render_entry(render,rng,conditions,training,speaker,phrase):
    """Keep every requested condition or explicitly fail. Retry the same full
    phrase and speaker; never relabel, shorten, substitute voices, or silently
    drop a short/quiet utterance. Feature-validity only, not model scores."""
    for attempt in range(MAX_RENDER_ATTEMPTS):
        reason=None
        try:
            pcm,length=render(attempt)
            if not 0<len(pcm)<=128000 or len(pcm)%2:
                raise ValueError("Invalid bounded PCM")
            if features(pcm) is None:
                raise ValueError("Unusable raw acoustic features")
            samples=[]
            for condition in conditions:
                sample=augment_v2(pcm,rng,condition,training)
                f=features(sample)
                if f is None:
                    raise ValueError("Unusable augmented acoustic features: "+condition)
                samples.append((condition,sample,f))
            return length,attempt,samples
        except ValueError as exc:
            reason=str(exc)
            print("CUSTOM_CORPUS_RETRY "+json.dumps({"speaker":speaker,"phrase":phrase,
                  "attempt":attempt+1,"reason":reason}),flush=True)
    raise ValueError(f"Exhausted {MAX_RENDER_ATTEMPTS} full-utterance renders: {speaker}/{phrase}: {reason}")

def corpus(lang,split,root,seed):
    from piper_tts import PiperVoice
    rng=np.random.default_rng(seed)
    labels=classes(lang)
    entries=[(label,phrase) for label in labels[1:] for phrase in VOCAB[lang][label]["phrases"]]
    entries += [(UNKNOWN,p) for p in expanded_negatives(lang,split)]
    x,y,meta=[],[],[]
    loaded_name=None
    voice=None
    training=split=="train"
    conditions=("clean","phone12db","phone6db","phone18db") if training else ("clean","phone12db")
    for speaker,name,sid,espeak in speakers(lang,split):
        if name!=loaded_name:
            voice=None
            if name:
                voice=PiperVoice.load(str(root/(name+".onnx")),use_cuda=False)
            loaded_name=name
        count_before=len(y)
        for label,phrase in entries:
            def render(attempt):
                if name:
                    return piper_pcm(voice,sid,phrase,rng,split,retry=attempt)
                speed=int(rng.integers(135,190)) if attempt==0 else max(100,145-15*attempt)
                pitch=int(rng.integers(40,63))
                return synthesize(espeak,phrase,speed,pitch),round(165/speed,4)
            length,attempt,samples=render_entry(render,rng,conditions,training,speaker,phrase)
            for condition,sample,f in samples:
                x.append(f);y.append(labels.index(label))
                meta.append({"class":label,"voice":speaker,"condition":condition,"phrase":phrase,
                             "lengthScale":length,"renderRetries":attempt,
                             "pcmSha256":hashlib.sha256(sample).hexdigest()})
                if len(y)>30000:
                    raise ValueError("Bounded corpus exceeded")
        print("CUSTOM_V2_CORPUS "+json.dumps({"lang":lang,"split":split,"voice":speaker,"samples":len(y)-count_before}),flush=True)
    return np.stack(x),np.array(y),meta

def summarize_by_synth(x,y,meta,weights):
    out={}
    for synth in ("piper","espeak"):
        indices=np.array([i for i,m in enumerate(meta) if m["voice"].startswith(synth+":")])
        if len(indices):
            out[synth]=evaluate(x[indices],y[indices],[meta[i] for i in indices],weights)
    return out

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--voices",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--epochs",type=int,default=70,choices=range(1,101))
    args=p.parse_args()
    validate_split()
    assets=verify(args.voices)
    args.out.mkdir(parents=True,exist_ok=False)
    manifest={"synthetic":True,"architecture":"OA-v1 log-mel 128-hidden MLP","trainingVersion":"v2-mixed-speakers",
              "seed":SEED,"numpy":np.__version__,"epochs":args.epochs,"unknownWeight":UNKNOWN_WEIGHT,
              "maxPerClass":MAX_PER_CLASS,"scoreFloor":MIN_SCORE,"marginFloor":MIN_MARGIN,
              "synthesizer":subprocess.check_output(["espeak-ng","--version"],text=True).strip(),
              "voiceAssets":assets,"voiceSplit":{lang:{s:[r[0] for r in speakers(lang,s)] for s in ("train","dev")} for lang in LANGS},
              "limitations":"Synthetic speakers only; v8 phrases overlap with approved training aliases. V9 untouched. Commercial/distribution review not established.",
              "languages":{}}
    for name in assets:
        shutil.copyfile(args.voices/(name+".MODEL_CARD"),args.out/(name+".MODEL_CARD"))
    for i,lang in enumerate(LANGS):
        t=time.perf_counter()
        x,y,tm=corpus(lang,"train",args.voices,SEED+i)
        dx,dy,dm=corpus(lang,"dev",args.voices,SEED+100+i)
        weights=train(x,y,len(classes(lang)),SEED+200+i,args.epochs,unknown_weight=UNKNOWN_WEIGHT,max_per_class=MAX_PER_CLASS)
        path=args.out/(lang+".npz")
        save_model(path,lang,weights)
        row={"classes":classes(lang),"trainSamples":len(y),"devSamples":len(dy),
             "trainNegativeSamples":int((y==0).sum()),"devNegativeSamples":int((dy==0).sum()),
             "trainManifestSha256":hashlib.sha256(json.dumps(tm,sort_keys=True).encode()).hexdigest(),
             "devManifestSha256":hashlib.sha256(json.dumps(dm,sort_keys=True).encode()).hexdigest(),
             "weightsSha256":hashlib.sha256(path.read_bytes()).hexdigest(),"bytes":path.stat().st_size,
             "parameters":sum(w.size for w in weights),"elapsedSeconds":round(time.perf_counter()-t,2),
             "development":evaluate(dx,dy,dm,weights),"developmentBySynthesizer":summarize_by_synth(dx,dy,dm,weights)}
        (args.out/(lang+"-corpus.json")).write_text(json.dumps({"train":tm,"dev":dm},ensure_ascii=False),encoding="utf8")
        manifest["languages"][lang]=row
        print("CUSTOM_V2_TRAIN "+json.dumps({"lang":lang,**row}),flush=True)
    (args.out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("CUSTOM_V2_TOTAL "+json.dumps({"bytes":sum(x["bytes"] for x in manifest["languages"].values()),
          "trainSamples":sum(x["trainSamples"] for x in manifest["languages"].values()),
          "devSamples":sum(x["devSamples"] for x in manifest["languages"].values())}),flush=True)
if __name__=="__main__":
    main()
