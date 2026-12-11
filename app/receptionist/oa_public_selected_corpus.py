"""Re-derive features of exact accepted public recordings, never unused or test audio.
Original feature receipts remain immutable. A different numerical payload is
explicitly versioned and must never be called bitwise pilot replay.
"""
import hashlib,io,json
from collections import defaultdict
from pathlib import Path
from oa_human_corpus import (np,LANGS,CHAR,ALPHABET,ids,need,textnorm,normalized,symbols,download,transcript_column,public_features,telephone,canonical_hash,digest)
from oa_public_feature_store import Writer,Reader,sha_array
from oa_public_stream_corpus import identity_for

PILOT_CORPUS="2597de8a8eb5123a190ac9d967d81dcb1eb11929e5f30d45e610349236aa1727"
PILOT_SOURCE="bd1056795dcb74e9c71e905bf4bab78754b84b47a3acf330f1aaf9a2eef708e6"

def derived_record(original,f,tf,y,p):
    if f is None or not y or bool(p)!=original["weakPhoneAvailable"] or (tf is None)!=(original["telephoneFeatureSha256"] is None):
        raise ValueError("Changed selected target or telephone availability")
    if max(need(y),need(p))>(len(f)+1)//2 or tf is not None and max(need(y),need(p))>(len(tf)+1)//2:
        raise ValueError("Changed CTC alignment")
    a=sha_array(f);b=None if tf is None else sha_array(tf)
    return {**original,"pilotFeatureSha256":original["featureSha256"],"pilotTelephoneFeatureSha256":original["telephoneFeatureSha256"],"featureSha256":a,"telephoneFeatureSha256":b}

def verify_derived_report(derived,original):
    if derived.get("pilotCorpusManifestSha256")!=PILOT_CORPUS or derived.get("featureDerivation")!="same-source-recomputed-v2":
        raise ValueError("Unrecognized re-derived corpus")
    for k,v in original.items():
        if k!="records" and derived.get(k)!=v:raise ValueError("Changed original corpus metadata "+k)
    if len(derived["records"])!=len(original["records"]):raise ValueError("Changed selected corpus row count")
    counts={"clean":0,"telephone":0}
    for new,old in zip(derived["records"],original["records"]):
        r=dict(new)
        clean=r.pop("pilotFeatureSha256");phone=r.pop("pilotTelephoneFeatureSha256")
        if clean!=old["featureSha256"] or phone!=old["telephoneFeatureSha256"]:raise ValueError("Changed original feature receipt")
        counts["clean"]+=int(r["featureSha256"]!=clean)
        counts["telephone"]+=int(r["telephoneFeatureSha256"]!=phone)
        r["featureSha256"]=clean;r["telephoneFeatureSha256"]=phone
        if r!=old:raise ValueError("Changed selected recording/text identity")
    if derived["recomputedHashDifferences"]!=counts:raise ValueError("Changed feature re-derivation accounting")
    return counts

def build_selected(pilot,source_file,cache,store,tokens,blocked):
    import pyarrow.parquet as pq
    import soundfile as sf
    if digest(pilot/"corpus-manifest.json")!=PILOT_CORPUS or digest(source_file)!=PILOT_SOURCE:raise ValueError("Changed exact public pilot lineage")
    report=json.loads((pilot/"corpus-manifest.json").read_text(encoding="utf8"))
    cfg=json.loads(source_file.read_text(encoding="utf8"))
    if report["sources"]!=cfg or report["sourceManifestSha256"]!=PILOT_SOURCE or report.get("testAudioDecoded") is not False or report.get("testReserved") is not True:raise ValueError("Changed verified source or test boundary")
    identity=identity_for(source_file,tokens,blocked)
    identity.update({"selectedPilotManifestSha256":PILOT_CORPUS,"selectedExtractorSha256":digest(Path(__file__))})
    if store.exists():raise ValueError("Store must be reconstructed once in phase 1")
    cache.mkdir(parents=True,exist_ok=True)
    writer=Writer(store,identity,tokens)
    selected=defaultdict(dict)
    for r in report["records"]:
        if r["part"] not in ("train","validation") or r["row"] in selected[r["sourceSha256"]]:raise ValueError("Invalid selected row")
        selected[r["sourceSha256"]][r["row"]]=r
    tokenmap={c:i for i,c in enumerate(tokens) if i>=2}; seen=[];derived=[];differences={"clean":0,"telephone":0}
    for s in cfg["sources"]:
        wanted=selected.get(s["sha256"])
        if not wanted:continue
        if s["partition"]=="test":raise ValueError("Test audio forbidden")
        pf=pq.ParquetFile(download(s,cache));column=transcript_column(pf,s["lang"])
        index=-1;found=0
        for batch in pf.iter_batches(batch_size=32,columns=["id","speaker_id",column,"audio"]):
            for row in batch.to_pylist():
                index+=1
                r=wanted.get(index)
                if r is None:continue
                lang=s["lang"]
                t=textnorm(str(row[column]))
                if r["lang"]!=lang or r["part"]!=s["partition"] or r["id"]!=str(row["id"]) or r["speaker"]!=hashlib.sha256((lang+":"+str(row["speaker_id"])).encode()).hexdigest() or r["textSha256"]!=canonical_hash(t) or (lang,normalized(t)) in blocked[0]:raise ValueError("Selected source identity changed")
                x,rate=sf.read(io.BytesIO(row["audio"]["bytes"]),dtype="float32",always_2d=True)
                if x.shape[1]!=1 or len(x)/rate!=r["seconds"]:raise ValueError("Selected audio duration changed")
                pcm=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes()
                if hashlib.sha256(pcm).hexdigest()!=r["pcmSha256"]:raise ValueError("Selected PCM changed")
                f=public_features(pcm,rate);y=ids(t)
                weak=symbols(lang,t);p=[tokenmap[c] for c in weak] if all(c in tokenmap for c in weak) else []
                if p and (lang,tuple(p)) in blocked[1]:raise ValueError("Selected phonetic challenge overlap")
                if p and need(p)>(len(f)+1)//2:p=[]
                seed=int(canonical_hash([lang,r["id"],"phone12db"])[:8],16)
                tf=public_features(telephone(pcm,rate,seed),8000)
                if tf is not None and max(need(y),need(p))>(len(tf)+1)//2:tf=None
                # Source bytes, complete PCM, duration, transcript and split
                # already matched the exact retained pilot. Feature bytes can
                # differ across numeric runners; keep old hashes and version
                # the new derivation instead of silently accepting a mismatch.
                new=derived_record(r,f,tf,y,p)
                if new["featureSha256"]!=r["featureSha256"]:
                    if sha_array(public_features(pcm,rate))!=new["featureSha256"]:raise ValueError("Nondeterministic local clean extractor")
                    differences["clean"]+=1
                if new["telephoneFeatureSha256"]!=r["telephoneFeatureSha256"]:
                    if tf is None or sha_array(public_features(telephone(pcm,rate,seed),8000))!=new["telephoneFeatureSha256"]:raise ValueError("Nondeterministic local telephone extractor")
                    differences["telephone"]+=1
                writer.groups[(lang,r["part"])].append((f,tf,y,p,new));seen.append(r);derived.append(new);found+=1
            if found==len(wanted):break
        if found!=len(wanted):raise ValueError("Missing selected source row")
        print("OA_PUBLIC_RECONSTRUCT_SOURCE "+json.dumps({"lang":s["lang"],"partition":s["partition"],"source":s["sha256"],"rows":found}),flush=True)
        # Reclaim raw source bytes; sealed derived features remain in this job.
        (cache/(s["sha256"]+".parquet")).unlink()
    if seen!=report["records"]:raise ValueError("Selected corpus ordering changed")
    updated={**report,"records":derived,"pilotCorpusManifestSha256":PILOT_CORPUS,"featureDerivation":"same-source-recomputed-v2","recomputedHashDifferences":differences}
    verify_derived_report(updated,report)
    writer.seal(updated)
    print("OA_PUBLIC_FEATURE_REDERIVATION "+json.dumps({"originalCorpusSha256":PILOT_CORPUS,"newCorpusSha256":digest(store/"corpus-manifest.json"),"differences":differences,"bitwisePilotFeatureReplay":not any(differences.values())}),flush=True)
    return Reader(store,identity,tokens)

def store_identity(source_file,tokens,blocked):
    identity=identity_for(source_file,tokens,blocked)
    identity.update({"selectedPilotManifestSha256":PILOT_CORPUS,"selectedExtractorSha256":digest(Path(__file__))})
    return identity
