"""Verified native v5 TTS targets, one pinned synthetic voice per language."""
import json,hashlib
from pathlib import Path
from functools import lru_cache
from oa_voice_v5_alignment import AlignedVoiceData
from oa_voice_quality_train import identities
from oa_voice_math import waveform,spec,np,MELS,BINS
from oa_v5_corpus_ingest import PIN
from oa_question_expansion_v5 import verify,canonical_hash
from oa_sequence import digest
from oa_voice_detail_train import torch
VOICE={"en":"piper:en_US-libritts-high:41","es":"piper:es_MX-ald-medium:0"}
class V5VoiceData(AlignedVoiceData):
    def __init__(self,old,new,en,es,listener,challenge_en,challenge_es,en_v5,es_v5):
        super().__init__(old,new,en,es,listener,challenge_en,challenge_es)
        blocked=set(self.devkeys)
        for root in (challenge_en,challenge_es):
            for p in json.loads((root/"plan.json").read_text(encoding="utf8")):blocked.update(identities({**p,"phrase":p["text"]}))
        for pool in self.v2dev.values():
            for k in pool:blocked.update(identities(self.v2rows[k][1]))
        for pool in self.qdev.values():
            for k in pool:blocked.update(identities(self.qrecord(k)))
        self.native=[];self.nativeTrain={};self.nativeHeld={};self.nativeSeen=set();self.decks={}
        for lang,root in (("en",Path(en_v5)),("es",Path(es_v5))):
            m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
            if digest(root/"manifest.json")!=PIN[lang] or m.get("tokens")!=self.tokens or m.get("synthetic") is not True or m.get("complete") is not True:raise ValueError("Changed v5 voice corpus")
            verify(root,m);self.nativeTrain[lang]=[];self.decks[lang]=[]
            plan=json.loads((root/"plan.json").read_text(encoding="utf8"))
            held={i for p in plan if p["part"]!="train" for i in identities({**p,"lang":lang,"phrase":p["text"]})}
            for sm in m["shards"]:
                voice=sm["identity"]["voice"];role=sm["identity"]["role"]
                if voice!=VOICE[lang] and role!="source":continue
                folder=root/"shards"/canonical_hash(sm["identity"])
                for row in json.loads((folder/"rows.json").read_text(encoding="utf8")):
                    r={**row,"phrase":row["text"]}
                    if r["lang"]!=lang or r["voice"]!=voice:raise ValueError("Wrong v5 voice identity")
                    if r["nativeBytes"]>r["nativeRate"]*16:continue
                    k=len(self.native);self.native.append((folder,r))
                    if r["part"]=="train":
                        if role!="train" or voice!=VOICE[lang] or identities(r)&(held|blocked):raise ValueError("Held voice target leaked")
                        self.nativeTrain[lang].append(k)
                    else:self.nativeHeld.setdefault((lang,r["part"]),[]).append(k)
        if any(len(v)<100 for v in self.nativeTrain.values()):raise ValueError("Insufficient consistent voice targets")
        train={i for pool in self.nativeTrain.values() for k in pool for i in identities(self.native[k][1])}
        if any(identities(self.native[k][1])&train for pool in self.nativeHeld.values() for k in pool):raise ValueError("Held v5 speech overlap")
    def native_audio(self,k):
        folder,r=self.native[k]
        with (folder/"native.pcm").open("rb") as f:f.seek(r["nativeOffset"]);raw=f.read(r["nativeBytes"])
        if hashlib.sha256(raw).hexdigest()!=r["nativeSha256"]:raise ValueError("Changed v5 native audio")
        return r,waveform(raw,r["nativeRate"])
    @lru_cache(maxsize=128)
    def example(self,k):
        r,x=self.native_audio(k);m,l=spec(x);return r,m,l
    def batch_v5(self,step):
        rng=np.random.default_rng(20261285+step);rows=[];new=[]
        for lang in ("en","es"):
            for _ in range(2):
                if not self.decks[lang]:self.decks[lang]=[self.nativeTrain[lang][int(i)] for i in rng.permutation(len(self.nativeTrain[lang]))]
                k=self.decks[lang].pop();self.nativeSeen.add(k);rows.append(self.example(k));new.append(True)
            k=self.v2train[lang][int(rng.integers(len(self.v2train[lang])))];rows.append(self.v2example(k));new.append(False)
            k=self.qtrain[lang][int(rng.integers(len(self.qtrain[lang])))];rows.append(self.qcache[k]);new.append(False)
            k=self.groups[lang][int(rng.integers(len(self.groups[lang])))];rows.append(self.new.rexample(k));new.append(False)
        nt=max(len(r["phones"]) for r,_,_ in rows);nf=max(len(m) for _,m,_ in rows)
        phones=torch.zeros((len(rows),nt),dtype=torch.long);lengths=[];langs=[];frames=[];pos=torch.zeros((len(rows),nf));mel=torch.zeros((len(rows),nf,MELS));lin=torch.zeros((len(rows),nf,BINS))
        for i,(r,m,l) in enumerate(rows):
            p=r["phones"];phones[i,:len(p)]=torch.tensor(p);lengths.append(len(p));langs.append(0 if r["lang"]=="en" else 1);n=len(m);frames.append(n)
            pos[i,:n]=torch.linspace(0,1,n);pos[i,n:]=1;mel[i,:n]=torch.from_numpy(m.copy());lin[i,:n]=torch.from_numpy(l.copy())
        return phones,torch.tensor(lengths),torch.tensor(langs),pos,torch.tensor(frames),mel,lin,torch.tensor(new)
