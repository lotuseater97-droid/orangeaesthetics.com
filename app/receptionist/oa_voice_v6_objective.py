"""Training-only timing group balancing and native CTC span contrast."""
from oa_voice_v5_alignment import torch,nn
def balanced_timing(errors,lang,groups):
    means=torch.stack([errors[(lang==k)&(groups==j)].mean() for k in (0,1) for j in range(4)])
    if not bool(torch.isfinite(means).all()):raise ValueError("Incomplete finite timing groups")
    # Protect every group with an equal-weight floor, focus additional mass
    # on high-error train groups without inspecting held timing outcomes.
    weights=.5/len(means)+.5*(means.detach()*4).softmax(0)
    return (weights*means).sum(),means.detach()
def native_span_contrast(pred,target,idx,confidence,phones,valid):
    # Use frozen weak native CTC spans, not the generated model's own
    # attention to locate each phone. Adjacent different phones provide
    # local contrast only where real native spectra actually differ.
    w=nn.functional.one_hot(idx,num_classes=phones.shape[1]).to(pred.dtype)*confidence[:,:,None]
    mass=w.sum(1)
    w=w/mass[:,None,:].clamp(min=1e-6)
    a=w.transpose(1,2)@pred;b=w.transpose(1,2)@target
    pos=(a-b).abs().mean(-1);real=(b[:,1:]-b[:,:-1]).abs().mean(-1)
    use=valid&(mass>.15)
    both=use[:,1:]&use[:,:-1]&(phones[:,1:]!=phones[:,:-1])&(real>.035)
    near1=(a[:,:-1]-b[:,1:]).abs().mean(-1);near2=(a[:,1:]-b[:,:-1]).abs().mean(-1)
    contrast=(nn.functional.relu(.02+pos[:,:-1]-near1)+nn.functional.relu(.02+pos[:,1:]-near2))*.5
    return (pos*use).sum()/use.sum().clamp(min=1), (contrast*both).sum()/both.sum().clamp(min=1)
