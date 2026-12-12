"""Immutable accepted receipt duration audit and matched original control plan.
Metadata-only: no source audio, held audio, transcript reconstruction, new
acquisition or training. Does not change any already running experiment.
"""
import argparse,hashlib,json,math,statistics
from collections import Counter
from pathlib import Path
PINS={
 "pilot-corpus-manifest.json":"2597de8a8eb5123a190ac9d967d81dcb1eb11929e5f30d45e610349236aa1727",
 "prior-increment-manifest.json":"aa5919f82d0199cfd79a98c4270326f7479498b24b3e17be9fb3153f81a09b2a",
 "second-increment-manifest.json":"1ee1b4fc3eda08ce703cdd9fc4dcbb2528292556dcf7e5d8d93349766bc1cc32",
 "third-increment-manifest.json":"0f20c638d55707840cdb8d4727130e518e9f9fc2faeb4e51f995156ba1365566",
 "fourth-increment-manifest.json":"bc39f51a25345f9eb485735671662056372d51bb674a4a3fa07fbc70f1ec6a79",
 "fifth-increment-manifest.json":"12456940e879d26e0211f2c24b553adb1967a18ac3573600a63538335e109c1e",
 "sixth-en-manifest.json":"c0483c0c10b6907bcb1d6a4db90b92085cd530d5b0fa22f5aaac047f89281416",
 "sixth-es-manifest.json":"150132b1acad1703798f95c4f64c65afabb154c07ecd50f1deefd3af932bc224",
 "seventh-en-manifest.json":"6c4451f4df326f28e3da6c2e033dd223ed9a6f83712eed3ecd0dee83074cd672",
 "manifest.json":"eed6414858e2b55d096d3a639941d4eaba6154d019315411d8e0ec2c4f8a86a9"}
SOURCE_PINS={
 "second-source-manifest.json":"b991215c30c9eef7476073251a1199fc27e676b2457aa6704043489803f0ee03",
 "third-source-manifest.json":"de8f811e909a115df9c5cade7c72c8ac438a01af2a878d36c8de9294a241283c",
 "fourth-source-manifest.json":"0890719cda32468e590c7536c221f07310744bde8e05887ac92b53bfbc2948e8",
 "fifth-source-manifest.json":"628b01ea85d90291221fef7f29cc97c2dd32b016e74814e53296441fb55af735",
 "sixth-en-source-manifest.json":"17ecbf0b35bb2eb9f134fecbeff08baaded94a482a9c6829db7e585550df686b",
 "sixth-es-source-manifest.json":"89e420d6d1464139104e859faa80ee3cf84b8b0edffd37cdae338e2b155c0bf3",
 "seventh-en-source-manifest.json":"d274910715c14e2181f956a679eed0b6de7c402e5b14432a29356ef5983857cb",
 "source-manifest.json":"b1cd0417c7b4aeee6718800101be5cbb9f85249a5e2aa50ce166ee42a9e0e073"}
SPANISH=("6156_4006_000038","11228_10604_000012","9972_12463_000005","10256_10604_000034","2305_1378_000116","6615_11957_000032")
BINS=((1,3),(3,5),(5,10),(10,15),(15,20.500001))
def digest(b):return hashlib.sha256(b).hexdigest()
def load(root,name,pin):
    raw=(root/name).read_bytes()
    if digest(raw)!=pin:raise ValueError("Changed accepted receipt: "+name)
    return json.loads(raw)
def summarize(rows):
    d=[r["seconds"] for r in rows]
    return {"rows":len(d),"sourceScopedSpeakers":len({r["speaker"] for r in rows}),"hours":math.fsum(d)/3600,"minSeconds":min(d),"medianSeconds":statistics.median(d),"maxSeconds":max(d),"durationBins":[{"lowerInclusive":lo,"upperExclusive":hi,"rows":sum(lo<=x<hi for x in d)} for lo,hi in BINS],"under10Seconds":sum(x<10 for x in d)}
def audit(root):
    docs={n:load(root,n,h) for n,h in {**PINS,**SOURCE_PINS}.items()}
    pilot=docs["pilot-corpus-manifest.json"]["records"]
    held={(r["lang"],r["speaker"]) for r in pilot if r["part"]!="train"}
    rows=[];known=set();pcm=set();text=set();speakers=Counter()
    for name in PINS:
        for r in docs[name]["records"]:
            k=(r["lang"],r["id"]);t=(r["lang"],r["textSha256"]);p=r["pcmSha256"]
            if k in known or p in pcm or (name!="pilot-corpus-manifest.json" and t in text):raise ValueError("Duplicate recording or new text")
            known.add(k);pcm.add(p);text.add(t)
            if r["part"]!="train":
                if name!="pilot-corpus-manifest.json":raise ValueError("Held recording in increment")
                continue
            if r["lang"] not in ("en","es") or (r["lang"],r["speaker"]) in held or not 1<=r["seconds"]<=20.5:raise ValueError("Invalid original training identity")
            speakers[r["lang"],r["speaker"]]+=r["seconds"];rows.append(r)
    if max(speakers.values())>3600+1e-5:raise ValueError("Cumulative speaker cap")
    stats={l:summarize([r for r in rows if r["lang"]==l]) for l in ("en","es")}
    if len(rows)!=23388 or stats["en"]["rows"]!=14885 or stats["es"]["rows"]!=8503 or not math.isclose(stats["en"]["hours"],51.99805147569445,rel_tol=1e-10) or not math.isclose(stats["es"]["hours"],35.481103125000004,rel_tol=1e-10):raise ValueError("Changed accepted totals")
    # Same six Spanish controls used by original Conformer, paired with
    # duration-matched English recordings from the exact retained pilot.
    es={r["id"]:r for r in pilot if r["lang"]=="es" and r["part"]=="train"}
    selected=[es[i] for i in SPANISH]
    if len({r["speaker"] for r in selected})!=6:raise ValueError("Changed original controls")
    en=[r for r in pilot if r["lang"]=="en" and r["part"]=="train"]
    used=set();used_text=set();pairs=[]
    fields=("lang","part","id","speaker","seconds","sourceSha256","row","pcmSha256","textSha256")
    for target in selected:
        candidates=[r for r in en if r["speaker"] not in used and r["textSha256"] not in used_text]
        match=min(candidates,key=lambda r:(abs(r["seconds"]-target["seconds"]),r["id"]))
        difference=abs(match["seconds"]-target["seconds"])
        if difference>.10:raise ValueError("No predeclared duration match")
        used.add(match["speaker"]);used_text.add(match["textSha256"])
        pairs.append({"en":{k:match[k] for k in fields},"es":{k:target[k] for k in fields},"absoluteDurationDifference":difference})
    return {"schema":"oa-public-duration-audit-v1","diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"metadataOnly":True,"audioDecoded":False,"newAcceptedHours":0,"newUsedHours":0,"receiptPins":PINS,"sourcePins":SOURCE_PINS,"acceptedOriginalRows":len(rows),"totalAcceptedHours":math.fsum(r["seconds"] for r in rows)/3600,"languages":stats,"matchedLongControlPlan":{"pairs":pairs,"maxPairDifferenceSeconds":max(x["absoluteDurationDifference"] for x in pairs),"trainOnly":True,"sourceScopedSpeakerDiversity":True,"originalSpanishControlPreserved":True,"transcriptWordCountMatched":False},"limitations":"Duration matching alone does not match word counts, lexical complexity or acoustic conditions. No new short Spanish source accepted, no inferred alignment or held training. Source-scoped speaker IDs are not cross-corpus person identities."}
def main():
    p=argparse.ArgumentParser();p.add_argument("--receipts",type=Path,required=True);p.add_argument("--out",type=Path,required=True);a=p.parse_args();r=audit(a.receipts)
    a.out.mkdir(parents=True,exist_ok=False);(a.out/"duration-audit.json").write_text(json.dumps(r,indent=2,allow_nan=False),encoding="utf8")
    print("OA_PUBLIC_DURATION_AUDIT "+json.dumps({"languages":r["languages"],"maxPairDifferenceSeconds":r["matchedLongControlPlan"]["maxPairDifferenceSeconds"],"metadataOnly":True,"newAcceptedHours":0}))
if __name__=="__main__":main()
