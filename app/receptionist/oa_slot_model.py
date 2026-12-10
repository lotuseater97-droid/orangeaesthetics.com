"""Own complete IPA slot decoder: jointly learned count and monotonic positions.

Warm-start the verified compact listener, preserve its AR comparator. The new
decoder does not feed earlier generated tokens into later positions. It emits
the exact number of symbols predicted by its own learned length distribution.
No reference lengths, lexicon constraints, or forced EOS at inference.
"""
import math
from oa_segment_model import Listener,WIDTH,objective,PAD,torch,nn
from oa_sequence import MAX_PHONE_TOKENS
ARCH="oa-compact-monotonic-slot-v1"
class SlotListener(Listener):
    def __init__(self,tokens,mean=None,std=None):
        super().__init__(tokens,mean,std)
        self.count_head=nn.Linear(WIDTH+1,MAX_PHONE_TOKENS)
        self.slot_absolute=nn.Embedding(MAX_PHONE_TOKENS,WIDTH)
        self.slot_position=nn.Sequential(nn.Linear(4,WIDTH),nn.GELU(),nn.Linear(WIDTH,WIDTH))
        self.slot_query=nn.Linear(WIDTH,WIDTH)
        self.slot_key=nn.Linear(WIDTH,WIDTH)
        self.slot_merge=nn.Linear(WIDTH*2,WIDTH)
        self.slot_norm=nn.LayerNorm(WIDTH)
        self.slot_conv=nn.Conv1d(WIDTH,WIDTH,5,padding=2)
        self.slot_out=nn.Linear(WIDTH,self.v)
        self.register_buffer("slot_allowed",torch.arange(self.v)>=2)
    def count_logits(self,h,predlen,count):
        # Count classifier predicts lengths 1..180. A broad prior from the
        # previously learned continuous duration estimator regularizes it.
        k=torch.arange(1,MAX_PHONE_TOKENS+1,device=h.device,dtype=h.dtype)
        bias=-.7*(k.log()[None,:]-predlen[:,None]).square()
        return self.count_head(torch.cat((h[0],count.float().log()[:,None]),-1))+bias
    def slots(self,x,valid,count,h,pl,steps=None):
        if steps is None:steps=int(pl.max())
        ix=torch.arange(steps,device=x.device)
        slot_valid=ix[None,:]<pl[:,None]
        pos=(ix[None,:]+.5)/pl[:,None].clamp(min=1)
        p=torch.stack((pos,pos.square(),torch.sin(pos*math.pi),torch.cos(pos*math.pi)),-1)
        z=self.slot_absolute(ix)[None]+self.slot_position(p)+h[0,:,None,:]
        score=self.slot_query(z)@self.slot_key(x).transpose(1,2)/math.sqrt(WIDTH)
        timeline=(torch.arange(x.shape[1],device=x.device)[None,:]+.5)/count[:,None]
        # Broad, differentiable monotonic location bias, not teacher timing.
        # Predicted length is used for every position at inference.
        width=.055+1.8/pl[:,None].float()
        score=score-.5*((timeline[:,None,:]-pos[:,:,None])/width[:,:,None]).square()
        att=score.masked_fill(~valid[:,None,:],-1e4).softmax(-1)
        z=self.slot_merge(torch.cat((z,att@x),-1))*slot_valid[:,:,None]
        u=self.slot_norm(z)*slot_valid[:,:,None]
        z=(z+nn.functional.gelu(self.slot_conv(u.transpose(1,2)).transpose(1,2)))*slot_valid[:,:,None]
        logits=self.slot_out(z).masked_fill(~self.slot_allowed[None,None,:],-1e4)
        return logits,att,timeline,pos
    def slot_forward(self,f,l,lang,pl,steps):
        x,v,n,intent,d,h,seg=self.encode(f,l,lang)
        lengths=self.count_logits(h,d,n)
        logits,att,timeline,pos=self.slots(x,v,n,h,pl,steps)
        return logits,lengths,intent,att,timeline,pos
    def decode(self,frames,lengths,lang,max_tokens=MAX_PHONE_TOKENS):
        if max_tokens!=MAX_PHONE_TOKENS:raise ValueError("No inference length truncation")
        x,v,n,intent,d,h,seg=self.encode(frames,lengths,lang)
        count_logits=self.count_logits(h,d,n)
        pl=count_logits.argmax(-1)+1
        logits,_,_,_=self.slots(x,v,n,h,pl)
        ids=logits.argmax(-1)
        return [ids[i,:int(pl[i])].tolist() for i in range(len(frames))],intent,[True]*len(frames)

def slot_objective(model,batch):
    f,l,lang,y,prev,target,pl=batch
    # All true lengths are supervised labels, supplied ONLY during training.
    # The old decoder receives replay supervision, retaining its comparator.
    old,old_parts=objective(model,batch)
    logits,counts,intent,att,timeline,pos=model.slot_forward(f,l,lang,pl,int(pl.max()))
    targets=target[:,:logits.shape[1]].clone()
    mask=torch.arange(logits.shape[1])[None,:]<pl[:,None]
    targets=targets.masked_fill(~mask,PAD)
    ce=nn.functional.cross_entropy(logits.transpose(1,2),targets,ignore_index=PAD)
    length=nn.functional.cross_entropy(counts,pl-1)
    where=(att*timeline[:,None,:]).sum(-1)
    align=((where-pos).abs()*mask).sum()/mask.sum()
    loss=ce+.65*length+.55*old+.15*align
    return loss,(ce,length,old,align)
