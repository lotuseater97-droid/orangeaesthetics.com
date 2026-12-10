"""Score preserved sequence outputs; no model inference, new audio or V9.
Exact known reference IPA labels from immutable sequence corpus; absent
references are explicitly unscored rather than guessed.
"""
import argparse
import json
import unicodedata
from pathlib import Path
import hashlib
from collections import defaultdict

BASE_SHA="41fbca08b48c1b2d33fa556e1c5572e8aec45611e9b8c79baaf1758df3c70a78"
PCM_SHA={"regression":"8d1f86f1c22de9afb67e8f4c4aecf7a602e87a2a848a1140fde2725037c64099","development":"5635afd4022535ddae2a766ea5fa8e8575980e68516ce0925ceb079d28f684d2"}
def normalized(text):
    return " ".join("".join(c if c.isalnum() else " " for c in unicodedata.normalize("NFKD",text).casefold() if not unicodedata.combining(c)).split())
def edit_distance(ref,hyp):
    # Unit-cost Levenshtein; no forced assignment of an unknown reference.
    row=list(range(len(hyp)+1))
    for i,r in enumerate(ref,1):
        next_row=[i]
        for j,h in enumerate(hyp,1):
            next_row.append(min(row[j]+1,next_row[j-1]+1,row[j-1]+int(r!=h)))
        row=next_row
    return row[-1]
def references(m):
    out={}
    for lang,rows in m["lookup"].items():
        by=defaultdict(set)
        for text,seq in rows.items():by[normalized(text)].add(tuple(seq))
        out[lang]={k:next(iter(v)) for k,v in by.items() if len(v)==1}
    return out
def score(result,cases,m):
    if result.get("synthetic") is not True or result["profile"] not in PCM_SHA or result["pcmSha256"]!=PCM_SHA[result["profile"]] or result["format"] not in ("fp32","int8") or len(result["rows"])!=2*len(cases):raise ValueError("Changed evaluation profile")
    refs=references(m);groups={};detail=[];seen=set()
    for r in result["rows"]:
        i=r["index"];cond=r["condition"]
        if type(i) is not int or not 0<=i<len(cases) or cond not in ("clean","phone12db") or (i,cond) in seen:raise ValueError("Changed evaluation row coverage")
        seen.add((i,cond));c=cases[i]
        if any(r[k]!=c[k] for k in ("lang","negative","expected","context")):raise ValueError("Changed saved case identity")
        hyp=r["phones"]
        if len(hyp)>400 or any(type(v) is not int or not 1<=v<len(m["tokens"]) for v in hyp):raise ValueError("Invalid saved CTC output")
        ref=refs[c["lang"]].get(normalized(c["phrase"]))
        k=c["lang"]+":"+cond+(":negative" if c["negative"] else ":supported")
        g=groups.setdefault(k,{"rows":0,"blank":0,"referenceRows":0,"referenceSymbols":0,"edits":0,"exactPhones":0,"intentCorrect":0,"unknownTop":0,"scoreBelowFloor":0,"marginBelowFloor":0,"accepted":0,"correct":0})
        g["rows"]+=1;g["blank"]+=int(not hyp);g["accepted"]+=int(r["accepted"]);g["correct"]+=int(r["correct"])
        g["unknownTop"]+=int(bool(r["guess"]) and r["guess"][-1]=="__unknown__")
        expected="__unknown__" if c["negative"] else c["expected"]
        g["intentCorrect"]+=int(r["guess"]==[c["lang"],expected])
        g["scoreBelowFloor"]+=int(r["score"] is None or r["score"]<.85)
        g["marginBelowFloor"]+=int(r["margin"] is None or r["margin"]<.20)
        edits=None
        if ref is not None:
            edits=edit_distance(ref,hyp);g["referenceRows"]+=1;g["referenceSymbols"]+=len(ref);g["edits"]+=edits;g["exactPhones"]+=int(edits==0)
        detail.append({"index":i,"lang":c["lang"],"condition":cond,"negative":c["negative"],"phrase":c["phrase"],"referencePhones":list(ref) if ref is not None else None,"predictedPhones":hyp,"edits":edits,"intentCorrect":r["guess"]==[c["lang"],expected],"accepted":r["accepted"]})
    for g in groups.values():g["phoneSymbolErrorRate"]=g["edits"]/g["referenceSymbols"] if g["referenceSymbols"] else None
    return {"synthetic":True,"profile":result["profile"],"format":result["format"],"pcmSha256":result["pcmSha256"],"groups":groups,"rows":detail,"limitation":"Reference coverage is exact unambiguous saved training IPA labels only; not manually transcribed human phones. Raw saved development samples, not controller tasks or V9."}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for name in ("base","results","cases","out"):p.add_argument("--"+name,type=Path,required=True)
    a=p.parse_args();raw=a.base.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=BASE_SHA:raise ValueError("Changed reference corpus")
    m=json.loads(raw);cases=json.loads(a.cases.read_text(encoding="utf8"));a.out.mkdir(parents=True,exist_ok=False)
    for profile in PCM_SHA:
        for fmt in ("fp32","int8"):
            n=profile+"-"+fmt+".json";r=score(json.loads((a.results/n).read_text(encoding="utf8")),cases,m)
            (a.out/n).write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding="utf8")
            print("OA_PHONE_METRICS "+json.dumps({k:v for k,v in r.items() if k!="rows"}),flush=True)
if __name__=="__main__":main()
