"""Training-only differentiable phone evidence from the frozen own listener.
Spectral-to-acoustic approximation, not waveform or human intelligibility.
"""
from oa_full_hybrid_model import torch,nn,full_logp
from oa_sequence import BANK
from oa_voice_math import LOG_RANGE
from oa_voice_v9_objective import objective,spanish_spectral_parameter

def acoustic_from_linear(linear,nframes):
    # 16 kHz 512-point voice STFT and 8 kHz 256-point listener FFT have
    # the same bin spacing. This is only a magnitude-domain approximation:
    # differing windows, phase and resampling are not modeled.
    bank=torch.as_tensor(BANK,dtype=linear.dtype,device=linear.device)
    power=torch.exp(2*(linear[:,:,:bank.shape[1]].clamp(0,1)-1)*LOG_RANGE)
    bands=(power@bank.T).clamp(min=1e-8).log()
    valid=torch.arange(bands.shape[1],device=bands.device)[None,:]<nframes[:,None]
    peak=bands.masked_fill(~valid[:,:,None],-1e4).amax((1,2),keepdim=True)
    return (((bands-peak).clamp(-12,0)/6)+1)*valid[:,:,None]

def pronunciation(listener,pred_linear,target_linear,phones,lengths,lang,nframes):
    pred_features=acoustic_from_linear(pred_linear,nframes)
    with torch.no_grad():
        target_features=acoustic_from_linear(target_linear,nframes)
        tx,tv,tn,*_=listener.encode(target_features,nframes,lang)
        tlp=full_logp(listener,tx)
    x,v,n,*_=listener.encode(pred_features,nframes,lang)
    lp=full_logp(listener,x)
    if not torch.equal(n,tn):raise ValueError("Changed spectral proxy frame lengths")
    # Match native training target posterior only on sufficiently certain
    # nonblank frames. The real reference CTC remains separate.
    trust=v&(tlp.exp().amax(-1)>=.60)&(tlp.argmax(-1)>=2)
    kl=nn.functional.kl_div(lp,tlp.exp(),reduction="none").sum(-1)
    anchor=(kl*trust).sum()/trust.sum().clamp(min=1)
    seq=[];ix=[]
    for i,k in enumerate(lengths.tolist()):
        q=phones[i,:k]
        if k+int((q[1:]==q[:-1]).sum())<=int(n[i]):
            seq.append(q);ix.append(i)
    if ix:
        sizes=torch.tensor([len(q) for q in seq],dtype=torch.long,device=n.device)
        ce=nn.functional.ctc_loss(lp[ix].transpose(0,1),torch.cat(seq),n[ix],sizes,blank=0,zero_infinity=False)
    else:ce=lp.sum()*0
    # Keep primary natural spectral objective dominant. Do not update listener.
    return .08*ce+.12*anchor,{"ctc":float(ce.detach()),"anchor":float(anchor.detach()),"usable":len(ix),"trustedFrames":int(trust.sum())}
