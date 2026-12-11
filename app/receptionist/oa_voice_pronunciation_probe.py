"""Frozen own-listener pronunciation diagnostic on matched native/synthesized speech.
The judge is a previously trained imperfect acoustic model. This cannot
establish human intelligibility or naturalness, and does not grant authority.
No training or evaluation selection based on the judge's results.
"""
import argparse,audioop,hashlib,json,time,wave
from pathlib import Path
from collections import defaultdict
from oa_sequence import np,LANGS,features,digest
from oa_exact_replay_model import LengthARListener,torch
from oa_phone_metrics import normalized,edit_distance
from oa_voice_math import sha
from oa_voice_quality_train import Mixed
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
BASE="41fbca08b48c1b2d33fa556e1c5572e8aec45611e9b8c79baaf1758df3c70a78"
WEIGHTS="f3414dadc2dd7fbee6691b7e24e331cb0d55b9f0e2d20fddd57f9ac00429cec4"
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("base","old","phrase","plan","listener","evaluation","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1)
    c=Mixed(Corpus(a.old),CompleteCorpus(a.phrase,a.plan))
    m=json.loads((a.listener/"manifest.json").read_text(encoding="utf8"))
    if m["weightsSha256"]!=WEIGHTS or sha(a.listener/"weights.pt")!=WEIGHTS or m["tokens"]!=c.tokens or digest(a.base/"manifest.json")!=BASE:raise ValueError("Changed frozen judge/data")
    model=LengthARListener(m["tokens"]);model.load_state_dict(torch.load(a.listener/"weights.pt",map_location="cpu",weights_only=True),strict=True);model.eval()
    result=json.loads((a.evaluation/"results.json").read_text(encoding="utf8"))
    if result.get("synthetic") is not True or len(result["rows"])!=1370:raise ValueError("Changed voice evidence")
    refs={}
    def identity(lang,voice,text):return lang,voice,normalized(text)
    for sm in json.loads((a.base/"manifest.json").read_text(encoding="utf8"))["shards"]:
        from oa_sequence import canonical_hash
        path=a.base/"shards"/canonical_hash(sm["identity"])
        for r in json.loads((path/"rows.json").read_text(encoding="utf8")):
            if r["condition"]=="clean":
                refs[("original",*identity(r["lang"],r["voice"],r["phrase"]))]=(path/"native.pcm",r)
    for rows,_,lang,voice,path in c.new.shards:
        for r in rows:
            if r["kind"]=="response":
                refs[("response",*identity(lang,voice,r["text"]))]=(path/"native.pcm",r)
    # Verify identities truly belong to existing voice-held groups.
    held=set()
    for (lang,part),locs in c.old.groups.items():
        if part=="train":continue
        for loc in locs:
            r,_,_=c.old.example(loc);held.add(("original",*identity(lang,r["voice"],r["phrase"])))
    for (lang,part),locs in c.dev.items():
        for loc in locs:
            r,_,_=c.new.rexample(loc);held.add(("response",*identity(lang,r["voice"],r["phrase"])))
    grouped=defaultdict(dict)
    for r in result["rows"]:
        key=(r["group"].split("_")[0],*identity(r["lang"],r["source"],r["text"]))
        if key not in held or key not in refs:raise ValueError("Not exact held native identity")
        grouped[key][r["version"]]=r
    selected=[]
    for lang in LANGS:
        for kind in ("original","response"):
            pool=[k for k in grouped if k[:2]==(kind,lang)]
            pool.sort(key=lambda k:hashlib.sha256(("oa-pronunciation-v1:"+repr(k)).encode()).hexdigest())
            selected.extend(pool[:12])
    if len(selected)!=48:raise ValueError("Incomplete balanced pronunciation sample")
    def decode(pcm,rate,lang,ref):
        start=time.perf_counter()
        f=features(pcm,rate)
        if f is None:return {"eligible":False,"hypothesis":[],"terminated":False,"edits":len(ref),"exact":False,"ms":(time.perf_counter()-start)*1000}
        with torch.no_grad():seq,_,done=model.decode(torch.from_numpy(f[None]),torch.tensor([len(f)]),torch.tensor([LANGS.index(lang)]))
        h=seq[0];return {"eligible":True,"hypothesis":h,"terminated":bool(done[0]),"edits":edit_distance(ref,h),"exact":bool(done[0] and h==ref),"ms":(time.perf_counter()-start)*1000}
    out=[]
    for k in selected:
        kind,lang,voice,text=k;path,r=refs[k];ref=r["phones"]
        with path.open("rb") as f:f.seek(r["nativeOffset"]);native=f.read(r["nativeBytes"])
        if hashlib.sha256(native).hexdigest()!=r["nativeSha256"]:raise ValueError("Changed native target")
        for version in ("native","shared","candidate"):
            if version=="native":pcm,rate=native,r["nativeRate"];wavHash=r["nativeSha256"]
            else:
                row=grouped[k][version];w=a.evaluation/row["wav"]
                if sha(w)!=row["sha256"]:raise ValueError("Changed generated recording")
                with wave.open(str(w),"rb") as f:
                    if (f.getnchannels(),f.getsampwidth(),f.getframerate())!=(1,2,16000):raise ValueError("Invalid voice waveform")
                    pcm,rate=f.readframes(f.getnframes()),f.getframerate()
                wavHash=row["sha256"]
            out.append({"kind":kind,"lang":lang,"voice":voice,"text":text,"version":version,"referencePhones":ref,"audioSha256":wavHash,**decode(pcm,rate,lang,ref)})
    groups={}
    for r in out:
        g=groups.setdefault(":".join(r[k] for k in ("lang","kind","version")),{"rows":0,"eligible":0,"terminated":0,"edits":0,"symbols":0,"exact":0})
        for n,k in (("eligible","eligible"),("terminated","terminated"),("edits","edits"),("exact","exact")):g[n]+=int(r[k])
        g["rows"]+=1;g["symbols"]+=len(r["referencePhones"])
    for g in groups.values():g["phoneErrorRate"]=g["edits"]/g["symbols"]
    a.out.mkdir(parents=True,exist_ok=False)
    data={"synthetic":True,"judgeSha256":WEIGHTS,"groups":groups,"rows":out,"limitation":"Imperfect frozen own acoustic judge, not independent human intelligibility. Native references include phrases or sources seen by the listener. Complete generated utterances evaluated, never truncated to a command."}
    (a.out/"results.json").write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_PRONUNCIATION_DIAGNOSTIC "+json.dumps({"groups":groups,"rows":len(out)}),flush=True)
if __name__=="__main__":main()
