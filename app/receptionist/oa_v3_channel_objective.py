"""Same-utterance channel invariance on training examples only.
No reference lengths at inference; keep every time frame and phone."""
from oa_ctc_path_objective import aligned_objective,torch,nn
from oa_full_hybrid_model import full_logp
from oa_segment_model import PAD
def perturb(f,l):
    z=f.clone();bands=f.shape[-1];axis=torch.linspace(-1,1,bands,device=f.device)
    for i,n in enumerate(l.tolist()):
        z[i,:n]+=torch.empty(1,device=f.device).uniform_(-.09,.09)*axis+torch.empty(1,device=f.device).uniform_(-.04,.04)
        start=int(torch.randint(0,bands-3,(1,)));width=int(torch.randint(2,5,(1,)))
        # Attenuate a narrow spectral band, never erase a full time slice.
        z[i,:n,start:min(start+width,bands)]*=.45
        z[i,:n]+=torch.randn_like(z[i,:n])*.018
    return z.clamp(-1,1)
def consistency(model,batch):
    f,l,lang,_,prev,target,pl=batch
    with torch.no_grad():
        x,v,n,_,d,h,_=model.encode(f,l,lang);clean=full_logp(model,x)
        a,_,_,_=model.guided_logits(x,v,n,model.count_logits(h,d,n),h,prev)
        truth=a.argmax(-1)==target
    noisy=perturb(f,l)
    x,v,n,_,d,h,_=model.encode(noisy,l,lang);channel=full_logp(model,x)
    b,_,_,_=model.guided_logits(x,v,n,model.count_logits(h,d,n),h,prev)
    valid=target!=PAD
    # Ground-truth complete sequence still supervises perturbed view.
    ce=nn.functional.cross_entropy(b.transpose(1,2),target,ignore_index=PAD)
    rows=[target[i,:k] for i,k in enumerate(pl.tolist())]
    ctc=nn.functional.ctc_loss(channel.transpose(0,1),torch.cat(rows),n,pl,blank=0,reduction="mean",zero_infinity=False)
    # Anchor AR only when unperturbed model predicts the correct target.
    mask=valid&truth;kl=(a.softmax(-1)*(a.log_softmax(-1)-b.log_softmax(-1))).sum(-1)
    ar=(kl*mask).sum()/mask.sum().clamp(min=1)
    p=clean.exp();conf=p.amax(-1)>=.7
    weight=(.25+.75*(1-p[:,:,0]))*v*conf
    ck=((p*(clean-channel)).sum(-1)*weight).sum()/weight.sum().clamp(min=1)
    return .25*ce+.25*ctc+.12*ar+.12*ck,(ce,ctc,ar,ck)
def objective(model,batch,semantic,flags,recover,align,paired):
    loss,parts=aligned_objective(model,batch,semantic,flags,recover,align)
    if paired:
        extra,metrics=consistency(model,batch);return loss+extra,(*parts,*metrics)
    return loss,(*parts,*[loss.detach()*0 for _ in range(4)])
