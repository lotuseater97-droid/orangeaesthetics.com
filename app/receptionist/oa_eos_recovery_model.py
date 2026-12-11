"""Own AR EOS continuation; supervised recovery from repeated histories.
Only training rows supply targets. Free-running decode remains unchanged:
actual model EOS required, no forced token or reference length at inference.
"""
from oa_length_ar_model import LengthARListener,length_ar_objective,torch,nn
from oa_segment_model import PAD
from oa_sequence import MAX_PHONE_TOKENS
ARCH="oa-count-guided-ar-eos-recovery-v2"

def recovery_prefixes(model,batch):
    f,l,lang,y,prev,target,pl=batch
    # Make model-derived loop histories using its own phonetic predictions
    # on training-only utterances. Never draw fixed or held-out evaluations.
    with torch.no_grad():
        predicted=model(f,l,lang,prev)[0][:,:,:model.v].argmax(-1)
        spans=[]
        end=pl+torch.randint(12,33,pl.shape)
        end=end.clamp(max=MAX_PHONE_TOKENS)
        width=int(end.max())+1
        history=torch.full((len(f),width),model.bos,dtype=torch.long)
        for i,n in enumerate(pl.tolist()):
            # Correct and corrupted preceding phones both receive endpoint
            # supervision; periodic self-generated continuations reproduce
            # recurrent loops without using any evaluation text.
            phones=target[i,:n]
            history[i,1:n+1]=torch.where(torch.rand(n)<.25,predicted[i,:n],phones)
            span=min(n,int(torch.randint(3,13,(1,))))
            offset=int(torch.randint(0,n-span+1,(1,)))
            loop=predicted[i,offset:offset+span]
            extra=int(end[i])-n
            if extra:history[i,n+1:n+1+extra]=loop.repeat((extra+span-1)//span)[:extra]
        return history,end

def recovery_objective(model,batch):
    f,l,lang,y,prev,target,pl=batch
    base,parts=length_ar_objective(model,batch,corrupt=.12)
    history,end=recovery_prefixes(model,batch)
    logits=model(f,l,lang,history)[0]
    pos=torch.arange(history.shape[1])[None,:]
    real=pos<=end[:,None]
    # EOS at the true endpoint and after an erroneous continued history.
    # Nonterminal steps remain negative labels; they are not truncated.
    stop=real&(pos>=pl[:,None])
    before=real&(pos<pl[:,None])
    gap=logits[:,:,model.eos]-logits[:,:,:model.v].logsumexp(-1)
    # Separate boundary and loop-tail means avoid drowning the ordinary EOS.
    edge=pos==pl[:,None]
    tail=stop&~edge
    boundary=nn.functional.softplus(-gap[edge]).mean()
    overrun=nn.functional.softplus(-gap[tail]).mean() if bool(tail.any()) else boundary
    early=nn.functional.softplus(gap[before]).mean()
    loss=base+.45*boundary+.65*overrun+.45*early
    return loss,(*parts,boundary,overrun,early)
