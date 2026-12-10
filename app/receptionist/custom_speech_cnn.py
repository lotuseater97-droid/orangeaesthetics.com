"""OA-v3 compact convolutional command classifier, NumPy-only local inference.
No training framework, network, Vosk or GPU dependency in this module.
Synthetic diagnostic only. Scores are not calibrated probabilities.
"""
from pathlib import Path
import zipfile
from custom_speech import (np, BANDS, STEPS, DIM, classes, features, softmax, decide,
                           MAX_BYTES, LANGS)

ARCH = "oa-cnn-v3"
CHANNELS = (16, 24, 32)
DENSE = 64
INPUT_CHANNELS = 2
FLAT = (STEPS//8)*(BANDS//8)*CHANNELS[-1]+1
KEYS = ("c1w","c1b","c2w","c2b","c3w","c3b","d1w","d1b","d2w","d2b")

def shapes(lang):
    n=len(classes(lang))
    return ((16,2,3,3),(16,),(24,16,3,3),(24,),(32,24,3,3),(32,),
            (DENSE,FLAT),(DENSE,),(n,DENSE),(n,))

def inputs(x):
    """Original log-mel grid and per-band centered speech modulation channel."""
    x=np.asarray(x,dtype=np.float32)
    if x.ndim!=2 or x.shape[1]!=DIM or not np.all(np.isfinite(x)):
        raise ValueError("Invalid bounded features")
    grid=x[:,:-1].reshape(-1,STEPS,BANDS)
    centered=np.clip(grid-grid.mean(axis=1,keepdims=True),-1.5,1.5)
    return np.stack((grid,centered),axis=1),x[:,-1:]

def conv(x,w,b):
    # PyTorch Conv2d cross-correlation, pad=1, stride=2, NCHW.
    padded=np.pad(x,((0,0),(0,0),(1,1),(1,1)))
    windows=np.lib.stride_tricks.sliding_window_view(padded,(3,3),axis=(2,3))[:,:,::2,::2]
    n,c,h,f,_,_=windows.shape
    matrix=windows.transpose(0,2,3,1,4,5).reshape(n*h*f,c*9)
    y=matrix @ w.reshape(w.shape[0],-1).T+b
    return np.maximum(y.reshape(n,h,f,-1).transpose(0,3,1,2),0)

def forward_cnn(x,weights):
    grid,duration=inputs(x)
    for i in (0,2,4):
        grid=conv(grid,weights[i],weights[i+1])
    flat=np.concatenate((grid.reshape(len(x),-1),duration),axis=1)
    hidden=np.maximum(flat@weights[6].T+weights[7],0)
    return softmax(hidden@weights[8].T+weights[9])

def validate(weights,lang):
    if len(weights)!=len(KEYS) or any(w.shape!=s or w.dtype!=np.float32 or
        not np.all(np.isfinite(w)) for w,s in zip(weights,shapes(lang))):
        raise ValueError("Invalid CNN weight arrays")
    return weights

def save_cnn(path,lang,weights):
    validate(weights,lang)
    np.savez_compressed(path,architecture=np.array(ARCH),lang=np.array(lang),
                        labels=np.array(classes(lang)),**dict(zip(KEYS,weights)))

def load_cnn(path,lang):
    path=Path(path)
    if lang not in LANGS or path.suffix!=".npz" or not path.is_file() or not 0<path.stat().st_size<=MAX_BYTES:
        raise ValueError("Explicit bounded CNN model required")
    with zipfile.ZipFile(path) as archive:
        expected={k+".npy" for k in ("architecture","lang","labels",*KEYS)}
        if set(archive.namelist())!=expected or len(archive.infolist())!=len(expected) or sum(i.file_size for i in archive.infolist())>MAX_BYTES:
            raise ValueError("Invalid CNN archive")
    with np.load(path,allow_pickle=False) as model:
        if str(model["architecture"])!=ARCH or str(model["lang"])!=lang or model["labels"].tolist()!=classes(lang):
            raise ValueError("Incompatible CNN vocabulary or architecture")
        return validate([model[k] for k in KEYS],lang)

def recognize_cnn(pcm,rate,lang,context,weights):
    x=features(pcm,rate)
    if x is None:
        return {"synthetic":True,"text":"","confidence":0.0,"decision":"silence-or-duration"}
    # Preserve the existing .85/.20 global unknown/eligibility rejection policy.
    return decide(forward_cnn(x[None,:],weights)[0],lang,context)
