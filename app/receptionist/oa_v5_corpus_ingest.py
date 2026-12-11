"""Append exact completed v5 native corpus with explicit held/source exclusions."""
import json
from pathlib import Path
from oa_sequence import np,digest,canonical_hash
from oa_phone_metrics import normalized
from oa_question_expansion_v5 import verify,SCHEMA,PROFILES,FRONT_SHA,V4_SHA,V2_PIN,V3_PIN,V4_PIN,CHALLENGE_PIN
PIN={"en":"1d055123a6981cc7913efa0d555bca3b318f389ac4cedfcda36e7bc1bb93b862","es":"464467bee159c534652afff69c646da47b439f02c91ed1203b316da4e349feeb"}
COUNTS={"en":(1645,5800,5020),"es":(1646,5792,5000)}
def append_v5(c,lang,root,blocked):
    root=Path(root);h=digest(root/"manifest.json");m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if h!=PIN.get(lang) or lang not in PROFILES or m.get("synthetic") is not True or m.get("complete") is not True or m.get("schema")!=SCHEMA or m.get("lang")!=lang or m.get("tokens")!=c.tokens or m.get("frontendSha256")!=FRONT_SHA or m.get("v4TrainSha256")!=V4_SHA or m.get("previousExpansionSha256")!=c.expansionSha[lang] or m.get("v2ExpansionSha256")!=V2_PIN[lang] or m.get("profileErrors") or m.get("v3ExpansionSha256")!=V3_PIN[lang] or m.get("excludedChallengePlanSha256")!=CHALLENGE_PIN[lang] or m.get("v4ExpansionSha256")!=V4_PIN[lang] or m.get("newPhrases")!=316 or m.get("independentlyAuthoredHeld")!=24 or m.get("newAuthoredTraining")!=112:raise ValueError("Unverified complete v5")
    expected={(name+":"+sid if name=="espeak" else f"piper:{name}:{sid}",role) for name,sid,role in PROFILES[lang]}
    actual={(s["identity"]["voice"],s["identity"]["role"]) for s in m["shards"]}
    if expected!=actual or len(m["shards"])!=len(expected) or any(s.get("complete") is not True or s.get("failures")!=0 for s in m["shards"]):raise ValueError("Incomplete v5 source set")
    verify(root,m)
    if m["nativeRows"]!=sum(s["nativeRows"] for s in m["shards"]) or m["conditionRows"]!=sum(s["conditionRows"] for s in m["shards"]):raise ValueError("Incomplete v5 totals")
    plans=json.loads((root/"plan.json").read_text(encoding="utf8"))
    if len(plans)!=m["newPhrases"] or sum(r.get("origin")=="independently-authored-held-v5" for r in plans)!=m["independentlyAuthoredHeld"] or any(r.get("origin")=="independently-authored-held-v5" and r["part"]!="held_phrase" for r in plans):raise ValueError("Changed v5 held-only plan")
    keys=set(c.front.lookup);texts={(l,normalized(text)) for (l,_),matches in c.front.lookup.items() for text,_ in matches}
    forbidden,forbidden_text,forbidden_voice=blocked
    for r in plans:
        k=(lang,tuple(r["phones"]));t=(lang,normalized(r["text"]))
        if r["lang"]!=lang or k in keys or t in texts or k in forbidden or t in forbidden_text:raise ValueError("Prior/v5/challenge overlap")
        keys.add(k);texts.add(t);c.front.lookup[k].add((r["text"],tuple(r["labels"])))
    bytext={p["text"]:p for p in plans}
    if sum(p.get("origin")=="new-authored-train-v5" and p["part"]=="train" for p in plans)!=112:raise ValueError("Changed authored train partition")
    total=0
    for sm in m["shards"]:
        voice=sm["identity"]["voice"]
        if voice in forbidden_voice:raise ValueError("Fresh challenge voice in v5")
        folder=root/"shards"/canonical_hash(sm["identity"])
        f=np.load(folder/"frames.npy",mmap_mode="r",allow_pickle=False);rows=json.loads((folder/"rows.json").read_text(encoding="utf8"))
        planned={p["text"] for p in plans if sm["identity"]["role"]=="train" or p["part"]=="held_phrase"}
        if len(rows)!=len(planned) or {r["text"] for r in rows}!=planned or sm["plannedNative"]!=len(planned):raise ValueError("Incomplete or duplicate v4 planned v5 rows")
        k=len(c.shards);c.shards.append((f,rows))
        for i,row in enumerate(rows):
            if row["lang"]!=lang or row["voice"]!=voice:raise ValueError("Changed v5 row identity")
            p=bytext[row["text"]]
            part=("dev_source" if sm["identity"]["role"]=="source" else "train" if p["part"]=="train" else "dev_phrase")
            if row["part"]!=part or row["phones"]!=p["phones"] or row["labels"]!=p["labels"] or (part=="train" and p.get("origin")=="independently-authored-held-v5"):raise ValueError("Changed exact v5 row partition")
            for j,_ in enumerate(row["conditions"]):c.question.setdefault((lang,"v5",row["part"]),[]).append((1,k,i,j))
            if part=="train":total+=len(row["conditions"])
    if (m["nativeRows"],m["conditionRows"],total)!=COUNTS[lang]:raise ValueError("Changed verified v5 corpus counts")
    c.expansionSha["v5-"+lang]=h;c.sha=canonical_hash({"original":c.old.sha,"expansions":c.expansionSha})
    return h
