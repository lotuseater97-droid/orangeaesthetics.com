"""Reconstruct only exact acquired additional human recordings.
Keep original pilot and held features separately sealed and immutable.
"""
import hashlib,io,json,math
from collections import Counter,defaultdict
from pathlib import Path
from oa_human_corpus import np,LANGS,ids,need,textnorm,normalized,symbols,download,transcript_column,public_features,telephone,canonical_hash,digest
from oa_public_selected_corpus import PILOT_CORPUS,PILOT_SOURCE
from oa_public_feature_store import Writer,Reader,sha_array
from oa_public_stream_corpus import identity_for

FIRST="aa5919f82d0199cfd79a98c4270326f7479498b24b3e17be9fb3153f81a09b2a"
RECEIPT="1ee1b4fc3eda08ce703cdd9fc4dcbb2528292556dcf7e5d8d93349766bc1cc32"
SOURCE="b991215c30c9eef7476073251a1199fc27e676b2457aa6704043489803f0ee03"

def verify_receipt(root,old,tokens,blocked):
    if digest(root/"manifest.json")!=RECEIPT or digest(root/"source-manifest.json")!=SOURCE or digest(root/"pilot-corpus-manifest.json")!=PILOT_CORPUS or digest(root/"prior-increment-manifest.json")!=FIRST:raise ValueError("Changed exact second acquisition receipt")
    r=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    pilot=json.loads((root/"pilot-corpus-manifest.json").read_text(encoding="utf8"))
    first=json.loads((root/"prior-increment-manifest.json").read_text(encoding="utf8"))
    cfg=json.loads((root/"source-manifest.json").read_text(encoding="utf8"))
    if r.get("schema")!="oa-public-acquisition-increment-v2" or r.get("canExecute") is not False or r.get("testReserved") is not True or r.get("heldAudioDecoded") is not False or r["sourceManifestSha256"]!=SOURCE or r["pilotCorpusSha256"]!=PILOT_CORPUS or r["priorIncrementSha256"]!=FIRST or r["tokenInventorySha256"]!=canonical_hash(tokens) or r["blockedTextSha256"]!=canonical_hash(sorted(blocked[0])) or r["blockedPhoneSha256"]!=canonical_hash(sorted(blocked[1])):raise ValueError("Changed acquisition safety lineage")
    if cfg["schema"]!="oa-approved-public-source-increment-v2" or cfg["license"]!="CC-BY-4.0" or cfg["baseSourceManifestSha256"]!=PILOT_SOURCE or cfg["priorIncrementSha256"]!=FIRST or cfg["attribution"]!=pilot["sources"]["attribution"] or cfg["officialHeldMetadata"]!=[s for s in pilot["sources"]["sources"] if s["partition"]!="train"]:raise ValueError("Changed exact source rights or held metadata")
    for s in cfg["sources"]:
        if s["partition"]!="train" or s["license"]!="CC-BY-4.0" or s["repository"] not in ("openslr/librispeech_asr","facebook/multilingual_librispeech") or len(s["revision"])!=40 or "/resolve/"+s["revision"]+"/" not in s["url"]:raise ValueError("Unapproved pinned corpus")
    prior=pilot["records"]+first["records"]
    known={(x["lang"],x["id"]) for x in prior};texts={(x["lang"],x["textSha256"]) for x in prior};pcm={x["pcmSha256"] for x in prior};held={(x["lang"],x["speaker"]) for x in prior if x["part"]!="train"}
    oldtime=Counter();newtime=Counter()
    for x in prior:
        if x["part"]=="train":oldtime[x["lang"],x["speaker"]]+=x["seconds"]
    approved={(s["lang"],s["sha256"]) for s in cfg["sources"]}
    for x in r["records"]:
        l=x["lang"];k=(l,x["id"]);t=(l,x["textSha256"]);sk=(l,x["speaker"])
        if x["part"]!="train" or (l,x["sourceSha256"]) not in approved or k in known or t in texts or x["pcmSha256"] in pcm or sk in held:raise ValueError("Second acquisition overlaps retained or held recordings")
        known.add(k);texts.add(t);pcm.add(x["pcmSha256"]);newtime[sk]+=x["seconds"]
        if oldtime[sk]+newtime[sk]>3600.00001 or newtime[sk]>1200.00001:raise ValueError("Changed cumulative speaker cap")
    for l in LANGS:
        rr=[x for x in r["records"] if x["lang"]==l];s=r["stats"][l]
        if len(rr)!=s["newRows"] or len({x["speaker"] for x in rr})!=s["newSubsetSpeakers"] or not math.isclose(sum(x["seconds"] for x in rr)/3600,s["additionalAcquiredHours"],rel_tol=1e-10) or s["additionalUsedHours"]!=0 or not math.isclose(s["combinedAcquiredHours"],first["stats"][l]["combinedAcquiredHours"]+s["additionalAcquiredHours"],rel_tol=1e-10):raise ValueError("Changed distinct second-acquisition accounting")
        if len(old.groups[(l,"train")])!=pilot["selected"][l+":train"]["rows"]:raise ValueError("Changed original training pool")
    return r,pilot,cfg

def reconstruct_second(root,cache,store,old,tokens,blocked):
    import pyarrow.parquet as pq
    import soundfile as sf
    receipt,pilot,cfg=verify_receipt(root,old,tokens,blocked)
    identity=identity_for(root/"source-manifest.json",tokens,blocked)
    identity.update({"incrementReceiptSha256":RECEIPT,"parentIndexSha256":digest(old.root/"index.json"),"incrementExtractorSha256":digest(Path(__file__))})
    writer=Writer(store,identity,tokens);cache.mkdir(parents=True,exist_ok=True)
    bysource=defaultdict(dict);records=[];verified=set();differences={"clean":0,"telephone":0}
    for r in receipt["records"]:
        if r["row"] in bysource[r["sourceSha256"]]:raise ValueError("Duplicate source row")
        bysource[r["sourceSha256"]][r["row"]]=r
    tokenmap={c:i for i,c in enumerate(tokens) if i>=2}
    for s in cfg["sources"]:
        wanted=bysource.get(s["sha256"])
        if not wanted:continue
        if s["partition"]!="train":raise ValueError("Held raw audio forbidden in increment")
        path=download(s,cache)
        if path.stat().st_size!=s["size"]:raise ValueError("Changed pinned source length")
        pf=pq.ParquetFile(path);col=transcript_column(pf,s["lang"])
        index=-1;found=0
        for batch in pf.iter_batches(batch_size=32,columns=["id","speaker_id",col,"audio"]):
            for row in batch.to_pylist():
                index+=1;r=wanted.get(index)
                if r is None:continue
                l=s["lang"];t=textnorm(str(row[col]));speaker=hashlib.sha256((l+":"+str(row["speaker_id"])).encode()).hexdigest()
                if r["lang"]!=l or r["id"]!=str(row["id"]) or r["speaker"]!=speaker or r["textSha256"]!=canonical_hash(t) or (l,normalized(t)) in blocked[0]:raise ValueError("Changed acquired transcript identity")
                x,rate=sf.read(io.BytesIO(row["audio"]["bytes"]),dtype="float32",always_2d=True)
                if x.shape[1]!=1 or len(x)/rate!=r["seconds"]:raise ValueError("Changed acquired duration")
                raw=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes()
                if hashlib.sha256(raw).hexdigest()!=r["pcmSha256"]:raise ValueError("Changed acquired PCM")
                f=public_features(raw,rate);y=ids(t)
                if f is None or not y or need(y)>(len(f)+1)//2:raise ValueError("Changed acquired alignment")
                weak=symbols(l,t);p=[tokenmap[c] for c in weak] if all(c in tokenmap for c in weak) else []
                if p and (l,tuple(p)) in blocked[1]:raise ValueError("Held phone overlap")
                if p and need(p)>(len(f)+1)//2:p=[]
                seed=int(canonical_hash([l,r["id"],"phone12db"])[:8],16)
                tf=public_features(telephone(raw,rate,seed),8000)
                if tf is not None and max(need(y),need(p))>(len(tf)+1)//2:tf=None
                if bool(p)!=r["weakPhoneAvailable"] or (tf is None)!=(r["telephoneFeatureSha256"] is None):raise ValueError("Changed acquired targets")
                c=sha_array(f);ph=None if tf is None else sha_array(tf)
                if c!=r["featureSha256"]:
                    if sha_array(public_features(raw,rate))!=c:raise ValueError("Nondeterministic clean rederivation")
                    differences["clean"]+=1
                if ph!=r["telephoneFeatureSha256"]:
                    if tf is None or sha_array(public_features(telephone(raw,rate,seed),8000))!=ph:raise ValueError("Nondeterministic telephone rederivation")
                    differences["telephone"]+=1
                rec={**r,"acquisitionFeatureSha256":r["featureSha256"],"acquisitionTelephoneFeatureSha256":r["telephoneFeatureSha256"],"featureSha256":c,"telephoneFeatureSha256":ph}
                writer.groups[(l,"train")].append((f,tf,y,p,rec));records.append(rec);verified.add((r["sourceSha256"],r["row"]));found+=1
                if found==len(wanted):break
            if found==len(wanted):break
        if found!=len(wanted):raise ValueError("Missing acquired selected rows")
        path.unlink();print("OA_PUBLIC_SECOND_RECONSTRUCT "+json.dumps({"source":s["sha256"],"rows":found}),flush=True)
    if verified!={(r["sourceSha256"],r["row"]) for r in receipt["records"]}:raise ValueError("Incomplete acquired replay")
    # Reuse exactly the original sealed validation feature payload, never
    # fetch/decode new held recordings. The training pool is increment-only.
    for l in LANGS:
        for row in old.groups[(l,"validation")]:
            writer.groups[(l,"validation")].append(row);records.append(row[4])
    report={**pilot,"sources":{**pilot["sources"],"sources":cfg["sources"]+cfg["officialHeldMetadata"]},"sourceManifestSha256":SOURCE,"records":records,"selected":{":".join(k):v.stats() for k,v in writer.groups.items()},"incrementReceiptSha256":RECEIPT,"parentIndexSha256":identity["parentIndexSha256"],"recomputedHashDifferences":differences,"limitations":"Increment train rows only; exact prior sealed validation rows copied. Original and additional receipts preserved. No test audio, no raw audio publication."}
    writer.seal(report)
    reader=Reader(store,identity,tokens)
    for l in LANGS:
        if len(reader.groups[(l,"train")])!=receipt["stats"][l]["newRows"] or [r[4] for r in reader.groups[(l,"validation")]]!=[r[4] for r in old.groups[(l,"validation")]]:raise ValueError("Changed increment/validation count")
    return reader,receipt
