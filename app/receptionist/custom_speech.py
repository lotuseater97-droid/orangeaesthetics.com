"""OA command classifier v1. Train our own small weights; inference uses only NumPy.
Synthetic-only diagnostic. This is not transcription, a calibrated probability,
clinical triage, or authorization to confirm a request.
"""
import audioop
import json
import math
import os
from pathlib import Path
import unicodedata

# Bound BLAS before NumPy is imported. No GPU or training framework at runtime.
for key in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[key] = "1"
import numpy as np

VERSION = 1
RATE = 8000
BANDS = 24
STEPS = 32
DIM = BANDS * STEPS + 1
HIDDEN = 128
MAX_BYTES = 25 * 1024 * 1024
MIN_SCORE = .85
MIN_MARGIN = .20
UNKNOWN = "__unknown__"
LANGS = ("en", "es")
CONTEXTS = ("menu", "price", "service", "restricted")
LANGUAGE_COMMANDS = ("english", "spanish", "ingles", "espanol")
SOURCE = Path(__file__).with_name("guided-phrases.json")

def normalize(text):
    text = unicodedata.normalize("NFD", text)
    text = "".join(c for c in text if unicodedata.category(c) != "Mn").lower()
    return " ".join("".join(c if c.isascii() and c.isalnum() else " " for c in text).split())

def vocabulary():
    raw = json.loads(SOURCE.read_text(encoding="utf8"))
    result = {}
    for lang in LANGS:
        labels = {}
        for context in CONTEXTS:
            common = {k:v for k,v in raw["common"][lang].items()
                      if context == "menu" or k not in LANGUAGE_COMMANDS}
            groups = [common]
            if context == "menu":
                groups.append(raw["menu"][lang])
            if context in ("price", "service"):
                groups.append(raw["selection"][lang])
            if context != "restricted":
                groups.append({k:v for k,v in raw["numbers"][lang].items()
                               if context != "menu" or int(k) <= 6})
            if context == "service":
                groups.append({"callback":["callback","general callback","call me back"]} if lang=="en"
                              else {"llamada":["llamada","devolución de llamada"]})
            seen = {}
            for group in groups:
                for label, phrases in group.items():
                    item = labels.setdefault(label, {"phrases": [], "contexts": {}})
                    for phrase in phrases:
                        key = normalize(phrase)
                        if key in seen and seen[key] != label:
                            raise ValueError("Ambiguous approved vocabulary")
                        seen[key] = label
                        if phrase not in item["phrases"]:
                            item["phrases"].append(phrase)
                    item["contexts"][context] = phrases[0]
        # Same acoustic phrase cannot train two different labels, even in different contexts.
        seen = {}
        for label,item in labels.items():
            for phrase in item["phrases"]:
                key = normalize(phrase)
                if key in seen and seen[key] != label:
                    raise ValueError("Conflicting acoustic labels")
                seen[key] = label
        result[lang] = labels
    return result

VOCAB = vocabulary()
def classes(lang):
    return [UNKNOWN] + sorted(VOCAB[lang])

def mel(hz):
    return 2595 * np.log10(1 + hz / 700)

def filterbank():
    hz = 700 * (10 ** (np.linspace(mel(100), mel(3800), BANDS+2)/2595) - 1)
    frequencies = np.fft.rfftfreq(256, 1/RATE)
    return np.stack([np.maximum(0, np.minimum((frequencies-a)/(b-a), (c-frequencies)/(c-b)))
                     for a,b,c in zip(hz, hz[1:], hz[2:])]).astype(np.float32)

BANK = filterbank()
WINDOW = np.hanning(200).astype(np.float32)

def pcm8(pcm, rate):
    if type(pcm) is not bytes or rate not in (8000,16000,22050,24000,44100,48000) or not 0 < len(pcm) <= rate*16 or len(pcm)%2:
        raise ValueError("Invalid bounded mono PCM")
    return pcm if rate == RATE else audioop.ratecv(pcm,2,1,rate,RATE,None)[0]

def features(pcm, rate=RATE):
    pcm = pcm8(pcm, rate)
    x = np.frombuffer(pcm,dtype="<i2").astype(np.float32) / 32768
    if len(x)<800 or float(np.sqrt(np.mean(x*x))) < .003:
        return None
    # Trim only clearly quiet edges, preserving context rather than detecting isolated keywords.
    levels = np.array([np.sqrt(np.mean(x[i:i+80]**2)) for i in range(0,len(x),80)])
    active = np.flatnonzero(levels >= max(.003, float(levels.max())*.06))
    if not len(active):
        return None
    x = x[max(0,(int(active[0])-6)*80):min(len(x),(int(active[-1])+7)*80)]
    seconds = len(x)/RATE
    if seconds < .16 or seconds > 7.8:
        return None
    x = np.pad(x, (0,max(0,200-len(x))))
    frames = np.lib.stride_tricks.sliding_window_view(x,200)[::80]
    power = np.abs(np.fft.rfft(frames*WINDOW,n=256,axis=1))**2
    bands = np.log(np.maximum(power @ BANK.T, 1e-8))
    bands = np.clip(bands-float(bands.max()), -12, 0)/6+1
    src = np.arange(len(bands))
    dst = np.linspace(0,len(bands)-1,STEPS)
    grid = np.stack([np.interp(dst,src,bands[:,i]) for i in range(BANDS)],axis=1)
    out = np.concatenate([grid.ravel(),[math.log1p(seconds)]]).astype(np.float32)
    return out if np.all(np.isfinite(out)) else None

def softmax(logits):
    z = logits - logits.max(axis=-1,keepdims=True)
    p = np.exp(z)
    return p / p.sum(axis=-1,keepdims=True)

def forward(x, weights):
    w1,b1,w2,b2 = weights
    h = np.maximum(x @ w1 + b1,0)
    return softmax(h @ w2 + b2)

def train(x,y,n,seed,epochs=70,unknown_weight=1,max_per_class=96):
    if x.ndim != 2 or x.shape[1] != DIM or len(x)!=len(y) or not len(y) or set(y.tolist())!=set(range(n)):
        raise ValueError("Training requires every class")
    if type(unknown_weight) is not int or not 1<=unknown_weight<=8 or type(max_per_class) is not int or not 24<=max_per_class<=192:
        raise ValueError("Invalid bounded training balance")
    rng = np.random.default_rng(seed)
    w1 = (rng.standard_normal((DIM,HIDDEN))*np.sqrt(2/DIM)).astype(np.float32)
    w2 = (rng.standard_normal((HIDDEN,n))*np.sqrt(2/HIDDEN)).astype(np.float32)
    weights = [w1,np.zeros(HIDDEN,np.float32),w2,np.zeros(n,np.float32)]
    m = [np.zeros_like(w) for w in weights]
    v = [np.zeros_like(w) for w in weights]
    groups = [np.flatnonzero(y==i) for i in range(n)]
    # Class-balanced sampling, including an explicit unknown class.
    step = 0
    count = min(max_per_class,max(24,max(len(g) for g in groups)))
    for epoch in range(epochs):
        counts = [count*unknown_weight] + [count]*(n-1)
        indices = np.concatenate([rng.choice(g,k,replace=len(g)<k) for g,k in zip(groups,counts)])
        rng.shuffle(indices)
        for i in range(0,len(indices),64):
            ids = indices[i:i+64]
            xx,yy = x[ids],y[ids]
            hidden = np.maximum(xx@weights[0]+weights[1],0)
            p = softmax(hidden@weights[2]+weights[3])
            p[np.arange(len(yy)),yy]-=1
            p/=len(yy)
            dh=(p@weights[2].T)*(hidden>0)
            grads=[xx.T@dh+1e-4*weights[0],dh.sum(axis=0),hidden.T@p+1e-4*weights[2],p.sum(axis=0)]
            step+=1
            for k,g in enumerate(grads):
                m[k]=.9*m[k]+.1*g
                v[k]=.999*v[k]+.001*g*g
                weights[k]-=.001*(m[k]/(1-.9**step))/(np.sqrt(v[k]/(1-.999**step))+1e-8)
    return weights

def save_model(path,lang,weights):
    np.savez_compressed(path,version=np.array(VERSION),lang=np.array(lang),
                        labels=np.array(classes(lang)),w1=weights[0],b1=weights[1],w2=weights[2],b2=weights[3])

def load_model(path,lang):
    path=Path(path)
    if path.suffix!=".npz" or not path.is_file() or not 0<path.stat().st_size<=MAX_BYTES:
        raise ValueError("Explicit bounded local model required")
    import zipfile
    with zipfile.ZipFile(path) as archive:
        expected={"version.npy","lang.npy","labels.npy","w1.npy","b1.npy","w2.npy","b2.npy"}
        if set(archive.namelist())!=expected or len(archive.infolist())!=len(expected) or sum(i.file_size for i in archive.infolist())>MAX_BYTES:
            raise ValueError("Invalid model archive")
    with np.load(path,allow_pickle=False) as model:
        labels=classes(lang)
        if int(model["version"])!=VERSION or str(model["lang"])!=lang or model["labels"].tolist()!=labels:
            raise ValueError("Incompatible model vocabulary or version")
        weights=[model[k] for k in ("w1","b1","w2","b2")]
        shapes=[(DIM,HIDDEN),(HIDDEN,),(HIDDEN,len(labels)),(len(labels),)]
        if any(w.shape!=s or w.dtype!=np.float32 or not np.all(np.isfinite(w)) for w,s in zip(weights,shapes)):
            raise ValueError("Invalid model weights")
    return weights

def decide(probs,lang,context):
    labels=classes(lang)
    blank={"synthetic":True,"text":"","confidence":0.0,"decision":"rejected"}
    if context not in CONTEXTS or len(probs)!=len(labels) or not np.all(np.isfinite(probs)) or np.any(probs<0) or np.any(probs>1) or not np.isclose(np.sum(probs),1,atol=1e-4):
        return blank
    order=np.argsort(probs)
    i,j=int(order[-1]),int(order[-2])
    score,margin=float(probs[i]),float(probs[i]-probs[j])
    label=labels[i]
    # Global classification before context validation. Never force an eligible class
    # or accept the runner-up when the winner is unknown or forbidden.
    phrase=VOCAB[lang].get(label,{}).get("contexts",{}).get(context)
    evidence={**blank,"classId":label,"modelScore":score,"margin":margin}
    if not phrase or score<MIN_SCORE or margin<MIN_MARGIN:
        return evidence
    return {**evidence,"text":phrase,"confidence":score,"decision":"accepted"}

def recognize(pcm,rate,lang,context,weights):
    x=features(pcm,rate)
    if x is None:
        return {"synthetic":True,"text":"","confidence":0.0,"decision":"silence-or-duration"}
    return decide(forward(x[None,:],weights)[0],lang,context)
