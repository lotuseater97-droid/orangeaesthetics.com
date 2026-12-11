"""Append real native full-question spectral targets to own speaking training.
Only immutable question-training rows, never held speech or eval text."""
import hashlib
from collections import defaultdict
from oa_voice_quality_train import Mixed,identities
from oa_voice_math import waveform,spec,sha,np,MELS,BINS
from oa_voice_detail_train import torch
from oa_phone_metrics import normalized
class SentenceVoiceData(Mixed):
    def __init__(self,old,new):
        super().__init__(old,new);self.qtrain={};self.qdev={};self.seen=set();self.qcache={};self.devkeys=set();trainkeys=set()
        for (lang,part),locs in old.groups.items():
            for loc in locs:
                r,_,_=old.example(loc)
                (trainkeys if part=="train" else self.devkeys).update(identities(r))
        for lang,pool in self.groups.items():
            for loc in pool:trainkeys.update(identities(new.rexample(loc)[0]))
        for pool in self.dev.values():
            for loc in pool:self.devkeys.update(identities(new.rexample(loc)[0]))
        # One native waveform per source+text: clean/noisy input conditions
        # must never multiply the TTS target or leak across partitions.
        def select(locs,blocked):
            seen=set();out=[]
            for loc in locs:
                k,i,j=loc
                if (k,i) in seen:continue
                seen.add((k,i));r=self.qrecord((k,i))
                if identities(r)&blocked:continue
                out.append((k,i))
            return out
        for lang in ("en","es"):
            self.qtrain[lang]=select(new.question[(lang,"train")],self.devkeys)
            if not self.qtrain[lang]:raise ValueError("Missing new complete-sentence training targets")
        qt={k for pool in self.qtrain.values() for loc in pool for k in identities(self.qrecord(loc))}
        for lang in ("en","es"):
            for part in ("dev_phrase","dev_source"):
                pool=select(new.question[(lang,part)],trainkeys|qt)
                if not pool:raise ValueError("Missing disjoint sentence voice holdout")
                self.qdev[(lang,part)]=pool
        for pool in self.qtrain.values():
            for loc in pool:self.qcache[loc]=self.qexample(loc)
    def qrecord(self,loc):
        k,i=loc;rows,_,lang,voice,_=self.new.shards[k];r=rows[i]
        if r["kind"]!="question":raise ValueError("Not complete question")
        return {**r,"lang":lang,"voice":voice,"phrase":r["text"]}
    def qnative(self,loc):
        k,i=loc;_,_,_,_,path=self.new.shards[k];r=self.qrecord(loc)
        with (path/"native.pcm").open("rb") as f:f.seek(r["nativeOffset"]);raw=f.read(r["nativeBytes"])
        if hashlib.sha256(raw).hexdigest()!=r["nativeSha256"]:raise ValueError("Changed complete native speech")
        return r,waveform(raw,r["nativeRate"])
    def qexample(self,loc):
        r,x=self.qnative(loc);m,l=spec(x);return r,m,l
    def batch(self,step):
        rng=np.random.default_rng(20261243+step);rows=[];question=[]
        for lang in ("en","es"):
            p=self.qtrain[lang]
            for _ in range(2):
                loc=p[int(rng.integers(len(p)))];self.seen.add(loc);rows.append(self.qcache[loc]);question.append(True)
            p=self.groups[lang];rows.append(self.new.rexample(p[int(rng.integers(len(p)))]));question.append(False)
            p=self.old.groups[(lang,"train")];rows.append(self.old.example(p[int(rng.integers(len(p)))]));question.append(False)
        nt=max(len(r["phones"]) for r,_,_ in rows);nf=max(len(a) for _,a,_ in rows)
        phones=torch.zeros((len(rows),nt),dtype=torch.long);lengths=[];langs=[];frames=[];pos=torch.zeros((len(rows),nf))
        m=torch.zeros((len(rows),nf,MELS));l=torch.zeros((len(rows),nf,BINS))
        for i,(r,a,b) in enumerate(rows):
            p=r["phones"];phones[i,:len(p)]=torch.tensor(p);lengths.append(len(p));langs.append(0 if r["lang"]=="en" else 1)
            n=len(a);frames.append(n);pos[i,:n]=torch.linspace(0,1,n);pos[i,n:]=1
            m[i,:n]=torch.from_numpy(a.copy());l[i,:n]=torch.from_numpy(b.copy())
        return phones,torch.tensor(lengths),torch.tensor(langs),pos,torch.tensor(frames),m,l,torch.tensor(question)
