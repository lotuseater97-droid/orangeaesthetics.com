"""Differentiable Spanish phonetic feedback from an independent own listener.
Training-only native utterance targets; no external speech model, no reference
input at inference, no replacement of the acoustic/duration/runtime model.
"""
import math
from oa_voice_v12_phase_train import iterative
from oa_sequence import BANK,WIN,HOP,WINDOW,MAX_FRAMES
from oa_full_hybrid_model import torch,nn,full_logp

def waveform_features(wav):
    # Same 16k->8k decimation and quantized power-band frontend as the
    # existing numeric listener, with straight-through quantization.
    if wav.ndim!=2 or wav.shape[0]!=1 or wav.shape[1]<1600:return None
    x=wav.clamp(-.98,.98)[:,::2]
    q=(x*32767).trunc()/32768
    x=x+(q-x).detach()
    count=max(1,math.ceil((x.shape[1]-WINDOW)/HOP)+1)
    if count>MAX_FRAMES:return None
    x=nn.functional.pad(x,(0,max(0,(count-1)*HOP+WINDOW-x.shape[1])))
    frames=x.unfold(1,WINDOW,HOP)
    win=torch.as_tensor(WIN,dtype=x.dtype,device=x.device);bank=torch.as_tensor(BANK,dtype=x.dtype,device=x.device)
    power=torch.fft.rfft(frames*win,n=256,dim=-1).abs().square()
    bands=(power@bank.T).clamp(min=1e-8).log()
    return (bands-bands.amax((1,2),keepdim=True)).clamp(-12,0)/6+1

def phone_feedback(mel,linear,phase,listener,phones,old_mel,old_linear):
    wav,_=iterative(mel,linear,phase,iterations=2);features=waveform_features(wav)
    if features is None:return None
    target=torch.tensor(phones,dtype=torch.long);required=len(phones)+sum(a==b for a,b in zip(phones,phones[1:]))
    if required>(features.shape[1]+1)//2:return None
    lens=torch.tensor([features.shape[1]]);lang=torch.tensor([1]);tl=torch.tensor([len(phones)])
    def ctc(f):
        x,v,n,*_=listener.encode(f,lens,lang);lp=full_logp(listener,x)
        return nn.functional.ctc_loss(lp.transpose(0,1),target,n,tl,blank=0,zero_infinity=False)
    with torch.no_grad():
        oldwav,_=iterative(old_mel,old_linear,phase,iterations=2);oldf=waveform_features(oldwav)
        if oldf is None or oldf.shape!=features.shape:raise ValueError("Changed retained phone-feedback shape")
        baseline=ctc(oldf)
    current=ctc(features)
    if not bool(torch.isfinite(current)) or not bool(torch.isfinite(baseline)):raise ValueError("Nonfinite own listener CTC feedback")
    # Native spectral and waveform losses remain primary. This objective is
    # a diagnostic training signal, not human intelligibility.
    return current+.25*(current-baseline).clamp(min=0),float(current.detach()),float(baseline.detach())
