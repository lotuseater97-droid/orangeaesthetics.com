"""Independent train-derived bilingual subword LM and CTC prefix decoder.
Diagnostic only; no reference or clinic action is used in decoding.
"""
import math
from collections import Counter,defaultdict
from oa_public_joint_model import Pieces,pieces_from_train
from oa_human_corpus import ALPHABET,LANGS,ids
from oa_full_hybrid_model import torch,nn
from oa_sequence import np

def inventory(texts):
    groups=defaultdict(list)
    for r in texts:
        if r["part"]=="train":groups[(r["lang"],"train")].append((None,None,ids(r["text"]),[],{}))
    return Pieces(pieces_from_train(groups))

def sequences(texts,pieces,part,lang):
    return [pieces.encode(lang,r["text"]) for r in texts if r["part"]==part and r["lang"]==lang]

class Ngram:
    """Smoothed open-vocabulary subword trigram. No lexicon forcing."""
    def __init__(self,size,seqs):
        self.size=size;self.bos=size;self.eos=size+1
        self.uni=Counter();self.bi=defaultdict(Counter);self.tri=defaultdict(Counter)
        for s in seqs:
            a=b=self.bos
            for c in [*s,self.eos]:
                self.uni[c]+=1;self.bi[b][c]+=1;self.tri[(a,b)][c]+=1;a,b=b,c
    def probability(self,prefix,token):
        if token==0 or token==self.bos or not 1<=token<=self.eos:raise ValueError("Invalid LM token")
        a,b=([self.bos,self.bos]+list(prefix[-2:]))[-2:]
        p=(self.uni[token]+.25)/(sum(self.uni.values())+.25*self.size)
        for table,key in ((self.bi,b),(self.tri,(a,b))):
            row=table.get(key)
            if row:p=(row[token]+8*p)/(sum(row.values())+8)
        return max(p,1e-12)
    def score(self,prefix,token):return math.log(self.probability(prefix,token))
    def serialized(self):
        return {"size":self.size,"uni":dict(self.uni),"bi":{str(k):dict(v) for k,v in self.bi.items()},"tri":{str(a)+":"+str(b):dict(v) for (a,b),v in self.tri.items()}}

class NeuralLM(nn.Module):
    def __init__(self,size):
        super().__init__();self.size=size;self.bos=size;self.eos=size+1
        self.embed=nn.Embedding(size+2,80,padding_idx=0)
        self.rnn=nn.GRU(80,112,batch_first=True)
        self.out=nn.Linear(112,size+2)
    def forward(self,x):
        z,_=self.rnn(self.embed(x));z=self.out(z)
        allowed=torch.arange(self.size+2,device=z.device);return z.masked_fill((allowed==0)|(allowed==self.bos),-1e4)

def batch_lm(seqs,size):
    n=max(len(s) for s in seqs)+1
    x=torch.zeros(len(seqs),n,dtype=torch.long);y=torch.zeros_like(x)
    for i,s in enumerate(seqs):x[i,:len(s)+1]=torch.tensor([size,*s]);y[i,:len(s)+1]=torch.tensor([*s,size+1])
    return x,y

def nll(model,seqs):
    model.eval();loss=tokens=correct=0
    with torch.no_grad():
        for i in range(0,len(seqs),32):
            x,y=batch_lm(seqs[i:i+32],model.size);z=model(x)
            loss+=float(nn.functional.cross_entropy(z.transpose(1,2),y,ignore_index=0,reduction="sum"))
            tokens+=int((y!=0).sum());correct+=int(((z.argmax(-1)==y)&(y!=0)).sum())
    return {"tokens":tokens,"nllPerToken":loss/tokens,"perplexity":math.exp(loss/tokens),"nextTokenAccuracy":correct/tokens}

def ngram_nll(model,seqs):
    loss=0.;tokens=0
    for s in seqs:
        prefix=[]
        for c in [*s,model.eos]:loss-=model.score(prefix,c);tokens+=1;prefix.append(c)
    return {"tokens":tokens,"nllPerToken":loss/tokens,"perplexity":math.exp(loss/tokens)}

def prefix_beam(logp,beam=12,ngram=None,alpha=.25):
    """CTC prefix probability with exact blank/repeat recursion.
    Top-k prefixes are pruned, never constrained to known words.
    """
    logp=np.asarray(logp,dtype=np.float64)
    if logp.ndim!=2 or not len(logp) or not np.isfinite(logp).all() or not 1<=beam<=64 or ngram is not None and ngram.size!=logp.shape[1]:raise ValueError("Invalid bounded CTC inputs")
    neg=-math.inf;states={():[0.,neg,0.]}
    add=np.logaddexp
    for row in logp:
        nxt={}
        for prefix,(pb,pn,ls) in states.items():
            total=float(add(pb,pn))
            same=nxt.setdefault(prefix,[neg,neg,ls])
            same[0]=float(add(same[0],total+row[0]))
            for c in range(1,len(row)):
                if prefix and prefix[-1]==c:
                    same[1]=float(add(same[1],pn+row[c]));extend=pb+row[c]
                else:extend=total+row[c]
                if not math.isfinite(extend):continue
                q=prefix+(c,);newls=ls+(ngram.score(prefix,c) if ngram else 0.)
                r=nxt.setdefault(q,[neg,neg,newls]);r[1]=float(add(r[1],extend))
        ordered=sorted(nxt.items(),key=lambda kv:-(float(add(kv[1][0],kv[1][1]))+alpha*kv[1][2]))
        states=dict(ordered[:beam])
    return max(states,key=lambda p:float(add(*states[p][:2]))+alpha*(states[p][2]+(ngram.score(p,ngram.eos) if ngram else 0.)))
