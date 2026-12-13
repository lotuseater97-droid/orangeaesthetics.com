"""Transactional train-only nonlinear update guard for the existing voice model.
Every accepted parameter change is measured on the actual training objectives.
A rejected proposal restores the complete AdamW state, not just weights.
"""
import copy,math,torch
def guarded_step(params,opt,proposal,measure):
    old=[p.detach().clone() for p in params]
    saved=copy.deepcopy(opt.state_dict())
    def measured():
        rng=torch.get_rng_state()
        try:
            with torch.no_grad():v=tuple(float(z) for z in measure())
            if not v or not all(math.isfinite(z) for z in v):raise ValueError("Invalid training guard metric")
            return v
        finally:torch.set_rng_state(rng)
    before=measured()
    details=proposal()
    delta=[p.detach()-q for p,q in zip(params,old)]
    if any(not bool(torch.isfinite(d).all()) for d in delta):raise ValueError("Nonfinite voice proposal")
    trials=0
    for scale in (1.,.5,.25,.125):
        trials+=1
        with torch.no_grad():
            for p,q,d in zip(params,old,delta):p.copy_(q+scale*d)
        after=measured()
        if len(after)!=len(before):raise ValueError("Changed guard objective dimensions")
        nonzero=any(not torch.equal(p,q) for p,q in zip(params,old))
        if nonzero and all(a<=b+1e-7 for a,b in zip(after,before)) and any(a<b-1e-8 for a,b in zip(after,before)):
            # Adam moments retain the accepted proposal history; scale is the
            # actual displacement multiplier, not a new optimizer iteration.
            return details,{"accepted":1,"rejected":0,"scale":scale,"trials":trials,"before":before,"after":after}
    with torch.no_grad():
        for p,q in zip(params,old):p.copy_(q)
    opt.load_state_dict(saved);opt.zero_grad(set_to_none=True)
    if any(not torch.equal(p,q) for p,q in zip(params,old)):raise ValueError("Voice rollback failed")
    return details,{"accepted":0,"rejected":1,"scale":0.,"trials":trials,"before":before,"after":before}
