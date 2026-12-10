"""Experimental own count-guided autoregressive listener, synthetic only.
Warm-start the complete learned-length model including its AR replay decoder.
Predicted count guides attention and supplies a bounded EOS prior, never a
forced stop, a target length, a lexicon constraint or execution authority.
"""
import math
from oa_slot_model import SlotListener,slot_objective,torch,nn
from oa_segment_model import WIDTH,PAD
from oa_sequence import MAX_PHONE_TOKENS

ARCH="oa-count-guided-ar-eos-v1"

class LengthARListener(SlotListener):
    def guided_logits(self,x,valid,count,counts,h,prev,start=0):
        z,h=self.gru(self.emb(prev),h)
        # A distribution over phone counts 1..MAX, not an oracle length.
        logp=counts.log_softmax(-1)
        lengths=torch.arange(1,MAX_PHONE_TOKENS+1,device=x.device,dtype=x.dtype)
        expected=(logp.exp()*lengths).sum(-1).clamp(min=1.)
        step=torch.arange(start,start+prev.shape[1],device=x.device)
        center=((step.to(x.dtype)[None,:]+.5)/expected[:,None]).clamp(0.,1.)
        pos=(torch.arange(x.shape[1],device=x.device)[None,:]+.5)/count[:,None]
        width=.14+1.5/expected[:,None]
        score=self.q(z)@self.k(x).transpose(1,2)/math.sqrt(WIDTH)
        score=score-.5*((pos[:,None,:]-center[:,:,None])/width[:,:,None]).square()
        att=score.masked_fill(~valid[:,None,:],-1e4).softmax(-1)
        logits=self.out(torch.cat((z,att@x),-1)).masked_fill(~self.allowed[None,None,:],-1e4)
        # P(count==step | count>=step) is a soft stopping prior. Clamping
        # prevents overriding actual EOS evidence, even at the safety cap.
        survival=torch.logcumsumexp(logp.flip(-1),-1).flip(-1)
        idx=(step-1).clamp(0,MAX_PHONE_TOKENS-1)
        hazard=(logp[:,idx]-survival[:,idx]).exp().clamp(.01,.99)
        hazard=torch.where(step[None,:]==0,torch.full_like(hazard,.01),hazard)
        prior=(hazard.log()-torch.log1p(-hazard)).clamp(-2.5,2.5)
        eosmask=(torch.arange(self.v+2,device=x.device)==self.eos).to(x.dtype)
        logits=logits+.6*prior[:,:,None]*eosmask
        return logits,h,att,pos

    def forward(self,frames,lengths,lang,prev):
        x,valid,count,intent,n,h,seg=self.encode(frames,lengths,lang)
        counts=self.count_logits(h,n,count)
        logits,_,att,pos=self.guided_logits(x,valid,count,counts,h,prev)
        return logits,intent,n,seg,att,pos,count

    def decode(self,frames,lengths,lang,max_tokens=MAX_PHONE_TOKENS):
        if max_tokens!=MAX_PHONE_TOKENS:raise ValueError("No inference length truncation")
        x,valid,count,intent,n,h,_=self.encode(frames,lengths,lang)
        counts=self.count_logits(h,n,count)
        prev=torch.full((len(frames),1),self.bos,dtype=torch.long,device=frames.device)
        done=torch.zeros(len(frames),dtype=torch.bool,device=frames.device)
        seq=[[] for _ in range(len(frames))]
        for step in range(MAX_PHONE_TOKENS+1):
            logits,h,_,_=self.guided_logits(x,valid,count,counts,h,prev,step)
            nxt=logits[:,0].argmax(-1)
            for i,t in enumerate(nxt.tolist()):
                if not bool(done[i]) and t!=self.eos and step<MAX_PHONE_TOKENS:
                    seq[i].append(t)
            done=done|(nxt==self.eos)
            if bool(done.all()):break
            prev=torch.where(done,torch.full_like(nxt,self.eos),nxt)[:,None]
        # A cap without the model's own EOS is always unfinished/rejected.
        return seq,intent,done.tolist()

def length_ar_objective(model,batch,corrupt=.12):
    f,l,lang,y,prev,target,pl=batch
    base,parts=slot_objective(model,batch)
    # Exposure-error training: only detached predictions of the preceding
    # position may replace a fraction of teacher inputs, not future tokens.
    if corrupt:
        with torch.no_grad():
            guess=model(f,l,lang,prev)[0][:,:-1].argmax(-1)
            eligible=(target[:,1:]!=PAD)&(guess>=2)&(guess<model.v)
            replace=(torch.rand(guess.shape,device=guess.device)<corrupt)&eligible
            prev=prev.clone()
            prev[:,1:]=torch.where(replace,guess,prev[:,1:])
    logits=model(f,l,lang,prev)[0]
    gap=logits[:,:,model.eos]-logits[:,:,:model.v].logsumexp(-1)
    positive=target==model.eos
    negative=(target!=PAD)&~positive
    # Balance the single terminal token with the many nonterminal ones.
    eos=.5*(nn.functional.softplus(-gap[positive]).mean()+nn.functional.softplus(gap[negative]).mean())
    replay=nn.functional.cross_entropy(logits.transpose(1,2),target,ignore_index=PAD)
    return base+.35*eos+.25*replay,(*parts,eos,replay)
