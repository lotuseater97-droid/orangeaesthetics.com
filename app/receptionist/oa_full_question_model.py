"""Full-utterance research listener, separate from immutable guided baseline.
Warm start our own learned encoder, count, AR, slot and EOS weights.
Multi-label acoustic semantics are diagnostic only, NEVER action authority.
"""
from oa_length_ar_model import LengthARListener,torch,nn
from oa_segment_model import WIDTH,PAD,pack,segment_targets
from oa_sequence import MAX_PHONE_TOKENS
ARCH="oa-own-full-question-ar-v1"
SEM=("price","service_info","service_request","callback","hours","membership","location","human","clinical","emergency","unknown")
class FullListener(LengthARListener):
    def __init__(self,tokens):
        super().__init__(tokens)
        self.semantic=nn.Linear(WIDTH*2,len(SEM))
    def semantic_logits(self,x,valid,count):
        avg=x.sum(1)/count[:,None].clamp(min=1)
        maximum=x.masked_fill(~valid[:,:,None],-1e4).amax(1)
        return self.semantic(torch.cat((avg,maximum),-1))

def full_objective(model,batch,semantic,full_mask,recover):
    f,l,lang,y,prev,target,pl=batch
    x,v,n,ic,d,h,seg=model.encode(f,l,lang)
    counts=model.count_logits(h,d,n)
    logits,_,att,timeline=model.guided_logits(x,v,n,counts,h,prev)
    mask=target!=PAD
    ce=nn.functional.cross_entropy(logits.transpose(1,2),target,ignore_index=PAD,reduction="none")
    row=(ce*mask).sum(1)/mask.sum(1)
    exact=(row+.18*ce.masked_fill(~mask,-1e4).amax(1)).mean()
    support=torch.arange(1,MAX_PHONE_TOKENS+1,dtype=f.dtype,device=f.device)
    predicted=(counts.softmax(-1)*support).sum(-1)
    # Learn complete utterance length, not just short-command length.
    # The decode uses the same predicted distribution and actual EOS as before.
    length=nn.functional.cross_entropy(counts,pl-1)+.8*nn.functional.smooth_l1_loss(predicted.log(),pl.float().log())+.6*nn.functional.smooth_l1_loss(d,pl.float().log())
    length+=.3*((predicted-pl).abs()/pl).mean()
    where=(att*timeline[:,None,:]).sum(-1)
    want=((torch.arange(target.shape[1],device=f.device)[None,:]+.5)/(pl[:,None].float()+1)).clamp(0,1)
    align=((where-want).abs()*mask).sum()/mask.sum()
    slots,sa,st,sp=model.slots(x,v,n,h,pl,int(pl.max()))
    sm=torch.arange(slots.shape[1],device=f.device)[None,:]<pl[:,None]
    starget=target[:,:slots.shape[1]].masked_fill(~sm,PAD)
    slotloss=nn.functional.cross_entropy(slots.transpose(1,2),starget,ignore_index=PAD)
    slot_align=(((sa*st[:,None,:]).sum(-1)-sp).abs()*sm).sum()/sm.sum()
    gap=logits[:,:,model.eos]-logits[:,:,:model.v].logsumexp(-1)
    positive=target==model.eos
    negative=mask&~positive
    eos=.5*(nn.functional.softplus(-gap[positive]).mean()+nn.functional.softplus(gap[negative]).mean())
    # Weak acoustic span supervision is auxiliary, never claimed as true
    # timestamp labels. Every IPA target including stress/space remains in AR.
    pools=[];labs=[]
    for i,(nf,nt,nenc) in enumerate(zip(l.tolist(),pl.tolist(),n.tolist())):
        spans=segment_targets(f[i,:nf].detach().numpy(),target[i,:nt].tolist(),model.core,nenc)
        if spans:
            for start,end,t in spans:pools.append(seg[i,start:end].mean(0));labs.append(t)
    sl=nn.functional.cross_entropy(torch.stack(pools),torch.tensor(labs,device=f.device)) if pools else seg.sum()*0
    # Guided class is UNKNOWN on full utterances by design; independent
    # multi-label semantics do not reinterpret those utterances as commands.
    guided=nn.functional.cross_entropy(ic,y)
    sem=nn.functional.binary_cross_entropy_with_logits(model.semantic_logits(x,v,n)[full_mask],semantic[full_mask]) if bool(full_mask.any()) else ic.sum()*0
    loop=logits.sum()*0
    if recover:
        # Training-only exposure to model-generated repetitions beyond the
        # true sequence. EOS and early-EOS supervision never force decoding.
        with torch.no_grad():
            guess=logits[:,:,:model.v].argmax(-1)
            end=(pl+torch.randint(6,18,pl.shape)).clamp(max=MAX_PHONE_TOKENS)
            history=torch.full((len(f),int(end.max())+1),model.bos,dtype=torch.long)
            for i,k in enumerate(pl.tolist()):
                history[i,1:k+1]=torch.where(torch.rand(k)<.18,guess[i,:k],target[i,:k])
                extra=int(end[i])-k
                span=min(k,5)
                if extra:history[i,k+1:k+1+extra]=guess[i,k-span:k].repeat((extra+span-1)//span)[:extra]
        z,_,_,_=model.guided_logits(x,v,n,counts,h,history)
        g=z[:,:,model.eos]-z[:,:,:model.v].logsumexp(-1)
        pos=torch.arange(history.shape[1])[None,:]
        stop=(pos>=pl[:,None])&(pos<=end[:,None]);early=pos<pl[:,None]
        loop=.5*(nn.functional.softplus(-g[stop]).mean()+nn.functional.softplus(g[early]).mean())
    loss=exact+.85*length+.3*slotloss+.25*align+.1*slot_align+.4*eos+.25*sl+.5*guided+.65*sem+.5*loop
    return loss,(exact,length,slotloss,align,eos,sl,guided,sem,loop)
