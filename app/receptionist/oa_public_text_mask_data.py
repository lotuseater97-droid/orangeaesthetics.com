"""Exact selected public transcript extraction and bounded masked acoustic data.
No test audio, identity inference, external model or new claimed speech hours.
"""
import argparse,hashlib,io,json
from collections import defaultdict
from pathlib import Path
from oa_human_corpus import np,LANGS,ALPHABET,ids,textnorm,download,transcript_column,public_features,canonical_hash,digest
from oa_public_selected_corpus import PILOT_CORPUS,PILOT_SOURCE

def write(p,x):p.write_text(json.dumps(x,ensure_ascii=False,indent=2),encoding="utf8")

def select_masked(records,limit,tag):
    # Fixed balanced source-speaker round-robin; no model or held score.
    pools=defaultdict(list)
    for r in records:pools[r["speaker"]].append(r)
    for v in pools.values():v.sort(key=lambda r:canonical_hash([tag,r["id"],r["sourceSha256"]]))
    keys=sorted(pools,key=lambda s:canonical_hash([tag,s]))
    out=[];seconds=0.
    while any(pools.values()):
        for k in keys:
            if pools[k]:
                r=pools[k].pop()
                if seconds+r["seconds"]<=limit:out.append(r);seconds+=r["seconds"]
    if seconds<limit*.8 or len({r["speaker"] for r in out})<3:raise ValueError("Insufficient bounded masked corpus")
    return out

def extract(pilot,source,cache,out):
    import pyarrow.parquet as pq
    import soundfile as sf
    if digest(pilot/"corpus-manifest.json")!=PILOT_CORPUS or digest(source)!=PILOT_SOURCE:raise ValueError("Changed selected pilot corpus/source")
    original=json.loads((pilot/"corpus-manifest.json").read_text(encoding="utf8"));cfg=json.loads(source.read_text(encoding="utf8"))
    if original["sources"]!=cfg or original["sourceManifestSha256"]!=PILOT_SOURCE or cfg["license"]!="CC-BY-4.0" or original.get("testReserved") is not True or original.get("testAudioDecoded") is not False:raise ValueError("Changed source or reserved test boundary")
    out.mkdir(parents=True,exist_ok=False);cache.mkdir(parents=True,exist_ok=True)
    bysource=defaultdict(dict);bypart=defaultdict(list);selected={}
    for r in original["records"]:
        if r["part"] not in ("train","validation") or r["row"] in bysource[r["sourceSha256"]]:raise ValueError("Invalid selected record")
        bysource[r["sourceSha256"]][r["row"]]=r;bypart[(r["lang"],r["part"])].append(r)
    for (l,p),rs in bypart.items():
        cap=3600 if p=="train" else 360
        for r in select_masked(rs,cap,"oa-masked-v1"):selected[(r["sourceSha256"],r["row"])]=r
    # Selected exact transcript rows only. For masked experiment decode only
    # the preselected audio rows; no labels are supplied to acoustic objective.
    texts=[];seen=[];masked=[];clean={}
    for s in cfg["sources"]:
        wanted=bysource.get(s["sha256"])
        if not wanted:continue
        if s["partition"]=="test":raise ValueError("Reserved test access")
        path=download(s,cache);pf=pq.ParquetFile(path);column=transcript_column(pf,s["lang"])
        rows=pf.read(columns=["id","speaker_id",column]).to_pylist()
        for index,r in sorted(wanted.items()):
            row=rows[index];l=s["lang"];t=textnorm(str(row[column]))
            if r["lang"]!=l or r["part"]!=s["partition"] or r["id"]!=str(row["id"]) or r["speaker"]!=hashlib.sha256((l+":"+str(row["speaker_id"])).encode()).hexdigest() or canonical_hash(t)!=r["textSha256"] or not t or not ids(t):raise ValueError("Changed selected transcript")
            texts.append({"lang":l,"part":r["part"],"id":r["id"],"speaker":r["speaker"],"text":t,"textSha256":r["textSha256"],"sourceSha256":r["sourceSha256"],"row":index})
            seen.append(r)
        chosen={i:r for i,r in wanted.items() if (s["sha256"],i) in selected}
        if chosen:
            index=-1;found=0
            for block in pf.iter_batches(batch_size=32,columns=["id","speaker_id","audio"]):
                for row in block.to_pylist():
                    index+=1;r=chosen.get(index)
                    if r is None:continue
                    x,rate=sf.read(io.BytesIO(row["audio"]["bytes"]),dtype="float32",always_2d=True)
                    if x.shape[1]!=1 or len(x)/rate!=r["seconds"]:raise ValueError("Changed selected audio duration")
                    pcm=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes()
                    if hashlib.sha256(pcm).hexdigest()!=r["pcmSha256"]:raise ValueError("Changed selected PCM")
                    f=public_features(pcm,rate)
                    if f is None or f.ndim!=2 or f.shape[1]!=40 or not np.isfinite(f).all():raise ValueError("Invalid acoustic feature")
                    key="f%06d"%len(masked);clean[key]=f
                    masked.append({"key":key,"record":r,"derivedFeatureSha256":hashlib.sha256(f.tobytes()).hexdigest()});found+=1
                if found==len(chosen):break
            if found!=len(chosen):raise ValueError("Missing selected audio")
        path.unlink()
        print("OA_PUBLIC_TEXT_MASK_SOURCE "+json.dumps({"source":s["sha256"],"lang":s["lang"],"part":s["partition"],"textRows":len(wanted),"maskedRows":len(chosen)}),flush=True)
    if seen!=original["records"] or len(masked)!=len(selected):raise ValueError("Changed original selected order or masked coverage")
    # Speaker and transcript separation independently checked again.
    for l in LANGS:
        tr=[r for r in texts if (r["lang"],r["part"])==(l,"train")];va=[r for r in texts if (r["lang"],r["part"])==(l,"validation")]
        if set(r["speaker"] for r in tr)&set(r["speaker"] for r in va) or set(r["textSha256"] for r in tr)&set(r["textSha256"] for r in va):raise ValueError("Selected text/speaker leakage")
    write(out/"transcripts.json",texts);write(out/"masked-records.json",masked)
    np.savez_compressed(out/"masked-features.npz",**clean)
    (out/"pilot-corpus-manifest.json").write_bytes((pilot/"corpus-manifest.json").read_bytes())
    (out/"source-manifest.json").write_bytes(source.read_bytes())
    counts={}
    for l in LANGS:
        for p in ("train","validation"):
            rr=[r["record"] for r in masked if (r["record"]["lang"],r["record"]["part"])==(l,p)]
            counts[l+":"+p]={"textRows":len(bypart[(l,p)]),"maskedRows":len(rr),"maskedOriginalHours":sum(r["seconds"] for r in rr)/3600,"maskedSpeakers":len({r["speaker"] for r in rr})}
    report={"schema":"oa-public-text-masked-v1","publicHumanASROnly":True,"canExecute":False,"diagnosticOnly":True,"testReserved":True,"newOriginalHours":0,"pilotCorpusSha256":PILOT_CORPUS,"sourceSha256":PILOT_SOURCE,"counts":counts,"files":{n:digest(out/n) for n in ("transcripts.json","masked-records.json","masked-features.npz","pilot-corpus-manifest.json","source-manifest.json")},"limitations":"Selected prior public human recordings only. Text extraction uses selected rows. Masked features are a separately derived numerical payload; original feature receipts retained. No new distinct hours, no raw audio distribution, no test audio read."}
    write(out/"manifest.json",report);print("OA_PUBLIC_TEXT_MASK_DATA "+json.dumps(report),flush=True)

def load(root):
    m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if m.get("schema")!="oa-public-text-masked-v1" or m.get("pilotCorpusSha256")!=PILOT_CORPUS or m.get("sourceSha256")!=PILOT_SOURCE or m.get("testReserved") is not True or m.get("canExecute") is not False:raise ValueError("Changed selected text/masked lineage")
    for n in ("transcripts.json","masked-records.json","masked-features.npz","pilot-corpus-manifest.json","source-manifest.json"):
        if digest(root/n)!=m["files"][n]:raise ValueError("Changed text/masked payload")
    if digest(root/"pilot-corpus-manifest.json")!=PILOT_CORPUS or digest(root/"source-manifest.json")!=PILOT_SOURCE:raise ValueError("Changed original corpus")
    return m

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("pilot","source","cache","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();extract(a.pilot,a.source,a.cache,a.out)
