"""Use one consistent native synthetic target voice per language, new phrases
only. Keep previous approved-response replay and all old/new held sets apart."""
import json,hashlib
from functools import lru_cache
from pathlib import Path
from oa_voice_sentence_data import SentenceVoiceData
from oa_voice_quality_train import identities
from oa_voice_math import waveform,spec,sha,np,MELS,BINS
from oa_voice_detail_train import torch
from oa_question_expansion_v2 import verify,canonical_hash
PIN={"en":"f2a75cca5e8bd86db360f3f0d6e3fd65c2411e375499ab2089aa667d2a35f59a","es":"c34b282137f664c1dd74b74fcb5d9e249562f0976d648857adb6bc86dacf70d7"}
VOICE={"en":"piper:en_US-libritts-high:181","es":"piper:es_MX-ald-medium:0"}
class ExpandedVoiceData(SentenceVoiceData):
    def __init__(self,old,new,en,es):
        super().__init__(old,new)
        blocked=set(self.devkeys)
        for locs in old.groups.values():
            for loc in locs:blocked.update(identities(old.example(loc)[0]))
        for locs in [*self.groups.values(),*self.dev.values()]:
            for loc in locs:blocked.update(identities(new.rexample(loc)[0]))
        for locs in [*self.qtrain.values(),*self.qdev.values()]:
            for loc in locs:blocked.update(identities(self.qrecord(loc)))
        self.v2rows=[];self.v2train={};self.v2dev={};self.v2seen=set();self.v2decks={};self.excluded=0
        for lang,root in (("en",Path(en)),("es",Path(es))):
            mf=root/"manifest.json";m=json.loads(mf.read_text(encoding="utf8"))
            if sha(mf)!=PIN[lang] or m["synthetic"] is not True or m["complete"] is not True or m["lang"]!=lang or m["tokens"]!=self.tokens:raise ValueError("Changed complete v2 native corpus")
            verify(root,m)
            self.v2train[lang]=[];self.v2decks[lang]=[]
            for sm in m["shards"]:
                voice=sm["identity"]["voice"];role=sm["identity"]["role"]
                if voice!=VOICE[lang] and role!="source":continue
                folder=root/"shards"/canonical_hash(sm["identity"])
                rows=json.loads((folder/"rows.json").read_text(encoding="utf8"))
                for row in rows:
                    r={**row,"phrase":row["text"]}
                    if r["lang"]!=lang or r["voice"]!=voice:raise ValueError("Wrong native voice source")
                    # No partial utterances or truncation to fit the voice model.
                    if r["nativeBytes"]>r["nativeRate"]*16 or identities(r)&blocked:
                        self.excluded+=1;continue
                    k=len(self.v2rows);self.v2rows.append((folder,r))
                    part=r["part"]
                    if part=="train":
                        if voice!=VOICE[lang] or role!="train":raise ValueError("Held source in voice training")
                        self.v2train[lang].append(k)
                    elif part in ("dev_phrase","dev_source"):self.v2dev.setdefault((lang,part),[]).append(k)
                    else:raise ValueError("Unexpected native voice partition")
        trainkeys={i for locs in self.v2train.values() for k in locs for i in identities(self.v2rows[k][1])}
        if any(identities(self.v2rows[k][1])&trainkeys for locs in self.v2dev.values() for k in locs):raise ValueError("New voice train/hold overlap")
        if any(len(v)<100 for v in self.v2train.values()) or any(len(self.v2dev.get((l,p),[]))<12 for l in ("en","es") for p in ("dev_phrase","dev_source")):raise ValueError("Insufficient disjoint native voice targets")
    def v2native(self,k):
        folder,r=self.v2rows[k]
        with (folder/"native.pcm").open("rb") as f:
            f.seek(r["nativeOffset"]);raw=f.read(r["nativeBytes"])
        if hashlib.sha256(raw).hexdigest()!=r["nativeSha256"]:raise ValueError("Changed native waveform")
        return r,waveform(raw,r["nativeRate"])
    @lru_cache(maxsize=48)
    def v2example(self,k):
        r,x=self.v2native(k);m,l=spec(x);return r,m,l
    def batch(self,step):
        rng=np.random.default_rng(20261251+step);rows=[];new=[]
        for lang in ("en","es"):
            for _ in range(2):
                if not self.v2decks[lang]:self.v2decks[lang]=[self.v2train[lang][int(i)] for i in rng.permutation(len(self.v2train[lang]))]
                k=self.v2decks[lang].pop();self.v2seen.add(k);rows.append(self.v2example(k));new.append(True)
            p=self.qtrain[lang];loc=p[int(rng.integers(len(p)))];self.seen.add(loc);rows.append(self.qcache[loc]);new.append(False)
            p=self.groups[lang];rows.append(self.new.rexample(p[int(rng.integers(len(p)))]));new.append(False)
            p=self.old.groups[(lang,"train")];rows.append(self.old.example(p[int(rng.integers(len(p)))]));new.append(False)
        nt=max(len(r["phones"]) for r,_,_ in rows);nf=max(len(a) for _,a,_ in rows)
        phones=torch.zeros((len(rows),nt),dtype=torch.long);lengths=[];langs=[];frames=[];pos=torch.zeros((len(rows),nf))
        m=torch.zeros((len(rows),nf,MELS));l=torch.zeros((len(rows),nf,BINS))
        for i,(r,a,b) in enumerate(rows):
            p=r["phones"];phones[i,:len(p)]=torch.tensor(p);lengths.append(len(p));langs.append(0 if r["lang"]=="en" else 1)
            n=len(a);frames.append(n);pos[i,:n]=torch.linspace(0,1,n);pos[i,n:]=1
            m[i,:n]=torch.from_numpy(a.copy());l[i,:n]=torch.from_numpy(b.copy())
        return phones,torch.tensor(lengths),torch.tensor(langs),pos,torch.tensor(frames),m,l,torch.tensor(new)
