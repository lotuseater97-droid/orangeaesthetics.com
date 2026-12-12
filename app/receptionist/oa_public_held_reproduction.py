"""Evaluation-only reconstruction of the exact retained validation features.
No train or official test audio decoded. No optimization or threshold selection.
"""
import hashlib,io,json
from collections import defaultdict
from oa_human_corpus import np,LANGS,ids,need,textnorm,symbols,download,transcript_column,public_features,telephone,canonical_hash,digest
from oa_public_selected_corpus import PILOT_CORPUS,PILOT_SOURCE,derived_record,verify_derived_report
from oa_public_feature_store import sha_array

def reproduce_held(pilot,sources,cache,reference,tokens):
    import pyarrow.parquet as pq
    import soundfile as sf
    if digest(pilot/"corpus-manifest.json")!=PILOT_CORPUS or digest(sources)!=PILOT_SOURCE:raise ValueError("Changed pilot pin")
    orig=json.loads((pilot/"corpus-manifest.json").read_text());cfg=json.loads(sources.read_text())
    ref=json.loads((reference/"old-corpus-manifest.json").read_text());idx=json.loads((reference/"old-index.json").read_text())
    if orig["sources"]!=cfg or digest(reference/"old-corpus-manifest.json")!=idx["corpusManifestSha256"]:raise ValueError("Changed reference")
    verify_derived_report(ref,orig)
    groups={(l,"validation"):[] for l in LANGS}
    wanted=defaultdict(dict)
    for old,new in zip(orig["records"],ref["records"]):
        if old["part"]=="validation":wanted[old["sourceSha256"]][old["row"]]=(old,new)
    cache.mkdir(parents=True,exist_ok=True);tokenmap={c:i for i,c in enumerate(tokens) if i>=2}
    seen=set()
    for s in cfg["sources"]:
        if s["sha256"] not in wanted:continue
        if s["partition"]!="validation":raise ValueError("Non-validation audio in held replay")
        path=download(s,cache);pf=pq.ParquetFile(path);col=transcript_column(pf,s["lang"]);offset=-1
        selected=wanted[s["sha256"]]
        for batch in pf.iter_batches(batch_size=32,columns=["id","speaker_id",col,"audio"]):
            for row in batch.to_pylist():
                offset+=1
                if offset not in selected:continue
                old,new=selected[offset];lang=s["lang"];t=textnorm(str(row[col]))
                if old["lang"]!=lang or old["id"]!=str(row["id"]) or old["speaker"]!=hashlib.sha256((lang+":"+str(row["speaker_id"])).encode()).hexdigest() or old["textSha256"]!=canonical_hash(t):raise ValueError("Changed held identity")
                x,rate=sf.read(io.BytesIO(row["audio"]["bytes"]),dtype="float32",always_2d=True)
                if x.shape[1]!=1 or len(x)/rate!=old["seconds"]:raise ValueError("Changed held duration")
                raw=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes()
                if hashlib.sha256(raw).hexdigest()!=old["pcmSha256"]:raise ValueError("Changed held PCM")
                f=public_features(raw,rate);y=ids(t);weak=symbols(lang,t);p=[tokenmap[c] for c in weak] if all(c in tokenmap for c in weak) else []
                if f is None:raise ValueError("Missing held feature")
                if p and need(p)>(len(f)+1)//2:p=[]
                seed=int(canonical_hash([lang,old["id"],"phone12db"])[:8],16);tf=public_features(telephone(raw,rate,seed),8000)
                if tf is not None and max(need(y),need(p))>(len(tf)+1)//2:tf=None
                if derived_record(old,f,tf,y,p)!=new:raise ValueError("Held feature differs from exact retained reference")
                groups[(lang,"validation")].append((f,tf,y,p,new));seen.add((s["sha256"],offset))
            if all((s["sha256"],i) in seen for i in selected):break
        path.unlink()
    if seen!={(h,i) for h,rows in wanted.items() for i in rows}:raise ValueError("Incomplete held reproduction")
    return groups
