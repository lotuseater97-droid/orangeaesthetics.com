"""Independent bilingual audio-conditioned transcription, research only.
Whisper-inspired convolution/Transformer structure; no imported weights,
tokenizer, Whisper runtime, or language-model text corpus. CTC is a separate
grapheme comparison/auxiliary head, not part of Whisper's original objective.
"""
from collections import Counter
import math
import torch
from torch import nn
from oa_human_corpus import ALPHABET,LANGS
from oa_acoustic_first_model import valid_mask

PAD,BOS,EOS,EN,ES,NOSPEECH=range(6)
SPECIAL=("<pad>","<start>","<end>","<en>","<es>","<nospeech>")
MAX_DECODE=128
D=128

class Tokenizer:
    """Deterministic within-word character BPE learned on train transcripts only."""
    def __init__(self,merges):
        self.merges=tuple(tuple(p) for p in merges)
        self.pieces=list(SPECIAL)+ALPHABET[1:]
        for a,b in self.merges:
            if a not in self.pieces or b not in self.pieces or a in SPECIAL or b in SPECIAL or " " in a+b or a+b in self.pieces or len(a+b)>8:
                raise ValueError("Invalid learned token merge")
            self.pieces.append(a+b)
        self.index={p:i for i,p in enumerate(self.pieces)}
    @staticmethod
    def merge(seq,pair):
        out=[];i=0
        while i<len(seq):
            if i+1<len(seq) and (seq[i],seq[i+1])==pair:out.append(seq[i]+seq[i+1]);i+=2
            else:out.append(seq[i]);i+=1
        return out
    @classmethod
    def learn(cls,texts,limit=64):
        if not texts or any(not t or any(c not in ALPHABET[1:] for c in t) for t in texts):raise ValueError("Unsupported train text")
        seqs=[list(t) for t in texts];merges=[];pieces=set(ALPHABET[1:])
        for _ in range(limit):
            counts=Counter((a,b) for seq in seqs for a,b in zip(seq,seq[1:]) if " " not in a+b and len(a+b)<=8 and a+b not in pieces)
            eligible=[p for p,v in counts.items() if v>=3]
            if not eligible:break
            p=min(eligible,key=lambda q:(-counts[q],q))
            merges.append(p);pieces.add(p[0]+p[1]);seqs=[cls.merge(seq,p) for seq in seqs]
        return cls(merges)
    def encode(self,text):
        seq=list(text)
        if any(c not in self.index or c in SPECIAL for c in seq):raise ValueError("Unsupported transcript")
        for pair in self.merges:seq=self.merge(seq,pair)
        return [self.index[p] for p in seq]
    def target(self,lang,text):
        if lang is None:
            if text:raise ValueError("Nonempty no-speech transcript")
            return [NOSPEECH,EOS]
        if lang not in LANGS or not text:raise ValueError("Invalid speech target")
        return [EN if lang=="en" else ES,*self.encode(text),EOS]
    def interpret(self,raw,finished):
        raw=list(raw);terminated=bool(finished and raw and raw[-1]==EOS)
        body=raw[:-1] if terminated else raw
        label=body[0] if body else None
        if label==NOSPEECH:
            return {"text":"","language":None,"noSpeech":True,"finished":terminated,"valid":terminated and len(body)==1}
        lang="en" if label==EN else "es" if label==ES else None
        payload=body[1:] if lang is not None else body
        good=all(len(SPECIAL)<=i<len(self.pieces) for i in payload)
        text="".join(self.pieces[i] for i in payload if len(SPECIAL)<=i<len(self.pieces))
        return {"text":text,"language":lang,"noSpeech":False,"finished":terminated,"valid":terminated and lang is not None and good and bool(text)}
    def manifest(self):
        return {"schema":"oa-bilingual-train-bpe-v1","special":list(SPECIAL),"pieces":self.pieces,"merges":[list(p) for p in self.merges],"trainingOnly":True,"externalTokenizer":False}

class AudioEncoder(nn.Module):
    def __init__(self):
        super().__init__()
        self.stem=nn.Conv1d(80,D,3,padding=1)
        self.subsample=nn.Conv1d(D,D,3,stride=2,padding=1)
        self.layers=nn.ModuleList([nn.TransformerEncoderLayer(D,4,4*D,dropout=0.,activation="gelu",batch_first=True,norm_first=True) for _ in range(4)])
        self.norm=nn.LayerNorm(D);self.ctc=nn.Linear(D,len(ALPHABET))
    def forward(self,f,n):
        if f.ndim!=3 or f.shape[-1]!=80 or len(f)!=len(n) or bool((n<1).any()) or bool((n>f.shape[1]).any()):raise ValueError("Invalid acoustic input")
        v=valid_mask(n,f.shape[1])
        h=nn.functional.gelu(self.stem((f*v[:,:,None]).transpose(1,2)))*v[:,None,:]
        h=nn.functional.gelu(self.subsample(h)).transpose(1,2)
        n=(n+1)//2;v=valid_mask(n,h.shape[1])
        time=torch.arange(h.shape[1],device=h.device,dtype=h.dtype)[:,None]
        scale=torch.exp(torch.arange(0,D,2,device=h.device,dtype=h.dtype)*(-math.log(10000.)/D))
        pos=torch.stack(((time*scale).sin(),(time*scale).cos()),-1).flatten(1)
        h=(h+pos[None]*.1)*v[:,:,None]
        for layer in self.layers:h=layer(h,src_key_padding_mask=~v)*v[:,:,None]
        h=self.norm(h)*v[:,:,None]
        return h,v,self.ctc(h).log_softmax(-1),n

class TextDecoder(nn.Module):
    def __init__(self,size):
        super().__init__()
        self.token=nn.Embedding(size,D,padding_idx=PAD)
        self.position=nn.Embedding(MAX_DECODE+1,D)
        self.layers=nn.ModuleList([nn.TransformerDecoderLayer(D,4,4*D,dropout=0.,activation="gelu",batch_first=True,norm_first=True) for _ in range(4)])
        self.norm=nn.LayerNorm(D)
        self.out=nn.Linear(D,size,bias=False);self.out.weight=self.token.weight
        nn.init.normal_(self.token.weight,std=.02)
        with torch.no_grad():self.token.weight[PAD].zero_()
    def forward(self,prefix,memory,valid):
        if prefix.ndim!=2 or prefix.shape[1]>MAX_DECODE or prefix.shape[1]<1 or bool((prefix[:,0]!=BOS).any()):raise ValueError("Invalid decoder prefix")
        k=prefix.shape[1];h=self.token(prefix)+self.position(torch.arange(k,device=prefix.device))[None]*.1
        causal=torch.ones(k,k,dtype=torch.bool,device=h.device).triu(1)
        for layer in self.layers:
            h=layer(h,memory,tgt_mask=causal,tgt_key_padding_mask=prefix.eq(PAD),memory_key_padding_mask=~valid)
        return self.out(self.norm(h))

class Recognizer(nn.Module):
    def __init__(self,kind,vocab):
        super().__init__()
        if kind not in ("ctc","joint"):raise ValueError("Unknown control arm")
        self.kind=kind;self.encoder=AudioEncoder()
        self.decoder=TextDecoder(vocab) if kind=="joint" else None
    def forward(self,f,n,prefix=None):
        memory,valid,lp,counts=self.encoder(f,n)
        return lp,counts,None if prefix is None else self.decoder(prefix,memory,valid)

def pack_targets(targets):
    if not targets or any(not y or y[-1]!=EOS or len(y)>MAX_DECODE for y in targets):raise ValueError("Invalid bounded target")
    k=max(map(len,targets));prefix=torch.full((len(targets),k),PAD,dtype=torch.long);expected=prefix.clone()
    for i,y in enumerate(targets):
        prefix[i,:len(y)]=torch.tensor([BOS,*y[:-1]]);expected[i,:len(y)]=torch.tensor(y)
    return prefix,expected

@torch.no_grad()
def generate(decoder,memory,valid):
    """Only a predicted EOS terminates. Limit is a failure guard, not a stop token."""
    prefix=torch.full((len(memory),1),BOS,dtype=torch.long,device=memory.device)
    done=torch.zeros(len(memory),dtype=torch.bool,device=memory.device);raw=[[] for _ in range(len(memory))]
    for _ in range(MAX_DECODE):
        token=decoder(prefix,memory,valid)[:,-1].argmax(-1)
        for i,t in enumerate(token.tolist()):
            if not bool(done[i]):raw[i].append(t)
        done|=token.eq(EOS)
        if bool(done.all()):break
        token=torch.where(done,torch.full_like(token,EOS),token)
        prefix=torch.cat((prefix,token[:,None]),1)
    return raw,done.tolist()
