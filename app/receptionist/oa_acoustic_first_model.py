"""Independent compact acoustic-first ASR research, randomly initialized.
No inherited acoustic representation, text LM, reference length, or AR decoder.
A Conformer-inspired convolution/attention encoder and a conv/BiGRU control
use the same 40-band retained features, CTC targets and bounded frame rate.
"""
import math
import torch
from torch import nn
from oa_human_corpus import ALPHABET,need
from oa_sequence import BANDS

def valid_mask(n,t):
    return torch.arange(t,device=n.device)[None,:]<n[:,None]

class LocalAttention(nn.Module):
    def __init__(self,d,shift):
        super().__init__()
        self.width=96;self.shift=shift
        self.norm=nn.LayerNorm(d);self.att=nn.MultiheadAttention(d,4,batch_first=True,dropout=.0)
    def forward(self,x,valid):
        b,t,d=x.shape;left=self.shift;right=(-(t+left))%self.width
        q=nn.functional.pad(self.norm(x)*valid[:,:,None],(0,0,left,right))
        v=nn.functional.pad(valid,(left,right),value=False).reshape(-1,self.width)
        q=q.reshape(-1,self.width,d)
        safe=v.clone();safe[:,0]|=~v.any(1)
        y=self.att(q,q,q,key_padding_mask=~safe,need_weights=False)[0]*v[:,:,None]
        return y.reshape(b,t+left+right,d)[:,left:left+t]*valid[:,:,None]

class Convolution(nn.Module):
    def __init__(self,d):
        super().__init__()
        self.norm=nn.LayerNorm(d);self.inp=nn.Linear(d,2*d)
        self.depth=nn.Conv1d(d,d,15,padding=7,groups=d)
        self.after=nn.LayerNorm(d);self.out=nn.Linear(d,d)
    def forward(self,x,valid):
        h=nn.functional.glu(self.inp(self.norm(x)),dim=-1)*valid[:,:,None]
        h=self.depth(h.transpose(1,2)).transpose(1,2)
        return self.out(nn.functional.silu(self.after(h)))*valid[:,:,None]

class Block(nn.Module):
    def __init__(self,d,i):
        super().__init__()
        def ff():return nn.Sequential(nn.LayerNorm(d),nn.Linear(d,4*d),nn.SiLU(),nn.Linear(4*d,d))
        self.ff1=ff();self.att=LocalAttention(d,48*(i%2));self.conv=Convolution(d);self.ff2=ff();self.norm=nn.LayerNorm(d)
    def forward(self,x,v):
        mask=v[:,:,None]
        x=(x+.5*self.ff1(x))*mask
        x=(x+self.att(x,v))*mask
        x=(x+self.conv(x,v))*mask
        return self.norm(x+.5*self.ff2(x))*mask

class Acoustic(nn.Module):
    def __init__(self,kind):
        super().__init__()
        if kind not in ("conformer","conv_gru"):raise ValueError("Unknown acoustic candidate")
        self.kind=kind;d=192
        self.front=nn.Conv1d(BANDS,d,5,stride=2,padding=2)
        self.front_norm=nn.LayerNorm(d)
        if kind=="conformer":
            self.blocks=nn.ModuleList([Block(d,i) for i in range(6)])
            self.rnn=None
        else:
            self.blocks=nn.ModuleList([Convolution(d) for _ in range(3)])
            self.rnn=nn.GRU(d,128,3,batch_first=True,bidirectional=True)
        self.out=nn.Linear(d if self.rnn is None else 256,len(ALPHABET))
    def forward(self,f,n):
        if f.ndim!=3 or f.shape[-1]!=BANDS or n.ndim!=1 or len(n)!=len(f) or bool((n<1).any()) or bool((n>f.shape[1]).any()):raise ValueError("Invalid acoustic input")
        f=f*valid_mask(n,f.shape[1])[:,:,None]
        n=(n+1)//2;h=self.front(f.transpose(1,2)).transpose(1,2);v=valid_mask(n,h.shape[1])
        h=self.front_norm(h)*v[:,:,None]
        if self.rnn is None:
            # Absolute sinusoidal order plus shifted local attention; no transcript input.
            time=torch.arange(h.shape[1],device=h.device,dtype=h.dtype)[:,None]
            scale=torch.exp(torch.arange(0,h.shape[-1],2,device=h.device,dtype=h.dtype)*(-math.log(10000.)/h.shape[-1]))
            pos=torch.stack(((time*scale).sin(),(time*scale).cos()),-1).flatten(1)
            h=(h+pos[None]*.1)*v[:,:,None]
            for block in self.blocks:h=block(h,v)
        else:
            for block in self.blocks:h=(h+block(h,v))*v[:,:,None]
            packed=nn.utils.rnn.pack_padded_sequence(h,n.cpu(),batch_first=True,enforce_sorted=False)
            h,_=self.rnn(packed);h,_=nn.utils.rnn.pad_packed_sequence(h,batch_first=True,total_length=v.shape[1])
        return self.out(h).log_softmax(-1),n

def objective(logp,n,seqs):
    if len(seqs)!=len(n) or any(not y or need(y)>int(k) or min(y)<1 or max(y)>=len(ALPHABET) for y,k in zip(seqs,n)):
        raise ValueError("Invalid CTC target alignment")
    target=torch.tensor([c for s in seqs for c in s],dtype=torch.long,device=logp.device)
    sizes=torch.tensor([len(s) for s in seqs],dtype=torch.long)
    loss=nn.functional.ctc_loss(logp.transpose(0,1),target,n.cpu(),sizes,blank=0,reduction="mean",zero_infinity=False)
    if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite acoustic loss")
    return loss

def decode(lp,n):
    result=[]
    for row,k in zip(lp,n):
        out=[];prev=-1
        for t in row[:int(k)].argmax(-1).tolist():
            if t and t!=prev:out.append(t)
            prev=t
        result.append("".join(ALPHABET[i] for i in out))
    return result

def edits(a,b):
    """Minimum edit counts, deterministic tie priority; no WER clipping."""
    prev=[(i,0,0,i) for i in range(len(b)+1)]
    for i,x in enumerate(a,1):
        cur=[(i,0,i,0)]
        for j,y in enumerate(b,1):
            z=prev[j-1]
            if x==y:cur.append(z);continue
            s=(z[0]+1,z[1]+1,z[2],z[3]);d=prev[j];ins=cur[-1]
            cur.append(min(s,(d[0]+1,d[1],d[2]+1,d[3]),(ins[0]+1,ins[1],ins[2],ins[3]+1)))
        prev=cur
    return prev[-1]
