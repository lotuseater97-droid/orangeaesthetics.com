"""Warm-started hierarchical temporal context listener. Diagnostic only."""
import math
from oa_full_hybrid_model import FullListener,attach_full_ctc,full_logp,torch,nn
from oa_segment_model import WIDTH,PAD
from oa_sequence import MAX_PHONE_TOKENS
from oa_ctc_path_objective import viterbi
ARCH="oa-own-hybrid-hierarchical-context-v1"
CONTEXT_WIDTH=256
CONTEXT_LAYERS=4
class TemporalContext(nn.Module):
    def __init__(self):
        super().__init__()
        w=CONTEXT_WIDTH
        self.inproj=nn.Linear(WIDTH,w)
        self.local=nn.Conv1d(w,w,7,padding=3,groups=w)
        self.layers=nn.ModuleList([nn.TransformerEncoderLayer(w,4,4*w,dropout=.08,activation="gelu",batch_first=True,norm_first=True) for _ in range(CONTEXT_LAYERS)])
        self.norm=nn.LayerNorm(w)
        self.out=nn.Linear(w,WIDTH)
        nn.init.zeros_(self.out.weight);nn.init.zeros_(self.out.bias)
    def forward(self,x,valid):
        if x.shape[1]%2:
            z=nn.functional.pad(x,(0,0,0,1));mask=nn.functional.pad(valid,(0,1),value=False)
        else:z=x;mask=valid
        b,t,d=z.shape
        p=mask.reshape(b,t//2,2)
        z=(z.reshape(b,t//2,2,d)*p[:,:,:,None]).sum(2)/p.sum(2).clamp(min=1)[:,:,None]
        mv=p.any(2)
        h=self.inproj(z)*mv[:,:,None]
        h=(h+self.local(h.transpose(1,2)).transpose(1,2))*mv[:,:,None]
        pos=torch.arange(h.shape[1],device=h.device,dtype=h.dtype)[:,None]
        freq=torch.exp(torch.arange(0,CONTEXT_WIDTH,2,device=h.device,dtype=h.dtype)*(-math.log(10000.)/CONTEXT_WIDTH))
        pe=torch.stack(((pos*freq).sin(),(pos*freq).cos()),dim=-1).flatten(1)
        h=(h+pe[None])*mv[:,:,None]
        for layer in self.layers:h=layer(h,src_key_padding_mask=~mv)*mv[:,:,None]
        delta=self.out(self.norm(h)).repeat_interleave(2,dim=1)[:,:x.shape[1]]
        return (x+delta)*valid[:,:,None]
class ContextListener(FullListener):
    def __init__(self,tokens):
        super().__init__(tokens);self.context=TemporalContext()
    def encode(self,frames,lengths,lang):
        x,v,n,*_=super().encode(frames,lengths,lang)
        x=self.context(x,v)
        pooled=torch.cat((x.sum(1)/n[:,None].clamp(min=1),x.masked_fill(~v[:,:,None],-1e4).amax(1)),-1)
        d=self.length(torch.cat((pooled,n.float().log()[:,None]),-1)).squeeze(-1)
        return x,v,n,self.intent(pooled),d,self.initial(pooled).tanh()[None],self.segment(x)
def objective(model,batch,semantic,flags,step):
    f,l,lang,y,prev,target,pl=batch
    x,v,n,ic,d,h,seg=model.encode(f,l,lang)
    counts=model.count_logits(h,d,n)
    z,_,att,_=model.guided_logits(x,v,n,counts,h,prev)
    mask=target!=PAD
    ce=nn.functional.cross_entropy(z.transpose(1,2),target,ignore_index=PAD,reduction="none")
    ar=((ce*mask).sum(1)/mask.sum(1)).mean()+.12*ce.masked_fill(~mask,-1e4).amax(1).mean()
    positive=target==model.eos;negative=mask&~positive
    gap=z[:,:,model.eos]-z[:,:,:model.v].logsumexp(-1)
    eos=.5*(nn.functional.softplus(-gap[positive]).mean()+nn.functional.softplus(gap[negative]).mean())
    rows=[target[i,:k] for i,k in enumerate(pl.tolist())]
    lp=full_logp(model,x)
    ctc=nn.functional.ctc_loss(lp.transpose(0,1),torch.cat(rows),n,pl,blank=0,reduction="mean",zero_infinity=False)
    expectation=(counts.softmax(-1)*torch.arange(1,MAX_PHONE_TOKENS+1,device=x.device)).sum(-1).clamp(min=1.)
    length=nn.functional.cross_entropy(counts,pl-1)+nn.functional.smooth_l1_loss(expectation.log(),pl.float().log())+.5*nn.functional.smooth_l1_loss(d,pl.float().log())
    guided=nn.functional.cross_entropy(ic,y)
    sem=nn.functional.binary_cross_entropy_with_logits(model.semantic_logits(x,v,n)[flags],semantic[flags]) if bool(flags.any()) else ic.sum()*0
    loop=z.sum()*0
    if step%2==0:
        with torch.no_grad():
            guess=z[:,:,:model.v].argmax(-1)
            end=(pl+torch.randint(3,12,pl.shape)).clamp(max=MAX_PHONE_TOKENS)
            hist=torch.full((len(f),int(end.max())+1),model.bos,dtype=torch.long)
            for i,k in enumerate(pl.tolist()):
                hist[i,1:k+1]=torch.where(torch.rand(k)<.24,guess[i,:k],target[i,:k])
                extra=int(end[i])-k;span=min(k,4)
                if extra:hist[i,k+1:k+1+extra]=guess[i,k-span:k].repeat((extra+span-1)//span)[:extra]
        zz,_,_,_=model.guided_logits(x,v,n,counts,h,hist)
        gg=zz[:,:,model.eos]-zz[:,:,:model.v].logsumexp(-1)
        pos=torch.arange(hist.shape[1])[None,:]
        stop=(pos>=pl[:,None])&(pos<=end[:,None]);early=pos<pl[:,None]
        loop=.5*(nn.functional.softplus(-gg[stop]).mean()+nn.functional.softplus(gg[early]).mean())
    alignment=z.sum()*0
    if step%8==0:
        terms=[]
        for i,(frames,k) in enumerate(zip(n.tolist(),pl.tolist())):
            path,_=viterbi(lp[i,:frames].detach().cpu().numpy(),rows[i].tolist())
            tm=torch.from_numpy(path[None,:]==(2*torch.arange(k).numpy()[:,None]+1)).to(att.device)
            terms.append(-(att[i,:k,:frames]*tm).sum(-1).clamp(min=1e-7).log().mean())
        alignment=torch.stack(terms).mean()
    total=ar+1.25*ctc+.8*length+.65*eos+.65*loop+.2*alignment+.35*guided+.6*sem
    return total,(ar,ctc,length,eos,loop,alignment,guided,sem)
