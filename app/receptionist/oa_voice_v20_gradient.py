"""Separate phonetic and native spectral gradients, train-only.
Symmetric conflict projection preserves both objective directions in the raw
gradient when possible; AdamW dynamics and held scores still require evaluation."""
import torch
def combine(s,p):
    # None is an unused parameter, not a missing training objective.
    a=[x if x is not None else torch.zeros_like(y) if y is not None else None for x,y in zip(s,p)]
    b=[y if y is not None else torch.zeros_like(x) if x is not None else None for x,y in zip(s,p)]
    dot=sum((x*y).sum() for x,y in zip(a,b) if x is not None)
    aa=sum(x.square().sum() for x in a if x is not None);bb=sum(y.square().sum() for y in b if y is not None)
    if not all(bool(torch.isfinite(z)) for z in (dot,aa,bb)):raise ValueError("Nonfinite objective gradients")
    conflict=float(dot)<0 and float(aa)>0 and float(bb)>0
    if conflict:
        return [None if x is None else (x-dot/bb*y)+(y-dot/aa*x) for x,y in zip(a,b)],True
    return [None if x is None else x+y for x,y in zip(a,b)],False
def backward(spectral,phonetic,params):
    sg=torch.autograd.grad(spectral,params,retain_graph=True,allow_unused=True)
    pg=torch.autograd.grad(phonetic,params,allow_unused=True)
    result,conflict=combine(sg,pg)
    for p,g in zip(params,result):p.grad=g
    return conflict
