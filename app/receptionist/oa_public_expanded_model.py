"""Own expanded human ASR candidate: retained CTC + masked acoustic transfer
+ audio-conditioned, warm-started language sequence heads.
Never uses a reference or target length at inference.
"""
from oa_public_joint_model import Joint,Pieces
from oa_public_masked_train import MaskedAcoustic
from oa_public_language_decoder import NeuralLM,batch_lm
from oa_human_asr_train import torch,nn,ctc,batch,full_logp,WIDTH,collapse
from oa_human_corpus import LANGS,ALPHABET,need
from oa_phone_metrics import edit_distance
from oa_sequence import canonical_hash
import math

CAP=384

class SentenceHead(nn.Module):
    def __init__(self,lm):
        super().__init__();self.lm=lm;self.size=lm.size;self.bos=lm.bos;self.eos=lm.eos
        self.initial=nn.Linear(WIDTH,112)
        self.query=nn.Linear(112,WIDTH)
        self.key=nn.Linear(WIDTH,WIDTH)
        self.context=nn.Linear(WIDTH,112)
        self.output=nn.Linear(WIDTH,self.size+2)
    def init_hidden(self,m,v):
        pooled=(m*v[:,:,None]).sum(1)/v.sum(1).clamp(min=1)[:,None]
        return torch.tanh(self.initial(pooled))[None]
    def emit(self,h,m,v,key):
        att=(self.query(h)@key.transpose(1,2))/math.sqrt(WIDTH)
        att=att.masked_fill(~v[:,None,:],-1e4).softmax(-1)
        ctx=att@m
        z=self.lm.out(h+.75*torch.tanh(self.context(ctx)))+self.output(ctx)
        allowed=torch.arange(self.size+2,device=z.device)
        return z.masked_fill((allowed==0)|(allowed==self.bos),-1e4),att
    def forward(self,m,v,seq,corrupt=False):
        x,y=batch_lm(seq,self.size)
        if corrupt:
            # Training-only history corruption, never validation references.
            noise=(torch.rand(x.shape)<.12)&(x!=0)&(x!=self.bos)
            x=torch.where(noise,torch.randint(1,self.size,x.shape),x)
        h,_=self.lm.rnn(self.lm.embed(x),self.init_hidden(m,v))
        return self.emit(h,m,v,self.key(m)),y
    @torch.no_grad()
    def decode(self,m,v):
        h=self.init_hidden(m,v);key=self.key(m);token=torch.full((len(m),1),self.bos,dtype=torch.long)
        result=[[] for _ in range(len(m))];done=[False]*len(m)
        for _ in range(CAP):
            y,h=self.lm.rnn(self.lm.embed(token),h);z,_=self.emit(y,m,v,key);token=z.argmax(-1)
            for i,t in enumerate(token[:,0].tolist()):
                if not done[i]:
                    if t==self.eos:done[i]=True
                    elif 1<=t<self.size:result[i].append(t)
                    else:raise ValueError("Invalid learned sequence token")
            if all(done):break
        return result,done

class TransferJoint(nn.Module):
    def __init__(self,retained,masked,lms):
        super().__init__();self.retained=retained;self.masked=masked
        self.masked.eval();self.masked.requires_grad_(False)
        self.fuse=nn.Linear(2*WIDTH,WIDTH)
        self.conv=nn.ModuleList([nn.Conv1d(WIDTH,WIDTH,5,padding=2*d,dilation=d,groups=WIDTH) for d in (1,2,4,8)])
        self.mix=nn.ModuleList([nn.Linear(WIDTH,WIDTH) for _ in self.conv])
        self.norm=nn.LayerNorm(WIDTH)
        self.char_delta=nn.Linear(WIDTH,len(ALPHABET))
        self.piece_delta=nn.ModuleList([nn.Linear(WIDTH,lm.size) for lm in lms])
        self.sentences=nn.ModuleList([SentenceHead(lm) for lm in lms])
        for head in [self.char_delta,*self.piece_delta]:
            nn.init.zeros_(head.weight);nn.init.zeros_(head.bias)
    def new_parameters(self):
        return [p for k,p in self.named_parameters() if not k.startswith(("retained.","masked."))]
    def acoustic_memory(self,frames,lengths,x,v):
        raw=frames*(torch.arange(frames.shape[1])[None,:]<lengths[:,None])[:,:,None]
        with torch.no_grad():
            q=self.masked.front(raw.transpose(1,2)).transpose(1,2)*v[:,:,None]
            for c,m in zip(self.masked.local,self.masked.mix):
                q=(q+nn.functional.gelu(m(c(q.transpose(1,2)).transpose(1,2))))*v[:,:,None]
            q=self.masked.norm(q)*v[:,:,None]
        h=self.fuse(torch.cat((x,q),-1))*v[:,:,None]
        for c,m in zip(self.conv,self.mix):h=(h+nn.functional.gelu(m(c(h.transpose(1,2)).transpose(1,2))))*v[:,:,None]
        return self.norm(h)*v[:,:,None]
    def forward(self,f,n0,l,x,v,lp,masked=False):
        ch,ph,sub=self.retained(f,n0,l,x,v,lp,masked)
        m=self.acoustic_memory(f,n0,x,v)
        ch=(ch+.75*torch.tanh(self.char_delta(m))).log_softmax(-1)
        sub=[(s+.75*torch.tanh(d(m))).log_softmax(-1) for s,d in zip(sub,self.piece_delta)]
        return ch,ph,sub,m

def objective(base,teacher,net,pieces,rows,phone=False,masked=False):
    f,n0,l=batch(rows,phone)
    with torch.no_grad():
        x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
        _,tp,_=teacher(f,n0,l,x,v,lp)
    ch,ph,sub,m=net(f,n0,l,x,v,lp,masked)
    a=ctc(ch,[r[2] for r in rows],n)
    ix=[i for i,r in enumerate(rows) if r[3]]
    b=ctc(ph[ix],[rows[i][3] for i in ix],n[ix]) if ix else a*0
    anchor=(nn.functional.kl_div(ph,tp.exp(),reduction="none").sum(-1)*v).sum()/v.sum().clamp(min=1)
    sw=[];ar=[];alignment=[]
    for i,lang in enumerate(LANGS):
        ix=[k for k,r in enumerate(rows) if r[4]["lang"]==lang]
        if not ix:continue
        seq=[pieces.encode(lang,"".join(ALPHABET[t] for t in rows[k][2])) for k in ix]
        if any(need(s)>int(n[k]) or len(s)>=CAP for k,s in zip(ix,seq)):raise ValueError("Unrepresentable complete train sentence")
        sw.append(ctc(sub[i][ix],seq,n[ix]))
        (logits,att),target=net.sentences[i](m[ix],v[ix],seq,corrupt=True)
        weights=torch.ones(net.sentences[i].size+2);weights[1]=1.5;weights[net.sentences[i].eos]=1.5
        ar.append(nn.functional.cross_entropy(logits.transpose(1,2),target,weight=weights,ignore_index=0))
        # Weak order guidance on training attention; do not supply reference
        # length to the decoder. A soft penalty permits nonuniform timing.
        tpos=torch.arange(att.shape[-1])[None,:]/(n[ix,None]-1).clamp(min=1)
        expected=(att*tpos[:,None,:]).sum(-1)
        ylen=(target!=0).sum(1)
        targetpos=torch.arange(target.shape[1])[None,:]/(ylen[:,None]-1).clamp(min=1)
        alignment.append((((expected-targetpos).square())*(target!=0)).sum()/(target!=0).sum().clamp(min=1))
    c=torch.stack(sw).mean();d=torch.stack(ar).mean();e=torch.stack(alignment).mean()
    return a+.60*c+.35*b+.18*anchor+.70*d+.05*e,(a,c,b,anchor,d,e)

def score(base,net,pieces,groups,extended):
    net.eval();result={}
    with torch.no_grad():
        for li,lang in enumerate(LANGS):
            pool=sorted(groups[(lang,"validation")],key=lambda r:canonical_hash([r[4]["id"],"fixed-human-dev-v1"]))[:160]
            for channel in ("clean","telephone"):
                rows=[r for r in pool if channel=="clean" or r[1] is not None]
                g={};phone={"symbols":0,"edits":0}
                for j in range(0,len(rows),8):
                    rr=rows[j:j+8];f,n0,l=batch(rr,channel=="telephone");x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
                    z=net(f,n0,l,x,v,lp)
                    ch,ph,sw=z[:3]
                    if extended:ar,done=net.sentences[li].decode(z[3],v)
                    for i,r in enumerate(rr):
                        k=int(n[i]);target="".join(ALPHABET[t] for t in r[2])
                        hyps={"grapheme":("".join(ALPHABET[t] for t in collapse(ch[i,:k])),True),"subword":(pieces.decode(lang,collapse(sw[li][i,:k])),True)}
                        if extended:hyps["sentenceAR"]=(pieces.decode(lang,ar[i]),done[i])
                        for name,(h,end) in hyps.items():
                            q=g.setdefault(name,{"rows":0,"chars":0,"charEdits":0,"words":0,"wordEdits":0,"exact":0,"unfinished":0,"empty":0})
                            q["rows"]+=1;q["chars"]+=len(target);q["charEdits"]+=edit_distance(target,h);q["words"]+=len(target.split());q["wordEdits"]+=edit_distance(target.split(),h.split());q["exact"]+=int(h==target and end);q["unfinished"]+=int(not end);q["empty"]+=int(not h.strip())
                        if r[3]:phone["symbols"]+=len(r[3]);phone["edits"]+=edit_distance(r[3],collapse(ph[i,:k]))
                for q in g.values():q["CER"]=q["charEdits"]/q["chars"];q["WER"]=q["wordEdits"]/q["words"]
                phone["weakPER"]=phone["edits"]/phone["symbols"] if phone["symbols"] else None
                result[lang+":"+channel]={**g,"weakPhones":phone}
    return result
