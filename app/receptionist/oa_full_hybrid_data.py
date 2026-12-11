"""Ingest only complete, immutable v2 profiles alongside the frozen v1 corpus."""
import json
from pathlib import Path
from oa_sequence import np,digest,canonical_hash
from oa_phone_metrics import normalized
from oa_question_expansion_v2 import verify,SCHEMA,PROFILES,FRONT_SHA,V4_SHA
EN_SHA="f2a75cca5e8bd86db360f3f0d6e3fd65c2411e375499ab2089aa667d2a35f59a"
ES_PLAN="87fa8d5b28a180c19b9126927d61944566d30eddd94551d5dd99bee5f96b56f0"
ES_PARTIAL="d74b9a03af71c8c8dda82046f5c0c7206b6ae77c6a982b8f2256836855cada1f"
def append_v2(c,lang,root):
    root=Path(root)
    m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    h=digest(root/"manifest.json")
    if lang not in PROFILES or m.get("synthetic") is not True or m.get("complete") is not True or m.get("schema")!=SCHEMA or m.get("lang")!=lang or m.get("tokens")!=c.tokens or m.get("frontendSha256")!=FRONT_SHA or m.get("v4TrainSha256")!=V4_SHA or m.get("previousExpansionSha256")!=c.expansionSha[lang] or m.get("profileErrors") or m.get("newPhrases")!=320:
        raise ValueError("Unverified v2 expansion")
    if lang=="en" and h!=EN_SHA:raise ValueError("Changed exact completed EN expansion")
    if lang=="es" and (m.get("recoveredFromManifestSha256")!=ES_PARTIAL or m.get("planSha256")!=ES_PLAN):raise ValueError("Changed ES recovery lineage")
    expected={("kokoro:"+sid if name=="kokoro" else f"piper:{name}:{sid}",role) for name,sid,role in PROFILES[lang]}
    actual={(s["identity"]["voice"],s["identity"]["role"]) for s in m["shards"]}
    if actual!=expected or len(m["shards"])!=len(expected) or any(s.get("complete") is not True or s.get("failures")!=0 for s in m["shards"]):
        raise ValueError("Incomplete v2 profile set")
    verify(root,m)
    plans=json.loads((root/"plan.json").read_text(encoding="utf8"))
    if len(plans)!=320:raise ValueError("Changed v2 phrase count")
    keys=set(c.front.lookup)
    texts={(l,normalized(text)) for (l,_),matches in c.front.lookup.items() for text,_ in matches}
    for r in plans:
        k=(lang,tuple(r["phones"]));t=(lang,normalized(r["text"]))
        if r["lang"]!=lang or k in keys or t in texts:raise ValueError("Prior/v2 phrase leakage")
        keys.add(k);texts.add(t)
        c.front.lookup[k].add((r["text"],tuple(r["labels"])))
    for sm in m["shards"]:
        folder=root/"shards"/canonical_hash(sm["identity"])
        f=np.load(folder/"frames.npy",mmap_mode="r",allow_pickle=False)
        rows=json.loads((folder/"rows.json").read_text(encoding="utf8"))
        k=len(c.shards);c.shards.append((f,rows))
        for i,row in enumerate(rows):
            if row["lang"]!=lang or row["voice"]!=sm["identity"]["voice"]:raise ValueError("Wrong v2 row source")
            for j,_ in enumerate(row["conditions"]):
                c.question.setdefault((lang,"v2",row["part"]),[]).append((1,k,i,j))
    c.expansionSha["v2-"+lang]=h
    c.sha=canonical_hash({"original":c.old.sha,"expansions":c.expansionSha})
    return h
