"""Project the actual AdamW parameter displacement, not just the raw gradients.
Two train-only objectives constrain a common first-order descent direction.
This does not establish nonlinear loss descent or held intelligibility.
"""
import torch

def project(delta,first,second):
    if not all(bool(torch.isfinite(x).all()) for x in (delta,first,second)):raise ValueError("Nonfinite projected update")
    normals=[g/g.norm() for g in (first,second) if float(g.norm())>1e-14]
    if not normals:return delta,False
    tol=1e-10*max(1.,float(delta.norm()))
    feasible=lambda x:all(float(x@g)<=tol for g in normals)
    if feasible(delta):return delta,False
    candidates=[torch.zeros_like(delta)]
    for g in normals:
        q=delta-(delta@g)*g
        if feasible(q):candidates.append(q)
    if len(normals)==2:
        a,b=normals;c=float(a@b);den=1.-c*c
        if den>1e-10:
            x=float(delta@a);y=float(delta@b)
            q=delta-((x-c*y)/den)*a-((y-c*x)/den)*b
            if feasible(q):candidates.append(q)
    return min(candidates,key=lambda q:float((q-delta).square().sum())),True

def step(spectral,phonetic,params,opt):
    sg=torch.autograd.grad(spectral,params,retain_graph=True,allow_unused=True)
    pg=torch.autograd.grad(phonetic,params,allow_unused=True)
    if not any(x is not None for x in sg) or not any(x is not None for x in pg):raise ValueError("Missing objective gradient")
    a=[x.detach() if x is not None else torch.zeros_like(p) for p,x in zip(params,sg)]
    b=[x.detach() if x is not None else torch.zeros_like(p) for p,x in zip(params,pg)]
    old=[p.detach().clone() for p in params]
    for p,x,y in zip(params,sg,pg):
        p.grad=None if x is None and y is None else (torch.zeros_like(p) if x is None else x)+(torch.zeros_like(p) if y is None else y)
    torch.nn.utils.clip_grad_norm_(params,5.,error_if_nonfinite=True);opt.step()
    with torch.no_grad():
        flatten=lambda v:torch.cat([x.flatten().double() for x in v])
        g=flatten(a);h=flatten(b);raw=flatten([p-x for p,x in zip(params,old)])
        q,changed=project(raw,g,h);offset=0
        for p,x in zip(params,old):
            end=offset+p.numel();p.copy_((x.double()+q[offset:end].reshape(p.shape)).to(p.dtype));offset=end
        actual=flatten([p-x for p,x in zip(params,old)])
        rounding=float((actual-q).norm())+1e-10
        violations=[float(actual@v)/max(1e-14,float(v.norm())) for v in (g,h)]
        if any(v>rounding+1e-10 for v in violations):raise ValueError("Projected update violated train-only first-order constraint")
        return {"projected":int(changed),"nonzero":int(bool(actual.abs().any())),"rawSpectralDot":float(raw@g),"rawPhoneDot":float(raw@h),"actualSpectralDot":float(actual@g),"actualPhoneDot":float(actual@h),"roundingNorm":rounding}
