"""Build exact full-question phonetic data and approved response phone plan.
Training-only eSpeak IPA labels from authorized text, never a runtime dependency.
Keep prior phone IDs unchanged; append new symbols for later learned models.
"""
import argparse
import json
import hashlib
import re
import unicodedata
import subprocess
from collections import defaultdict
from pathlib import Path
from oa_phrase_frontend import SCHEMA,canonical_hash,digest,Frontend
BASE_SHA="41fbca08b48c1b2d33fa556e1c5572e8aec45611e9b8c79baaf1758df3c70a78"
V3_SHA="5ddae5c5f1b822c826fa3d437865870e16f8a17b73933d664fb353ad37ed4c9b"
def symbols(lang,text):
    raw=subprocess.check_output(["espeak-ng","-q","--ipa","-v",{"en":"en-us","es":"es-la"}[lang],"--",text],text=True,encoding="utf8",timeout=10)
    s=tuple(c for c in unicodedata.normalize("NFC"," ".join(raw.split())) if unicodedata.category(c)!="Cf")
    if not s:raise ValueError("Empty pronunciation")
    return s
def chunks(lang,text):
    # Preserve exact text including whitespace, decimal punctuation and all
    # words. Prefer sentence/semicolon boundaries, then whitespace.
    parts=re.split(r"(?<=[.!?;])(?=\s)",text)
    result=[]
    for p in parts:
        if not p.strip():
            if not result:raise ValueError("Empty response")
            result[-1][0]+=p;continue
        todo=[p]
        while todo:
            q=todo.pop(0);seq=symbols(lang,q)
            if len(seq)<=150 and len(q.strip())<=105:result.append([q,seq]);continue
            cut=[m.end() for m in re.finditer(r"\s+",q) if 10<m.end()<len(q)-10]
            if not cut:raise ValueError("Response cannot be split without loss")
            i=min(cut,key=lambda k:abs(k-len(q)//2))
            todo=[q[:i],q[i:]]+todo
    if "".join(q[0] for q in result)!=text or not 1<=len(result)<=40:raise ValueError("Changed response text")
    return result
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for name in ("base","language","responses","out"):p.add_argument("--"+name,type=Path,required=True)
    a=p.parse_args()
    if digest(a.base)!=BASE_SHA:raise ValueError("Changed original phone inventory")
    bm=json.loads(a.base.read_text(encoding="utf8"));old=bm["tokens"];known=set(old[2:])
    lm=json.loads((a.language/"manifest.json").read_text(encoding="utf8"))
    rows=json.loads((a.language/"train.json").read_text(encoding="utf8"))
    if lm["synthetic"] is not True or lm["trainSha256"]!=V3_SHA or len(rows)!=8777:raise ValueError("Changed V3 training data")
    # JS JSON.stringify stable field order and no spaces, preserve accents.
    source=[{k:r[k] for k in ("lang","text","labels")} for r in rows]
    raw=json.dumps(source,ensure_ascii=False,separators=(",",":")).encode()
    if hashlib.sha256(raw).hexdigest()!=V3_SHA:raise ValueError("Changed V3 exact text bytes")
    # Deterministic bounded first batch per language/intent family, prioritize
    # distinct complete question text. No development text or V9 loaded.
    groups=defaultdict(list)
    for r in source:
        if r["lang"] not in ("en","es") or not 8<=len(r["text"])<=95:continue
        g="+".join(sorted(r["labels"]));groups[(r["lang"],g)].append(r)
    selected=[]
    for (lang,g),rs in sorted(groups.items()):
        cap=24 if g=="unknown" else (8 if "+" in g else 12)
        rs=sorted(rs,key=lambda r:canonical_hash(r))
        selected.extend(rs[:cap])
    qrows=[];unseen=[];added=set();responses=[];response_rows=json.loads(a.responses.read_text(encoding="utf8"))
    for r in selected:
        s=symbols(r["lang"],r["text"])
        if not 1<=len(s)<=180:raise ValueError("Unbounded selected question")
        missing=set(s)-known
        if missing:unseen.append({"lang":r["lang"],"text":r["text"],"symbols":sorted(missing)})
        added.update(missing);qrows.append({**r,"symbols":s})
    for r in response_rows:
        parts=chunks(r["lang"],r["text"])
        for _,s in parts:added.update(set(s)-known)
        responses.append({**r,"chunks":[{"text":t,"symbols":s} for t,s in parts]})
    tokens=old+sorted(added);index={t:i for i,t in enumerate(tokens)}
    if len(tokens)>512:raise ValueError("Unbounded expanded phone inventory")
    plan=[]
    for q in qrows:plan.append({k:v for k,v in q.items() if k!="symbols"}|{"phones":[index[t] for t in q["symbols"]],"listenerCompatible":all(t in known for t in q["symbols"])})
    for r in responses:
        for c in r["chunks"]:c["phones"]=[index[t] for t in c.pop("symbols")]
    frontend={"tokens":tokens,"listenerTokens":len(old),
              "questions":[{k:v for k,v in r.items() if k!="listenerCompatible"} for r in plan if r["listenerCompatible"]],
              "responses":responses}
    out={"synthetic":True,"schema":SCHEMA,**frontend,"dataSha256":canonical_hash(frontend),"baseSha256":BASE_SHA,"languageTrainingSha256":V3_SHA,
         "sourceVersion":subprocess.check_output(["espeak-ng","--version"],text=True).strip()}
    a.out.mkdir(parents=True,exist_ok=False)
    (a.out/"frontend.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding="utf8")
    (a.out/"questions.json").write_text(json.dumps(plan,ensure_ascii=False,indent=2),encoding="utf8")
    (a.out/"listener-new-symbols.json").write_text(json.dumps(unseen,ensure_ascii=False,indent=2),encoding="utf8")
    f=Frontend(a.out/"frontend.json",digest(a.out/"frontend.json"))
    for r in responses:
        if f.response(r["lang"],r["text"],True)!=tuple(tuple(c["phones"]) for c in r["chunks"]):raise ValueError("Changed response round-trip")
    stats={"questions":len(plan),"listenerCompatible":len(frontend["questions"]),"responses":len(responses),"responseChunks":sum(len(r["chunks"]) for r in responses),
           "originalSymbols":len(old),"newSymbols":sorted(added),"frontendSha256":digest(a.out/"frontend.json"),"questionPlanSha256":digest(a.out/"questions.json")}
    print("OA_PHRASE_PLAN "+json.dumps(stats,ensure_ascii=False),flush=True)
if __name__=="__main__":main()
