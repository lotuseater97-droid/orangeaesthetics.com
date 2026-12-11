"""Append exact complete v3 native corpus, with unchanged previous splits.
Fresh challenge plans are exclusion-only; no challenge PCM in training."""
import json
from pathlib import Path
from oa_sequence import np,digest,canonical_hash
from oa_phone_metrics import normalized
from oa_question_expansion_v3 import verify,SCHEMA,PROFILES,FRONT_SHA,V4_SHA,V2_PIN
PIN={"es":"7b8832d229793bebdfdedf824ddb6980b02e857230c4a025ebdc2a1d0fcf826f","en":"7372efbb6d78581928839b5d50e97f39ffe83a9dd9d9049539688329f308cc38"}
def challenge_keys(en,es):
    keys=set();texts=set();voices=set()
    for lang,root,voice in (("en",en,"piper:en_US-joe-medium:0"),("es",es,"piper:es_ES-davefx-medium:0")):
        plan=json.loads((root/"plan.json").read_text(encoding="utf8"))
        if len(plan)!=33 or any(r["lang"]!=lang for r in plan):raise ValueError("Changed fixed fresh challenge")
        keys.update((lang,tuple(r["phones"])) for r in plan);texts.update((lang,normalized(r["text"])) for r in plan);voices.add(voice)
    if len(keys)!=66 or len(texts)!=66:raise ValueError("Changed disjoint challenge plan")
    return keys,texts,voices
def append_v3(c,lang,root,blocked):
    root=Path(root);h=digest(root/"manifest.json");m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if h!=PIN.get(lang) or lang not in PROFILES or m.get("synthetic") is not True or m.get("complete") is not True or m.get("schema")!=SCHEMA or m.get("lang")!=lang or m.get("tokens")!=c.tokens or m.get("frontendSha256")!=FRONT_SHA or m.get("v4TrainSha256")!=V4_SHA or m.get("previousExpansionSha256")!=c.expansionSha[lang] or m.get("v2ExpansionSha256")!=V2_PIN[lang] or m.get("profileErrors") or m.get("newPhrases")!=200:raise ValueError("Unverified complete v3")
    expected={(name+":"+sid if name=="espeak" else f"piper:{name}:{sid}",role) for name,sid,role in PROFILES[lang]}
    actual={(s["identity"]["voice"],s["identity"]["role"]) for s in m["shards"]}
    if expected!=actual or len(m["shards"])!=len(expected) or any(s.get("complete") is not True or s.get("failures")!=0 for s in m["shards"]):raise ValueError("Incomplete v3 source set")
    verify(root,m)
    plans=json.loads((root/"plan.json").read_text(encoding="utf8"))
    if len(plans)!=200:raise ValueError("Changed v3 plan count")
    keys=set(c.front.lookup);texts={(l,normalized(text)) for (l,_),matches in c.front.lookup.items() for text,_ in matches}
    forbidden,forbidden_text,forbidden_voice=blocked
    for r in plans:
        k=(lang,tuple(r["phones"]));t=(lang,normalized(r["text"]))
        if r["lang"]!=lang or k in keys or t in texts or k in forbidden or t in forbidden_text:raise ValueError("Prior/v3/challenge overlap")
        keys.add(k);texts.add(t);c.front.lookup[k].add((r["text"],tuple(r["labels"])))
    for sm in m["shards"]:
        voice=sm["identity"]["voice"]
        if voice in forbidden_voice:raise ValueError("Fresh challenge voice in v3")
        folder=root/"shards"/canonical_hash(sm["identity"])
        f=np.load(folder/"frames.npy",mmap_mode="r",allow_pickle=False);rows=json.loads((folder/"rows.json").read_text(encoding="utf8"))
        k=len(c.shards);c.shards.append((f,rows))
        for i,row in enumerate(rows):
            if row["lang"]!=lang or row["voice"]!=voice:raise ValueError("Changed v3 row identity")
            for j,_ in enumerate(row["conditions"]):c.question.setdefault((lang,"v3",row["part"]),[]).append((1,k,i,j))
    c.expansionSha["v3-"+lang]=h;c.sha=canonical_hash({"original":c.old.sha,"expansions":c.expansionSha})
    return h
