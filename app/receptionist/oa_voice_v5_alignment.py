"""Weak phone-to-frame supervision from a frozen own CTC listener on
training-only native PCM. No held targets or measured phoneme timestamps."""
import json
from pathlib import Path
from oa_voice_v2_data import ExpandedVoiceData
from oa_voice_math import np,sha,MELS,BINS
from oa_voice_quality_train import identities
from oa_sequence import features,digest
from oa_full_hybrid_model import FullListener,attach_full_ctc,full_logp,torch,nn
from oa_ctc_path_objective import viterbi
PIN="e2ff61a9fe34d863882a1c574614c7a4bfa4f7512bb5f02cb6475d04611a6066"
PLANS={"en":"d039572d7a4ad08841807f386d076b9ed4b2bf152c5032770e91bd79aa5773c1","es":"6fbce25089c60eabae96f65a8e36ae38d3b5d69a4685637a091c125ab42ceeb5"}
class AlignedVoiceData(ExpandedVoiceData):
    def __init__(self,old,new,en,es,listener,challenge_en,challenge_es):
        super().__init__(old,new,en,es)
        m=json.loads((listener/"manifest.json").read_text(encoding="utf8"))
        if m.get("synthetic") is not True or m.get("diagnosticOnly") is not True or m["weightsSha256"]!=PIN or digest(listener/"weights.pt")!=PIN or m["tokens"]!=self.tokens:raise ValueError("Changed exact alignment listener")
        net=FullListener(self.tokens);o=torch.optim.AdamW(net.parameters());attach_full_ctc(net,o);net.load_state_dict(torch.load(listener/"weights.pt",map_location="cpu",weights_only=True),strict=True);self.listener=net.eval()
        for p in self.listener.parameters():p.requires_grad_(False)
        blocked=set()
        for lang,root in (("en",challenge_en),("es",challenge_es)):
            if digest(root/"plan.json")!=PLANS[lang]:raise ValueError("Changed frozen challenge")
            for r in json.loads((root/"plan.json").read_text(encoding="utf8")):blocked.update(identities({**r,"phrase":r["text"]}))
        for lang in ("en","es"):
            for k in self.v2train[lang]:
                if identities(self.v2rows[k][1])&blocked:raise ValueError("Challenge overlap")
            for k in self.qtrain[lang]:
                if identities(self.qrecord(k))&blocked:raise ValueError("Challenge overlap")
            for loc in self.groups[lang]:
                if identities(new.rexample(loc)[0])&blocked:raise ValueError("Challenge overlap")
            for loc in old.groups[(lang,"train")]:
                if identities(old.example(loc)[0])&blocked:raise ValueError("Challenge overlap")
        self.alignments={};self.alignStats={"computed":0,"unusable":0,"weightedFrames":0,"totalFrames":0}
    def align(self,kind,loc,nframes):
        key=(kind,loc)
        if key in self.alignments:return self.alignments[key]
        r,x=self.v2native(loc) if kind=="v2" else self.qnative(loc)
        f=features(np.round(np.clip(x,-.999,.999)*32767).astype("<i2").tobytes(),16000)
        result=(np.zeros(nframes,dtype=np.int64),np.zeros(nframes,dtype=np.float32))
        self.alignStats["computed"]+=1;self.alignStats["totalFrames"]+=nframes
        ref=r["phones"];need=len(ref)+sum(a==b for a,b in zip(ref,ref[1:]))
        if f is None or (len(f)+1)//2<need:
            self.alignStats["unusable"]+=1
        else:
            with torch.no_grad():
                z,_,n,*_=self.listener.encode(torch.from_numpy(f[None]),torch.tensor([len(f)]),torch.tensor([0 if r["lang"]=="en" else 1]))
                lp=full_logp(self.listener,z)[0,:int(n[0])].cpu().numpy()
            path,ids=viterbi(lp,ref)
            # Align time positions approximately; only nonblank path frames
            # with usable acoustic evidence contribute. Weak targets, not
            # authoritative timing or a decoded reference at inference.
            ix=np.rint(np.linspace(0,len(path)-1,nframes)).astype(np.int64)
            token=(path[ix]//2).clip(0,len(ref)-1)
            prob=np.exp(lp[ix,ids[ix]])
            weights=np.where((path[ix]%2==1)&(prob>=.15),prob,0.).astype(np.float32)
            result=(token,weights);self.alignStats["weightedFrames"]+=int((weights>0).sum())
        self.alignments[key]=result;return result
    def batch(self,step):
        rng=np.random.default_rng(20261269+step);rows=[];kinds=[];targets=[]
        def add(row,kind,loc=None):
            rows.append(row);kinds.append(kind)
            targets.append(self.align(kind,loc,len(row[1])) if kind in ("v2","q") else None)
        for lang in ("en","es"):
            for _ in range(2):
                if not self.v2decks[lang]:self.v2decks[lang]=[self.v2train[lang][int(i)] for i in rng.permutation(len(self.v2train[lang]))]
                loc=self.v2decks[lang].pop();self.v2seen.add(loc);add(self.v2example(loc),"v2",loc)
            for _ in range(2):
                pool=self.qtrain[lang];loc=pool[int(rng.integers(len(pool)))];self.seen.add(loc);add(self.qcache[loc],"q",loc)
            pool=self.groups[lang];add(self.new.rexample(pool[int(rng.integers(len(pool)))]),"response")
            pool=self.old.groups[(lang,"train")];add(self.old.example(pool[int(rng.integers(len(pool)))]),"old")
        nt=max(len(r["phones"]) for r,_,_ in rows);nf=max(len(a) for _,a,_ in rows)
        phones=torch.zeros((len(rows),nt),dtype=torch.long);lengths=[];langs=[];frames=[];pos=torch.zeros((len(rows),nf))
        mel=torch.zeros((len(rows),nf,MELS));linear=torch.zeros((len(rows),nf,BINS));idx=torch.zeros((len(rows),nf),dtype=torch.long);weight=torch.zeros((len(rows),nf))
        for i,((r,a,b),t) in enumerate(zip(rows,targets)):
            p=r["phones"];phones[i,:len(p)]=torch.tensor(p);lengths.append(len(p));langs.append(0 if r["lang"]=="en" else 1)
            n=len(a);frames.append(n);pos[i,:n]=torch.linspace(0,1,n);pos[i,n:]=1
            mel[i,:n]=torch.from_numpy(a.copy());linear[i,:n]=torch.from_numpy(b.copy())
            if t is not None:idx[i,:n]=torch.from_numpy(t[0]);weight[i,:n]=torch.from_numpy(t[1])
        groups=torch.tensor([("v2","q","response","old").index(k) for k in kinds])
        return phones,torch.tensor(lengths),torch.tensor(langs),pos,torch.tensor(frames),mel,linear,groups,idx,weight
def weak_alignment_loss(alignment,idx,weight):
    return (-alignment.gather(2,idx[:,:,None]).squeeze(2).clamp(min=1e-7).log()*weight).sum()/weight.sum().clamp(min=1.)
