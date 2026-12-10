"""Prepare own TTS learning targets from exact preserved synthetic native PCM.
No new voice synthesis or regenerated old corpus. Separate source and phrase
holdouts; no voice cloning objective or individual speaker conditioning.
"""
import argparse
import hashlib
import json
import shutil
from pathlib import Path
from oa_voice_math import np,sha,waveform,spec,MELS,BINS,MAX_FRAMES,RATE
from oa_sequence import LANGS,canonical_hash
from oa_sequence_corpus import PLAN,identity,voice_id,read_shard,normalize
BASE_SHA="41fbca08b48c1b2d33fa556e1c5572e8aec45611e9b8c79baaf1758df3c70a78"
SCHEMA="oa-own-spectral-voice-v1"
HOLDOUT={"piper:en_GB-vctk-medium:5","piper:es_ES-sharvard-medium:1"}
def split(lang,phrase,voice):
    held=int(hashlib.sha256((lang+":"+normalize(phrase)).encode()).hexdigest()[:8],16)%7==0
    if voice in HOLDOUT:return "new_source" if held else "excluded"
    return "dev_phrase" if held else "train"
def prepare(root,out):
    mf=root/"manifest.json"
    if sha(mf)!=BASE_SHA:raise ValueError("Wrong exact native source archive")
    m=json.loads(mf.read_text(encoding="utf8"))
    if not m.get("synthetic") or not m.get("complete"):raise ValueError("Incomplete source")
    out.mkdir(parents=True,exist_ok=False);result={"synthetic":True,"complete":False,"schema":SCHEMA,"sourceSha256":BASE_SHA,
        "rate":RATE,"mels":MELS,"bins":BINS,"tokens":m["tokens"],"shards":[],"heldOutSources":sorted(HOLDOUT),"splitRule":"sha256(normalized lang/text) mod 7 == 0, plus excluded source voices"}
    sources={voice_id(n,s):(lang,n,s) for lang,rows in PLAN.items() for n,s in rows if n!="espeak"}
    for r in m["shards"]:
        v=r["identity"]["voice"]
        if v not in sources:continue
        lang,name,sid=sources.pop(v)
        ident=identity(lang,name,sid,m["assets"][name],m["phonePlanSha256"])
        path=root/"shards"/canonical_hash(ident)
        _,meta,verified=read_shard(path,ident,len(m["tokens"]),m["lookup"])
        if r!=verified:raise ValueError("Changed source shard")
        key=canonical_hash(ident);target=out/key;target.mkdir()
        rows=[];mel=[];linear=[];pos=0
        with (path/"native.pcm").open("rb") as f:
            for q in meta:
                if q["condition"]!="clean":continue
                part=split(lang,q["phrase"],v)
                if part=="excluded":continue
                f.seek(q["nativeOffset"]);pcm=f.read(q["nativeBytes"])
                if hashlib.sha256(pcm).hexdigest()!=q["nativeSha256"]:raise ValueError("Changed source PCM")
                x=waveform(pcm,q["nativeRate"]);a,b=spec(x)
                if not 2<=len(a)<=MAX_FRAMES:raise ValueError("Invalid acoustic target")
                rows.append({"lang":lang,"voice":v,"phrase":q["phrase"],"phones":q["phones"],"split":part,
                    "offset":pos,"frames":len(a),"nativeSha256":q["nativeSha256"]})
                mel.append(a.astype(np.float16));linear.append(b.astype(np.float16));pos+=len(a)
        np.save(target/"mel.npy",np.concatenate(mel),allow_pickle=False)
        np.save(target/"linear.npy",np.concatenate(linear),allow_pickle=False)
        (target/"rows.json").write_text(json.dumps(rows,ensure_ascii=False),encoding="utf8")
        result["shards"].append({"key":key,"voice":v,"source":ident,"samples":len(rows),"frames":pos,
            "melSha256":sha(target/"mel.npy"),"linearSha256":sha(target/"linear.npy"),"rowsSha256":sha(target/"rows.json")})
        shutil.copyfile(root/(name+".MODEL_CARD"),out/(name+".MODEL_CARD"))
        print("OA_VOICE_DATA_SHARD "+json.dumps({"voice":v,"samples":len(rows),"splitCounts":{s:sum(q["split"]==s for q in rows) for s in ("train","dev_phrase","new_source")}}),flush=True)
    if sources:raise ValueError("Missing source voices")
    result["complete"]=True
    (out/"manifest.json").write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_VOICE_DATA "+json.dumps({"samples":sum(r["samples"] for r in result["shards"]),"frames":sum(r["frames"] for r in result["shards"]),"sha256":sha(out/"manifest.json")}),flush=True)
class Corpus:
    def __init__(self,root):
        mf=root/"manifest.json";self.sha=sha(mf);self.m=json.loads(mf.read_text(encoding="utf8"));self.root=root
        m=self.m
        if not m.get("complete") or not m.get("synthetic") or m.get("schema")!=SCHEMA or m.get("sourceSha256")!=BASE_SHA or (m["mels"],m["bins"],m["rate"])!=(MELS,BINS,RATE):raise ValueError("Invalid TTS corpus")
        self.tokens=m["tokens"];self.shards=[];self.groups={}
        if not 3<=len(self.tokens)<=512 or len(m["shards"])!=6:raise ValueError("Changed source plan")
        for row in m["shards"]:
            key=row["key"]
            if key!=canonical_hash(row["source"]):raise ValueError("Wrong source identity")
            target=root/key
            for name,k in (("mel.npy","melSha256"),("linear.npy","linearSha256"),("rows.json","rowsSha256")):
                p=target/name
                if p.stat().st_size>180*1024*1024 or sha(p)!=row[k]:raise ValueError("Changed cached target")
            mel=np.load(target/"mel.npy",mmap_mode="r",allow_pickle=False);lin=np.load(target/"linear.npy",mmap_mode="r",allow_pickle=False)
            rows=json.loads((target/"rows.json").read_text(encoding="utf8"))
            if mel.shape!=(row["frames"],MELS) or lin.shape!=(row["frames"],BINS) or mel.dtype!=np.float16 or lin.dtype!=np.float16 or not np.isfinite(mel).all() or not np.isfinite(lin).all():raise ValueError("Invalid spectral feature arrays")
            k=len(self.shards);self.shards.append((mel,lin,rows));offset=0
            for j,r in enumerate(rows):
                if r["voice"]!=row["voice"] or r["lang"] not in LANGS or r["split"]!=split(r["lang"],r["phrase"],r["voice"]) or r["split"]=="excluded" or r["offset"]!=offset or not 2<=r["frames"]<=MAX_FRAMES or not r["phones"] or any(type(t) is not int or not 2<=t<len(self.tokens) for t in r["phones"]):raise ValueError("Invalid source split/target")
                offset+=r["frames"];self.groups.setdefault((r["lang"],r["split"]),[]).append((k,j))
            if offset!=len(mel) or len(rows)!=row["samples"]:raise ValueError("Incomplete target data")
        if set(self.groups)!={(lang,s) for lang in LANGS for s in ("train","dev_phrase","new_source")}:raise ValueError("Missing disjoint training or development groups")
    def example(self,loc):
        k,j=loc;a,b,rows=self.shards[k];r=rows[j];i=r["offset"];n=r["frames"]
        return r,np.asarray(a[i:i+n],dtype=np.float32),np.asarray(b[i:i+n],dtype=np.float32)
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--source",type=Path,required=True);p.add_argument("--out",type=Path,required=True);a=p.parse_args();prepare(a.source,a.out)
