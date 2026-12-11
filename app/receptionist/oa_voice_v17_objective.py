"""Train-only spectral time dynamics at three time scales.
Preserves cadence/timing parameters; no new inference mechanism or held tuning.
"""
import torch
from torch import nn
def delta(x,k):
    return x[:,k:]-x[:,:-k]
def measure(mel,linear,target_mel,target_linear):
    terms=[]
    for k in (1,3,7):
        if mel.shape[1]<=k:continue
        terms.append(nn.functional.smooth_l1_loss(delta(mel,k),delta(target_mel,k),beta=.10))
        terms.append(.5*nn.functional.smooth_l1_loss(delta(linear,k),delta(target_linear,k),beta=.10))
    if not terms:raise ValueError("Insufficient time frames")
    # Spectral energy modulation encourages local articulation and prosody
    # without changing the frame count or imposing new pitch targets.
    envelope=nn.functional.l1_loss(mel.mean(-1),target_mel.mean(-1))
    return torch.stack(terms).mean()+.25*envelope
def dynamics(mel,linear,target_mel,target_linear,oldmel,oldlinear):
    if mel.shape!=target_mel.shape or linear.shape!=target_linear.shape or oldmel.shape!=mel.shape or oldlinear.shape!=linear.shape:raise ValueError("Changed train spectral alignment")
    with torch.no_grad():parent=measure(oldmel,oldlinear,target_mel,target_linear)
    return measure(mel,linear,target_mel,target_linear),parent
