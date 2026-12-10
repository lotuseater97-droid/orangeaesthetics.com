"""OA-v3 compact convolutional command classifier, NumPy-only local inference.
No training framework, network, Vosk or GPU dependency in this module.
Synthetic diagnostic only. Scores are not calibrated probabilities.
"""
from pathlib import Path
import zipfile
from custom_speech import (np, BANDS, STEPS, DIM, classes, features, softmax, decide,
                           MAX_BYTES, LANGS)

ARCH = "oa-cnn-v3"
ARCH_WIDE = "oa-cnn-v4"
SPECS = {
    ARCH: {"channels":(16,24,32),"dense":64,"strides":(2,2,2),"inputs":2},
    ARCH_WIDE: {"channels":(32,48,64),"dense":128,"strides":(2,2,1),"inputs":3},
}
DENSE = 64
FLAT = (STEPS//8)*(BANDS//8)*32+1

def flat_size(arch):
    spec=SPECS[arch]
    h,f=STEPS,BANDS
    for stride in spec["strides"]:
        h,f=(h+stride-1)//stride,(f+stride-1)//stride
    return h*f*spec["channels"][-1]+1
KEYS = ("c1w","c1b","c2w","c2b","c3w","c3b","d1w","d1b","d2w","d2b")

def shapes(lang,arch=ARCH):
    n=len(classes(lang))
    spec=SPECS[arch]
    c1,c2,c3=spec["channels"]
    d=spec["dense"]
    return ((c1,spec["inputs"],3,3),(c1,),(c2,c1,3,3),(c2,),(c3,c2,3,3),(c3,),
            (d,flat_size(arch)),(d,),(n,d),(n,))

def inputs(x,arch=ARCH):
    """Original log-mel grid and per-band centered speech modulation channel."""
    x=np.asarray(x,dtype=np.float32)
    if x.ndim!=2 or x.shape[1]!=DIM or not np.all(np.isfinite(x)):
        raise ValueError("Invalid bounded features")
    grid=x[:,:-1].reshape(-1,STEPS,BANDS)
    centered=np.clip(grid-grid.mean(axis=1,keepdims=True),-1.5,1.5)
    channels=[grid,centered]
    if arch==ARCH_WIDE:
        # Ordered temporal changes help preserve onset, consonant and transition cues.
        delta=np.zeros_like(grid)
        delta[:,1:,:]=np.clip(grid[:,1:,:]-grid[:,:-1,:],-1.5,1.5)
        channels.append(delta)
    elif arch!=ARCH:
        raise ValueError("Unknown CNN architecture")
    return np.stack(channels,axis=1),x[:,-1:]

def conv(x,w,b,stride=2):
    # PyTorch Conv2d cross-correlation, pad=1, declared stride, NCHW.
    padded=np.pad(x,((0,0),(0,0),(1,1),(1,1)))
    windows=np.lib.stride_tricks.sliding_window_view(padded,(3,3),axis=(2,3))[:,:,::stride,::stride]
    n,c,h,f,_,_=windows.shape
    matrix=windows.transpose(0,2,3,1,4,5).reshape(n*h*f,c*9)
    y=matrix @ w.reshape(w.shape[0],-1).T+b
    return np.maximum(y.reshape(n,h,f,-1).transpose(0,3,1,2),0)

def forward_cnn(x,weights,arch=ARCH):
    grid,duration=inputs(x,arch)
    for i,stride in zip((0,2,4),SPECS[arch]["strides"]):
        grid=conv(grid,weights[i],weights[i+1],stride)
    flat=np.concatenate((grid.reshape(len(x),-1),duration),axis=1)
    hidden=np.maximum(flat@weights[6].T+weights[7],0)
    return softmax(hidden@weights[8].T+weights[9])

def validate(weights,lang,arch=ARCH):
    if len(weights)!=len(KEYS) or any(w.shape!=s or w.dtype!=np.float32 or
        not np.all(np.isfinite(w)) for w,s in zip(weights,shapes(lang,arch))):
        raise ValueError("Invalid CNN weight arrays")
    return weights

def save_cnn(path,lang,weights,arch=ARCH):
    validate(weights,lang,arch)
    np.savez_compressed(path,architecture=np.array(arch),lang=np.array(lang),
                        labels=np.array(classes(lang)),**dict(zip(KEYS,weights)))

def load_cnn(path,lang,arch=ARCH):
    path=Path(path)
    if lang not in LANGS or path.suffix!=".npz" or not path.is_file() or not 0<path.stat().st_size<=MAX_BYTES:
        raise ValueError("Explicit bounded CNN model required")
    with zipfile.ZipFile(path) as archive:
        expected={k+".npy" for k in ("architecture","lang","labels",*KEYS)}
        if set(archive.namelist())!=expected or len(archive.infolist())!=len(expected) or sum(i.file_size for i in archive.infolist())>MAX_BYTES:
            raise ValueError("Invalid CNN archive")
    with np.load(path,allow_pickle=False) as model:
        if str(model["architecture"])!=arch or str(model["lang"])!=lang or model["labels"].tolist()!=classes(lang):
            raise ValueError("Incompatible CNN vocabulary or architecture")
        return validate([model[k] for k in KEYS],lang,arch)

def recognize_cnn(pcm,rate,lang,context,weights,arch=ARCH):
    x=features(pcm,rate)
    if x is None:
        return {"synthetic":True,"text":"","confidence":0.0,"decision":"silence-or-duration"}
    # Preserve the existing .85/.20 global unknown/eligibility rejection policy.
    return decide(forward_cnn(x[None,:],weights,arch)[0],lang,context)
