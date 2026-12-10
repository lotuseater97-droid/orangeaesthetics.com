"""Own compact bilingual listener: explicit sequence-token and weak segment supervision.

Original IPA-character inventory retained. Stress/space/length marks are sequence
targets, not independent acoustic frame labels. No pretrained weights, no
lexicon-constrained decoding, no execution authority.
"""
import math
import torch
from torch import nn
from oa_sequence import np,BANDS,LANGS,LABELS,MAX_FRAMES,MAX_PHONE_TOKENS
ARCH="oa-compact-segment-autoregressive-v1"
WIDTH=128
MARKS={" ","ˈ","ˌ","ː","ˑ",".","‿","|"}
PAD=-100

def core_indices(tokens):
    import unicodedata
    return [i for i,t in enumerate(tokens) if i>=2 and t not in MARKS and not t.isspace() and not all(unicodedata.category(ch).startswith("M") for ch in t)]

def validate_example(f,r,tokens):
    p=r["phones"]
    if f.ndim!=2 or f.shape[1]!=BANDS or not 1<=len(f)<=MAX_FRAMES or not np.isfinite(f).all() or float(f.min())< -1.01 or float(f.max())>1.01:
        raise ValueError("Invalid exact acoustic feature values")
    if not 1<=len(p)<=MAX_PHONE_TOKENS or any(type(x) is not int or not 2<=x<len(tokens) for x in p) or len(p)+sum(a==b for a,b in zip(p,p[1:]))>(len(f)+1)//2:
        raise ValueError("Invalid complete IPA target or time length")
    if r["lang"] not in LANGS or (r["lang"],r["label"]) not in LABELS:raise ValueError("Invalid intent")

def pack(examples,tokens):
    for f,r in examples:validate_example(f,r,tokens)
    b=len(examples);length=torch.tensor([len(f) for f,r in examples]);pl=torch.tensor([len(r["phones"]) for f,r in examples])
    frames=torch.zeros(b,int(length.max()),BANDS)
    # BOS and EOS are new reserved indices; original blank (0) and unseen (1)
    # are NEVER legal targets or predictions. Repeated IPA symbols stay distinct.
    bos=len(tokens);eos=bos+1
    prev=torch.full((b,int(pl.max())+1),bos,dtype=torch.long)
    target=torch.full(prev.shape,PAD,dtype=torch.long)
    lang=[];intent=[]
    for i,(f,r) in enumerate(examples):
        n=len(r["phones"]);frames[i,:len(f)]=torch.from_numpy(f.copy())
        p=torch.tensor(r["phones"],dtype=torch.long)
        prev[i,1:n+1]=p;target[i,:n]=p;target[i,n]=eos
        lang.append(LANGS.index(r["lang"]));intent.append(LABELS.index((r["lang"],r["label"])))
    return frames,length,torch.tensor(lang),torch.tensor(intent),prev,target,pl

class Residual(nn.Module):
    def __init__(self,d):
        super().__init__()
        self.norm=nn.LayerNorm(WIDTH)
        self.conv=nn.Conv1d(WIDTH,WIDTH,5,padding=2*d,dilation=d)
        self.mix=nn.Linear(WIDTH,WIDTH)
    def forward(self,x,valid):
        z=self.norm(x)*valid[:,:,None]
        return (x+self.mix(nn.functional.gelu(self.conv(z.transpose(1,2)).transpose(1,2))))*valid[:,:,None]

class Listener(nn.Module):
    def __init__(self,tokens,mean=None,std=None):
        super().__init__();self.v=len(tokens);self.bos=self.v;self.eos=self.v+1
        self.core=core_indices(tokens)
        if not self.core or tokens[:2]!=["<blank>","<unseen>"] or len(set(tokens))!=self.v:raise ValueError("Invalid inventory")
        self.register_buffer("mean",torch.zeros(BANDS) if mean is None else torch.as_tensor(mean,dtype=torch.float32))
        self.register_buffer("std",torch.ones(BANDS) if std is None else torch.as_tensor(std,dtype=torch.float32))
        self.front=nn.Conv1d(BANDS,WIDTH,5,stride=2,padding=2)
        self.lang=nn.Embedding(len(LANGS),WIDTH)
        self.blocks=nn.ModuleList([Residual(d) for d in (1,2,4,8)])
        self.norm=nn.LayerNorm(WIDTH)
        self.segment=nn.Linear(WIDTH,self.v)
        self.intent=nn.Linear(WIDTH*2,len(LABELS))
        self.length=nn.Linear(WIDTH*2+1,1)
        self.initial=nn.Linear(WIDTH*2,WIDTH)
        self.emb=nn.Embedding(self.v+2,WIDTH)
        self.gru=nn.GRU(WIDTH,WIDTH,batch_first=True)
        self.k=nn.Linear(WIDTH,WIDTH);self.q=nn.Linear(WIDTH,WIDTH)
        self.out=nn.Sequential(nn.Linear(WIDTH*2,WIDTH),nn.GELU(),nn.Linear(WIDTH,self.v+2))
        self.register_buffer("allowed",torch.tensor([i>=2 and i!=self.bos for i in range(self.v+2)],dtype=torch.bool))
    def encode(self,frames,lengths,lang):
        valid0=torch.arange(frames.shape[1],device=frames.device)[None,:]<lengths[:,None]
        norm=((frames-self.mean)/self.std.clamp(min=.05)).clamp(-5.,5.)*valid0[:,:,None]
        x=self.front(norm.transpose(1,2)).transpose(1,2)
        count=(lengths+1)//2
        valid=torch.arange(x.shape[1],device=x.device)[None,:]<count[:,None]
        x=(x+self.lang(lang)[:,None,:])*valid[:,:,None]
        for block in self.blocks:x=block(x,valid)
        x=self.norm(x)*valid[:,:,None]
        avg=x.sum(1)/count[:,None].clamp(min=1)
        maximum=x.masked_fill(~valid[:,:,None],-1e4).amax(1)
        pooled=torch.cat((avg,maximum),-1)
        predlen=self.length(torch.cat((pooled,count.float().log()[:,None]),-1)).squeeze(-1)
        return x,valid,count,self.intent(pooled),predlen,self.initial(pooled).tanh()[None],self.segment(x)
    def token_logits(self,x,valid,count,predlen,hidden,prev,start=0):
        z,h=self.gru(self.emb(prev),hidden)
        score=self.q(z)@self.k(x).transpose(1,2)/math.sqrt(WIDTH)
        # Length prediction is used in both training and inference. The true
        # target length is NOT supplied to the decoder at inference.
        pos=(torch.arange(x.shape[1],device=x.device)[None,:]+.5)/count[:,None]
        step=torch.arange(start,start+prev.shape[1],device=x.device,dtype=x.dtype)[None,:]+.5
        center=(step/predlen.detach().exp().clamp(1.,MAX_PHONE_TOKENS)[:,None]).clamp(.0,1.)
        score=score-3.0*(pos[:,None,:]-center[:,:,None]).square()
        att=score.masked_fill(~valid[:,None,:],-1e4).softmax(-1)
        logits=self.out(torch.cat((z,att@x),-1)).masked_fill(~self.allowed[None,None,:],-1e4)
        return logits,h,att,pos
    def forward(self,frames,lengths,lang,prev):
        x,valid,count,intent,n,h,seg=self.encode(frames,lengths,lang)
        logits,_,att,pos=self.token_logits(x,valid,count,n,h,prev)
        return logits,intent,n,seg,att,pos,count
    def decode(self,frames,lengths,lang,max_tokens=MAX_PHONE_TOKENS):
        x,valid,count,intent,n,h,_=self.encode(frames,lengths,lang)
        prev=torch.full((len(frames),1),self.bos,dtype=torch.long,device=frames.device)
        done=torch.zeros(len(frames),dtype=torch.bool,device=frames.device)
        seq=[[] for _ in range(len(frames))]
        for step in range(max_tokens+1):
            logits,h,_,_=self.token_logits(x,valid,count,n,h,prev,step)
            nxt=logits[:,0].argmax(-1)
            for i,v in enumerate(nxt.tolist()):
                if not bool(done[i]) and v!=self.eos:seq[i].append(v)
            done=done|(nxt==self.eos)
            if bool(done.all()):break
            prev=torch.where(done,torch.full_like(nxt,self.eos),nxt)[:,None]
        return seq,intent,done.tolist()

def segment_targets(f,phones,core,count):
    """Weak segment positions, NOT measured phoneme timestamps.

    Ignore non-acoustic IPA marks for this auxiliary target, preserve all
    original characters in the autoregressive objective. Allocate contiguous
    frames by cumulative acoustic activity, with a uniform floor; every core
    symbol receives a nonempty segment. No CTC blank target is involved.
    """
    labels=[p for p in phones if p in core]
    if not labels or len(labels)>count:return None
    # Per-frame relative log-mel activity, bounded with a uniform component.
    energy=f[::2].mean(1)[:count].astype(np.float64)
    energy=(energy-energy.min())/(max(1e-6,float(energy.max()-energy.min())))
    mass=.6+.4*energy
    cum=np.r_[0.,np.cumsum(mass)];edges=[0]
    for j in range(1,len(labels)):
        k=int(np.searchsorted(cum,cum[-1]*j/len(labels),side="left"))
        edges.append(max(edges[-1]+1,min(count-(len(labels)-j),k)))
    edges.append(count)
    return [(edges[j],edges[j+1],p) for j,p in enumerate(labels)]

def objective(model,batch):
    f,l,lang,y,prev,target,pl=batch
    logits,intent,n,seg,att,pos,count=model(f,l,lang,prev)
    seq=nn.functional.cross_entropy(logits.transpose(1,2),target,ignore_index=PAD)
    ic=nn.functional.cross_entropy(intent,y)
    dur=nn.functional.smooth_l1_loss(n,pl.float().log())
    # Segment-level classification uses pooled features of weak contiguous
    # acoustic segments, not a self-reinforcing all-blank frame alignment.
    pools=[];labels=[]
    for i,(frames,phones,nf) in enumerate(zip(l.tolist(),pl.tolist(),count.tolist())):
        spans=segment_targets(f[i,:frames].detach().numpy(),target[i,:phones].tolist(),model.core,nf)
        if spans:
            for start,end,p in spans:pools.append(seg[i,start:end].mean(0));labels.append(p)
    if not pools:raise ValueError("No supervised acoustic segments")
    sl=nn.functional.cross_entropy(torch.stack(pools),torch.tensor(labels))
    # Soft location regularizer. The complete token identity remains the
    # supervision; no teacher labels/timings are invented.
    where=(att*pos[:,None,:]).sum(-1)
    ix=torch.arange(target.shape[1],dtype=f.dtype)[None,:]+.5
    want=(ix/(pl[:,None].float()+1)).clamp(0,1)
    mask=target!=PAD
    align=((where-want).abs()*mask).sum()/mask.sum()
    loss=seq+.6*ic+.18*dur+.35*sl+.15*align
    return loss,(seq,ic,dur,sl,align)
