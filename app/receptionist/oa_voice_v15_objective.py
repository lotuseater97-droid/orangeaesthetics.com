"""V15 waveform feedback: acoustic CTC + actual frozen AR phone sequence
likelihood. Teacher-forcing is training only; frozen evaluator remains separate.
"""
from oa_voice_v13_objective import waveform_features
from oa_voice_v12_phase_train import iterative
from oa_full_hybrid_model import torch,nn,full_logp
from oa_sequence import MAX_PHONE_TOKENS

def losses(listener,features,phones):
    lens=torch.tensor([features.shape[1]]);lang=torch.tensor([1]);tl=torch.tensor([len(phones)])
    target=torch.tensor(phones,dtype=torch.long)
    x,v,n,_,d,h,_=listener.encode(features,lens,lang)
    lp=full_logp(listener,x)
    ctc=nn.functional.ctc_loss(lp.transpose(0,1),target,n,tl,blank=0,zero_infinity=False)
    counts=listener.count_logits(h,d,n)
    prev=torch.tensor([[listener.bos,*phones]],dtype=torch.long)
    y=torch.tensor([[*phones,listener.eos]],dtype=torch.long)
    z,*_=listener.guided_logits(x,v,n,counts,h,prev)
    # Optimize the complete phone sequence and actual learned final symbol.
    ar=nn.functional.cross_entropy(z.transpose(1,2),y)
    return ctc,ar

def phone_feedback(mel,linear,phase,listener,phones,old_mel,old_linear):
    if not 0<len(phones)<MAX_PHONE_TOKENS:return None
    wav,_=iterative(mel,linear,phase,iterations=2);f=waveform_features(wav)
    if f is None:return None
    required=len(phones)+sum(a==b for a,b in zip(phones,phones[1:]))
    if required>(f.shape[1]+1)//2:return None
    with torch.no_grad():
        ow,_=iterative(old_mel,old_linear,phase,iterations=2);of=waveform_features(ow)
        if of is None or of.shape!=f.shape:raise ValueError("Changed retained phone-feedback shape")
        old,oldar=losses(listener,of,phones)
    now,ar=losses(listener,f,phones)
    if not all(bool(torch.isfinite(q)) for q in (old,oldar,now,ar)):raise ValueError("Nonfinite frozen joint phonetic feedback")
    term=now+.4*ar+.35*(now-old).clamp(min=0)+.6*(ar-oldar).clamp(min=0)
    return term,float(now.detach()),float(old),float(ar.detach()),float(oldar)
