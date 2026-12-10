"""Own bilingual sequence recognition: bounded acoustic features and decision contract.
No pretrained recognizer, language model, phonemizer, or TTS is required here.
This module is a synthetic diagnostic component, not live call authorization.
"""
import hashlib
import json
import math
from pathlib import Path
from custom_speech import np, LANGS, VOCAB, UNKNOWN, CONTEXTS, MIN_SCORE, MIN_MARGIN, classes, pcm8, mel

SCHEMA="oa-sequence-logmel40-v1"
ARCH="oa-bilingual-sequence-50m-v1"
RATE=8000
BANDS=40
HOP=80
WINDOW=200
MAX_FRAMES=800
MAX_PHONE_TOKENS=180
BLANK="<blank>"
UNSEEN="<unseen>"
LABELS=[(lang,label) for lang in LANGS for label in classes(lang)]
DIMS={"width":512,"layers":16,"heads":8,"ff":2048}
frequencies=np.fft.rfftfreq(256,1/RATE)
edges=700*(10**(np.linspace(mel(100),mel(3800),BANDS+2)/2595)-1)
BANK=np.stack([np.maximum(0,np.minimum((frequencies-a)/(b-a),(c-frequencies)/(c-b)))
               for a,b,c in zip(edges,edges[1:],edges[2:])]).astype(np.float32)
WIN=np.hanning(WINDOW).astype(np.float32)

def digest(path):
    with Path(path).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()

def canonical_hash(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False,separators=(",",":")).encode("utf8")).hexdigest()

def features(pcm,rate=RATE):
    pcm=pcm8(pcm,rate)
    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768
    if len(x)<800 or float(np.sqrt(np.mean(x*x)))<.003:return None
    levels=np.array([np.sqrt(np.mean(x[i:i+HOP]**2)) for i in range(0,len(x),HOP)])
    active=np.flatnonzero(levels>=max(.003,float(levels.max())*.06))
    if not len(active):return None
    # Keep complete bounded time sequence including real endpoint padding.
    # The existing gate is retained; no crop removes a word or negation.
    span=(min(len(x),(int(active[-1])+7)*HOP)-max(0,(int(active[0])-6)*HOP))/RATE
    if not .16<=span<=7.8:return None
    count=max(1,math.ceil((len(x)-WINDOW)/HOP)+1)
    if count>MAX_FRAMES:return None
    x=np.pad(x,(0,max(0,(count-1)*HOP+WINDOW-len(x))))
    frames=np.lib.stride_tricks.sliding_window_view(x,WINDOW)[::HOP]
    power=np.abs(np.fft.rfft(frames*WIN,n=256,axis=1))**2
    bands=np.log(np.maximum(power@BANK.T,1e-8))
    bands=np.clip(bands-float(bands.max()),-12,0)/6+1
    out=bands.astype(np.float32)
    return out if np.isfinite(out).all() else None

def collapse_ctc(ids):
    out=[];last=None
    for val in ids:
        val=int(val)
        if val!=last and val!=0:out.append(val)
        last=val
    return tuple(out)

def softmax(logits):
    a=np.asarray(logits,dtype=np.float64)
    if a.ndim!=1 or not np.isfinite(a).all():raise ValueError("Invalid intent logits")
    p=np.exp(a-a.max());return p/p.sum()

def decide(logits,phones,lang,context,lexicon):
    """Global winner, existing floors, exact full phonetic sequence agreement.
    Never force a valid command or reinterpret confirmation/number collection.
    The experimental classifier score is not a calibrated probability.
    """
    out={"synthetic":True,"text":"","confidence":0.0,"decision":"rejected"}
    if lang not in LANGS or context not in CONTEXTS:return out
    p=softmax(logits)
    if len(p)!=len(LABELS):return out
    order=np.argsort(p);i,j=int(order[-1]),int(order[-2])
    predicted,label=LABELS[i];score=float(p[i]);margin=float(p[i]-p[j])
    out.update({"classId":label,"modelScore":score,"margin":margin,"predictedLanguage":predicted})
    phrase=VOCAB[lang].get(label,{}).get("contexts",{}).get(context)
    if predicted!=lang or label==UNKNOWN or not phrase or score<MIN_SCORE or margin<MIN_MARGIN:return out
    # Lexicon maps the complete CTC symbol sequence to a set of labels. A
    # homophone collision across different labels never authorizes a command.
    if lexicon.get((lang,tuple(phones)),set())!={label}:return out
    return {**out,"text":phrase,"confidence":score,"decision":"accepted"}
