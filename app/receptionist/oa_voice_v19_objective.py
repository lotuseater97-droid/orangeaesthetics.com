"""Native spectrotemporal detail learning. Train-only, frozen prior baseline."""
import torch
from torch import nn

def detail(mel,linear,tm,tl):
    if mel.shape!=tm.shape or linear.shape!=tl.shape:raise ValueError("Changed aligned spectral shapes")
    terms=[]
    for x,y in ((mel,tm),(linear,tl)):
        # Match local formant/spectral contrasts and utterance mean spectrum,
        # not only pointwise bins. No target duration or inference-time hints.
        dx=x[:,:,1:]-x[:,:,:-1];dy=y[:,:,1:]-y[:,:,:-1]
        local=nn.functional.smooth_l1_loss(dx,dy,beta=.06)
        mean=nn.functional.l1_loss(x.mean(1),y.mean(1))
        dev=nn.functional.l1_loss(x.std(1,unbiased=False),y.std(1,unbiased=False))
        terms.append(local+.35*mean+.35*dev)
    return torch.stack(terms).mean()

def spectral_detail(mel,linear,tm,tl,om,ol):
    current=detail(mel,linear,tm,tl)
    with torch.no_grad():prior=detail(om,ol,tm,tl)
    return current,prior
