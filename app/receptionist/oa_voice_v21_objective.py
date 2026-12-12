"""Speech waveform training through actual model-generated phonetic history.
Frozen own listener. Only native training utterances and their labels. No
forced EOS, reference-assisted synthesis, or held-data fitting.
"""
from oa_voice_v13_objective import waveform_features
from oa_voice_v12_phase_train import iterative
from oa_full_hybrid_model import torch,nn,full_logp
from oa_sequence import MAX_PHONE_TOKENS
from oa_v7_rollout_objective import advance,oracle
from oa_public_word_objective import forced_path

def occurrence_loss(lp,phones):
    # Train transcript only: weight each phoneme occurrence equally, including repeats.
    states=forced_path(lp,phones)
    terms=[]
    for j,t in enumerate(phones):
        ix=torch.as_tensor((states==2*j+1).nonzero()[0],dtype=torch.long,device=lp.device)
        terms.append(-lp[ix,t].mean())
    return torch.stack(terms).mean()

def anchor_kl(current, parent, mask):
    """Retain the frozen parent's correctly grounded train-only distributions."""
    if not bool(mask.any()):return current.sum()*0
    return nn.functional.kl_div(current[mask],parent.detach()[mask].exp(),reduction="batchmean")

def losses(listener,features,phones,history=None):
    lens=torch.tensor([features.shape[1]]);lang=torch.tensor([1]);tl=torch.tensor([len(phones)])
    target=torch.tensor(phones,dtype=torch.long)
    x,v,n,_,d,h,_=listener.encode(features,lens,lang)
    lp=full_logp(listener,x);ctc=nn.functional.ctc_loss(lp.transpose(0,1),target,n,tl,blank=0,zero_infinity=False)
    counts=listener.count_logits(h,d,n)
    prev=torch.tensor([[listener.bos,*phones]],dtype=torch.long)
    y=torch.tensor([[*phones,listener.eos]],dtype=torch.long)
    z,*_=listener.guided_logits(x,v,n,counts,h,prev)
    true_ar=nn.functional.cross_entropy(z.transpose(1,2),y)
    early=0
    if history is None:
        with torch.no_grad():
            hidden=h.detach();token=torch.tensor([[listener.bos]]);dp=list(range(len(phones)+1));emitted=0;inputs=[];targets=[]
            for step in range(MAX_PHONE_TOKENS+1):
                a,hidden,_,_=listener.guided_logits(x.detach(),v,n,counts.detach(),hidden,token,step)
                pred=int(a[0,0].argmax())
                want=oracle(dp,emitted,phones,listener.eos)
                inputs.append(int(token[0,0]));targets.append(want)
                if pred==listener.eos:
                    early=int(want!=listener.eos);break
                if step==MAX_PHONE_TOKENS:break
                dp=advance(dp,pred,phones);emitted+=1;token=torch.tensor([[pred]])
            history=(torch.tensor([inputs]),torch.tensor([targets]))
    inp,desired=history
    zz,*_=listener.guided_logits(x,v,n,counts,h,inp)
    ce=nn.functional.cross_entropy(zz.transpose(1,2),desired)
    gap=zz[:,:,listener.eos]-zz[:,:,:listener.v].logsumexp(-1)
    stop=desired==listener.eos;go=~stop;zero=zz.sum()*0
    boundary=(nn.functional.softplus(-gap[stop]).mean() if bool(stop.any()) else zero)+(nn.functional.softplus(gap[go]).mean() if bool(go.any()) else zero)
    return ctc,true_ar,ce+.25*boundary,history,early,occurrence_loss(lp[0,:int(n[0])],phones),lp[0,:int(n[0])],z

def phone_feedback(mel,linear,phase,listener,phones,old_mel,old_linear):
    if not 0<len(phones)<MAX_PHONE_TOKENS:return None
    wav,_=iterative(mel,linear,phase,iterations=2);f=waveform_features(wav)
    if f is None:return None
    required=len(phones)+sum(a==b for a,b in zip(phones,phones[1:]))
    if required>(f.shape[1]+1)//2:return None
    now,ar,roll,hist,early,occ,lp,z=losses(listener,f,phones)
    with torch.no_grad():
        ow,_=iterative(old_mel,old_linear,phase,iterations=2);of=waveform_features(ow)
        if of is None or of.shape!=f.shape:raise ValueError("Changed retained phone-feedback shape")
        old,oldar,oldroll,_,_,oldocc,oldlp,oldz=losses(listener,of,phones,hist)
    if not all(bool(torch.isfinite(q)) for q in (now,ar,roll,old,oldar,oldroll,occ,oldocc)):raise ValueError("Nonfinite actual-history waveform feedback")
    # Compare identical generated histories against prior audio to avoid
    # rewarding premature stopping or a CTC-only acoustic shortcut.
    term=.75*now+1.0*ar+.75*roll+.9*(now-old).clamp(min=0)+1.25*(ar-oldar).clamp(min=0)+1.0*(roll-oldroll).clamp(min=0)+.25*occ+.60*(occ-oldocc).clamp(min=0)
    if lp.shape!=oldlp.shape or z.shape!=oldz.shape:raise ValueError("Changed parent phone distribution shape")
    ctc_mask=(oldlp.argmax(-1)>0)&(oldlp.exp().amax(-1)>=.5)
    ar_mask=oldz.argmax(-1)==torch.tensor([[*phones,listener.eos]],device=oldz.device)
    anchor=anchor_kl(lp,oldlp,ctc_mask)+2*anchor_kl(z.log_softmax(-1),oldz.log_softmax(-1),ar_mask)
    if not bool(torch.isfinite(anchor)):raise ValueError("Nonfinite parent phone anchor")
    term=term+.5*anchor
    return term,float(now.detach()),float(old),float(ar.detach()),float(oldar),hist[0].numel(),early,float(occ.detach()),float(oldocc)
