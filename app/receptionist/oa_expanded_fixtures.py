"""Select actual held-out native synthetic questions, no new voice generation."""
import argparse,audioop,hashlib,json
from pathlib import Path
from oa_complete_corpus import CompleteCorpus
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("phrase","plan","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();c=CompleteCorpus(a.phrase,a.plan);a.out.mkdir(parents=True,exist_ok=False);rows=[]
    for lang in ("en","es"):
        selected=[]
        for split in ("dev_source","dev_phrase"):
            pool=[loc for loc in c.question[(lang,split)] if c.qexample(loc)[1]["condition"]=="clean"]
            def category(loc):
                labels=c.qexample(loc)[1]["labels"]
                return "negative" if "unknown" in labels else "handoff" if any(k in labels for k in ("clinical","emergency","human")) else "multi" if len(labels)>1 else "single"
            for group,limit in (("single",4),("multi",3),("negative",3),("handoff",2)):
                eligible=[loc for loc in pool if category(loc)==group]
                # Deterministic preselection from immutable native IDs,
                # never model outputs or recognition-success examples.
                eligible.sort(key=lambda loc:hashlib.sha256(("oa-expanded-v1:"+c.qexample(loc)[1]["nativeSha256"]).encode()).hexdigest())
                selected.extend((loc,split,group) for loc in eligible[:limit])
        for loc,split,group in selected:
            k,j,_=loc;_,r=c.qexample(loc);path=c.shards[k][-1]/"native.pcm"
            with path.open("rb") as f:f.seek(r["nativeOffset"]);raw=f.read(r["nativeBytes"])
            if hashlib.sha256(raw).hexdigest()!=r["nativeSha256"]:raise ValueError("Changed actual native recording")
            pcm=audioop.ratecv(raw,2,1,r["nativeRate"],8000,None)[0]
            if not 0<len(pcm)<=128000 or len(pcm)%2:raise ValueError("Invalid bounded question PCM")
            name=str(len(rows))+".pcm";(a.out/name).write_bytes(pcm)
            rows.append({"lang":lang,"split":split,"category":group,"phones":r["phones"],"text":r["text"],"labels":r["labels"],"voice":r["voice"],"sourceNativeSha256":r["nativeSha256"],"sha256":hashlib.sha256(pcm).hexdigest(),"file":name,"rate":8000})
    (a.out/"manifest.json").write_text(json.dumps({"synthetic":True,"corpusSha256":c.sha,"selection":"predeclared native SHA order by language, split and task category","rows":rows},ensure_ascii=False),encoding="utf8")
    print("OA_EXPANDED_FIXTURES "+json.dumps({"rows":len(rows),"source":"native heldout task-source synthetic recordings"}))
if __name__=="__main__":main()
