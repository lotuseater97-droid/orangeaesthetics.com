"""Merge exact original and expansion corpora without changing either.
All expansion files are verified against frozen manifests and native hashes.
The expanded exact-text index is diagnostic only, not the runtime frontend."""
import json
from collections import defaultdict
from pathlib import Path
from oa_sequence import np,LANGS,digest,canonical_hash,UNKNOWN
from oa_complete_corpus import CompleteCorpus
from oa_question_expansion import verify,SCHEMA,PROFILES,FRONT_SHA,V4_SHA
from oa_phone_metrics import normalized
class DiagnosticIndex:
    def __init__(self,old,plans):
        self.lookup=defaultdict(set)
        for r in [*old.front.m["questions"],*plans]:
            self.lookup[(r["lang"],tuple(r["phones"]))].add((r["text"],tuple(r["labels"])))
    def question(self,lang,phones,synthetic=False):
        if synthetic is not True:raise ValueError("Synthetic diagnostic only")
        matches=self.lookup.get((lang,tuple(phones)),set())
        if len(matches)!=1:return {"text":"","decision":"clarify"}
        text,labels=next(iter(matches))
        return {"text":"" if "unknown" in labels else text,"decision":"unknown" if "unknown" in labels else "diagnostic_text"}
class ExpandedCorpus:
    def __init__(self,old,en,es):
        self.old=old;self.tokens=old.tokens;self.shards=[];self.question={};self.expansionSha={};plans=[]
        for (lang,part),locs in old.question.items():
            self.question[(lang,"original",part)]=[(0,*x) for x in locs]
        oldplan=old.front.m["questions"]
        keys={(r["lang"],tuple(r["phones"])) for r in oldplan}
        texts={(r["lang"],normalized(r["text"])) for r in oldplan}
        for lang,root in (("en",Path(en)),("es",Path(es))):
            m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
            self.expansionSha[lang]=digest(root/"manifest.json")
            if m["synthetic"] is not True or m["schema"]!=SCHEMA or m["complete"] is not True or m["lang"]!=lang or m["tokens"]!=self.tokens or m["frontendSha256"]!=FRONT_SHA or m["v4TrainSha256"]!=V4_SHA or len(m["shards"])!=len(PROFILES[lang]):raise ValueError("Invalid completed expansion")
            if lang=="es" and self.expansionSha[lang]!="abeb1a2b4ccaa22ef7a662d12d66373bd6ff97e2a064af529ad961ac720256a9":raise ValueError("Changed verified Spanish expansion")
            verify(root,m);plan=json.loads((root/"plan.json").read_text(encoding="utf8"))
            for r in plan:
                k=(lang,tuple(r["phones"]));t=(lang,normalized(r["text"]))
                if k in keys or t in texts:raise ValueError("Original/expanded phrase overlap")
                keys.add(k);texts.add(t);plans.append(r)
            for sm in m["shards"]:
                if sm["complete"] is not True:raise ValueError("Partial expansion")
                folder=root/"shards"/canonical_hash(sm["identity"])
                f=np.load(folder/"frames.npy",mmap_mode="r",allow_pickle=False)
                rows=json.loads((folder/"rows.json").read_text(encoding="utf8"))
                k=len(self.shards);self.shards.append((f,rows))
                for i,r in enumerate(rows):
                    for j,cond in enumerate(r["conditions"]):self.question.setdefault((lang,"expanded",r["part"]),[]).append((1,k,i,j))
        self.front=DiagnosticIndex(old,plans);self.sha=canonical_hash({"original":old.sha,"expansions":self.expansionSha})
    def qexample(self,loc):
        source,k,i,j=loc
        if source==0:return self.old.qexample((k,i,j))
        f,rs=self.shards[k];r=rs[i];c=r["conditions"][j];a=c["offset"]
        return np.asarray(f[a:a+c["frames"]],dtype=np.float32),{**r,"condition":c["condition"],"label":UNKNOWN}
