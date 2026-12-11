"""Train-only retention and exposure correction, no inference change."""
from oa_v5_acoustic_objective import objective
from oa_full_hybrid_model import torch,nn,full_logp
from oa_segment_model import PAD

def retention(model,teacher,batch):
    f,l,lang,_,prev,target,pl=batch
    x,v,n,_,d,h,_=model.encode(f,l,lang)
    counts=model.count_logits(h,d,n)
    z,_,_,_=model.guided_logits(x,v,n,counts,h,prev)
    with torch.no_grad():
        tx,tv,tn,_,td,th,_=teacher.encode(f,l,lang)
        tz,_,_,_=teacher.guided_logits(tx,tv,tn,teacher.count_logits(th,td,tn),th,prev)
        p=tz.softmax(-1)
        confidence,pred=p.max(-1)
        # Never copy incorrect old teacher symbols or semantic proposals.
        trust=(target!=PAD)&(pred==target)&(confidence>=.60)
        tlp=full_logp(teacher,tx)
    kl=nn.functional.kl_div(z.log_softmax(-1),p,reduction="none").sum(-1)
    trusted=(kl*trust).sum()/trust.sum().clamp(min=1)
    # Teacher alignment only where target-independent frame confidence is
    # sufficient. True supervised CTC remains in the main objective.
    ctc_trust=v&(tlp.exp().amax(-1)>=.75)&(tlp.argmax(-1)>=2)
    ckl=nn.functional.kl_div(full_logp(model,x),tlp.exp(),reduction="none").sum(-1)
    aligned=(ckl*ctc_trust).sum()/ctc_trust.sum().clamp(min=1)
    return trusted+.25*aligned,(trusted,aligned)

def exposure(model,batch):
    f,l,lang,_,prev,target,pl=batch
    x,v,n,_,d,h,_=model.encode(f,l,lang)
    counts=model.count_logits(h,d,n)
    with torch.no_grad():
        z,_,_,_=model.guided_logits(x,v,n,counts,h,prev)
        predicted=z[:,:-1,:model.v].argmax(-1)
        valid=(target[:,1:]!=PAD)&(predicted>=2)
        replace=(torch.rand(predicted.shape,device=predicted.device)<.35)&valid
        noisy=prev.clone()
        noisy[:,1:]=torch.where(replace,predicted,prev[:,1:])
    z,_,_,_=model.guided_logits(x,v,n,counts,h,noisy)
    ce=nn.functional.cross_entropy(z.transpose(1,2),target,ignore_index=PAD,reduction="none")
    mask=target!=PAD
    per=(ce*mask).sum(1)/mask.sum(1)
    return per.mean()
