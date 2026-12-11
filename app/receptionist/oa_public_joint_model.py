"""Own warm-started bilingual grapheme, phone and subword model.
Training-only raw acoustic residual on the retained hierarchy, no action authority.
"""
from collections import Counter
from oa_human_asr_train import Adapter,torch,nn,ctc,collapse,batch,WIDTH,BANDS,full_logp
from oa_human_corpus import ALPHABET,LANGS,need
from oa_phone_metrics import edit_distance
from oa_sequence import canonical_hash

def pieces_from_train(groups,limit=128):
    result={}
    for lang in LANGS:
        counts=Counter()
        for row in groups[(lang,"train")]:
            text="".join(ALPHABET[i] for i in row[2])
            for word in text.split():
                for n in range(2,min(6,len(word))+1):
                    counts.update(word[i:i+n] for i in range(len(word)-n+1))
        result[lang]=ALPHABET+sorted(counts,key=lambda x:(-counts[x]*(len(x)-1),x))[:limit]
    return result

class Pieces:
    def __init__(self,table):
        self.table=table
        for l in LANGS:
            t=table[l]
            if t[:len(ALPHABET)]!=ALPHABET or len(t)!=len(set(t)) or len(t)>len(ALPHABET)+128 or any(not 2<=len(x)<=6 or any(c not in ALPHABET or c==" " for c in x) for x in t[len(ALPHABET):]):raise ValueError("Invalid train-derived subword inventory")
        self.index={l:{x:i for i,x in enumerate(table[l]) if i} for l in LANGS}
        self.max=max(map(len,table.values()))
    def encode(self,lang,text):
        d=self.index[lang];pos=0;out=[]
        while pos<len(text):
            for k in range(min(6,len(text)-pos),0,-1):
                token=text[pos:pos+k]
                if token in d:
                    out.append(d[token]);pos+=k;break
            else:raise ValueError("Unrepresentable transcript")
        return out
    def decode(self,lang,seq):
        return "".join(self.table[lang][i] for i in seq)

class Joint(nn.Module):
    def __init__(self,adapter,pieces):
        super().__init__()
        self.adapter=adapter
        self.front=nn.Conv1d(BANDS,WIDTH,5,stride=2,padding=2)
        self.local=nn.ModuleList([nn.Conv1d(WIDTH,WIDTH,5,padding=2*d,dilation=d,groups=WIDTH) for d in (1,2,4)])
        self.mix=nn.ModuleList([nn.Linear(WIDTH,WIDTH) for _ in self.local])
        self.norm=nn.LayerNorm(WIDTH);self.out=nn.Linear(WIDTH,WIDTH)
        nn.init.zeros_(self.out.weight);nn.init.zeros_(self.out.bias)
        self.pieces=nn.ModuleList([nn.Linear(WIDTH,len(pieces.table[l])) for l in LANGS])
    def new_parameters(self):
        return [p for k,p in self.named_parameters() if not k.startswith("adapter.")]
    def forward(self,frames,lengths,lang,x,valid,base_phone,masked=False):
        mask=torch.arange(frames.shape[1],device=frames.device)[None,:]<lengths[:,None]
        raw=frames*mask[:,:,None]
        if masked:
            # Train-only short contiguous time dropout; preserve target and
            # unchanged frozen acoustic path for retention.
            keep=(torch.rand(raw.shape[:2],device=raw.device)>.05)
            keep=nn.functional.max_pool1d((~keep).float()[:,None,:],5,stride=1,padding=2).squeeze(1)==0
            raw=raw*keep[:,:,None]
        h=self.front(raw.transpose(1,2)).transpose(1,2)*valid[:,:,None]
        for c,m in zip(self.local,self.mix):
            h=(h+nn.functional.gelu(m(c(h.transpose(1,2)).transpose(1,2))))*valid[:,:,None]
        x=x+.75*torch.tanh(self.out(self.norm(h)))*valid[:,:,None]
        # Same retained adapter computation, including exact initial parity.
        a=self.adapter
        h=a.norm(x)*valid[:,:,None]
        for layer in a.context:h=(h+nn.functional.gelu(layer(h.transpose(1,2)).transpose(1,2)))*valid[:,:,None]
        ph=base_phone+a.phones(h).masked_fill(torch.arange(base_phone.shape[-1],device=x.device)[None,None,:]==1,0.)
        return a.chars(h).log_softmax(-1),ph.log_softmax(-1),[head(h).log_softmax(-1) for head in self.pieces]

def objective(base,teacher,net,pieces,rows,phone=False,masked=False):
    frames,lengths,lang=batch(rows,phone)
    with torch.no_grad():
        x,v,n,*_=base.encode(frames,lengths,lang);lp=full_logp(base,x);tc,tp=teacher(x,v,lp)
    ch,ph,sub=net(frames,lengths,lang,x,v,lp,masked)
    a=ctc(ch,[r[2] for r in rows],n)
    ok=[i for i,r in enumerate(rows) if r[3]]
    b=ctc(ph[ok],[rows[i][3] for i in ok],n[ok]) if ok else a*0
    ps=[]
    for i,l in enumerate(LANGS):
        ix=[k for k,r in enumerate(rows) if r[4]["lang"]==l]
        if not ix:continue
        target=[pieces.encode(l,"".join(ALPHABET[j] for j in rows[k][2])) for k in ix]
        if any(need(t)>int(n[k]) for t,k in zip(target,ix)):raise ValueError("Invalid subword alignment")
        ps.append(ctc(sub[i][ix],target,n[ix]))
    c=torch.stack(ps).mean()
    # Anchor learned phone posteriors, not random character teacher outputs.
    d=(nn.functional.kl_div(ph,tp.exp(),reduction="none").sum(-1)*v).sum()/v.sum().clamp(min=1)
    return a+.45*c+.35*b+.20*d,(a,c,b,d)

def evaluate_joint(base,net,pieces,groups):
    net.eval();result={}
    with torch.no_grad():
        for li,l in enumerate(LANGS):
            pool=sorted(groups[(l,"validation")],key=lambda r:canonical_hash([r[4]["id"],"fixed-human-dev-v1"]))[:160]
            for channel in ("clean","telephone"):
                rows=[r for r in pool if channel=="clean" or r[1] is not None]
                g={name:{"rows":0,"chars":0,"charEdits":0,"words":0,"wordEdits":0,"exact":0} for name in ("grapheme","subword")}
                phone={"symbols":0,"edits":0}
                for start in range(0,len(rows),8):
                    rr=rows[start:start+8];f,n0,lang=batch(rr,channel=="telephone")
                    x,v,n,*_=base.encode(f,n0,lang);lp=full_logp(base,x)
                    ch,ph,sub=net(f,n0,lang,x,v,lp)
                    for i,r in enumerate(rr):
                        k=int(n[i]);t="".join(ALPHABET[j] for j in r[2])
                        for name,h in (("grapheme","".join(ALPHABET[j] for j in collapse(ch[i,:k]))),("subword",pieces.decode(l,collapse(sub[li][i,:k])))):
                            s=g[name];s["rows"]+=1;s["chars"]+=len(t);s["charEdits"]+=edit_distance(t,h);s["words"]+=len(t.split());s["wordEdits"]+=edit_distance(t.split(),h.split());s["exact"]+=int(h==t)
                        if r[3]:phone["symbols"]+=len(r[3]);phone["edits"]+=edit_distance(r[3],collapse(ph[i,:k]))
                for s in g.values():
                    s["CER"]=s["charEdits"]/s["chars"];s["WER"]=s["wordEdits"]/s["words"]
                phone["weakPER"]=phone["edits"]/phone["symbols"] if phone["symbols"] else None
                result[l+":"+channel]={**g,"weakPhones":phone}
    net.train()
    return result
