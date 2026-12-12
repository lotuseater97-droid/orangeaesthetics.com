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

from oa_public_second_data import FIRST,RECEIPT as SECOND,SOURCE as SECOND_SOURCE
THIRD="0f20c638d55707840cdb8d4727130e518e9f9fc2faeb4e51f995156ba1365566"
THIRD_SOURCE="de8f811e909a115df9c5cade7c72c8ac438a01af2a878d36c8de9294a241283c"
FOURTH="bc39f51a25345f9eb485735671662056372d51bb674a4a3fa07fbc70f1ec6a79"
FOURTH_SOURCE="0890719cda32468e590c7536c221f07310744bde8e05887ac92b53bfbc2948e8"
from oa_public_expansion import MINIMUM,TARGET,TOTAL_SPEAKER_CAP,NEW_SPEAKER_CAP
import re
FIFTH="12456940e879d26e0211f2c24b553adb1967a18ac3573600a63538335e109c1e"
FIFTH_SOURCE="628b01ea85d90291221fef7f29cc97c2dd32b016e74814e53296441fb55af735"
SIXTH={"en":("c0483c0c10b6907bcb1d6a4db90b92085cd530d5b0fa22f5aaac047f89281416","17ecbf0b35bb2eb9f134fecbeff08baaded94a482a9c6829db7e585550df686b"),"es":("150132b1acad1703798f95c4f64c65afabb154c07ecd50f1deefd3af932bc224","89e420d6d1464139104e859faa80ee3cf84b8b0edffd37cdae338e2b155c0bf3")}

def verify_receipt(root,old,tokens,blocked,lang):
    if lang not in SIXTH or (digest(root/"manifest.json"),digest(root/"source-manifest.json"))!=SIXTH[lang]:raise ValueError("Changed independent accepted language receipt")
    # Workflow only downloads from the exact successful acquisition run.
    # Verify the whole transitive receipt chain before reading selected audio.
    r=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    pilot=json.loads((root/"pilot-corpus-manifest.json").read_text(encoding="utf8"))
    first=json.loads((root/"prior-increment-manifest.json").read_text(encoding="utf8"))
    second=json.loads((root/"second-increment-manifest.json").read_text(encoding="utf8"))
    previous=json.loads((root/"second-source-manifest.json").read_text(encoding="utf8"))
    third=json.loads((root/"third-increment-manifest.json").read_text(encoding="utf8"))
    third_cfg=json.loads((root/"third-source-manifest.json").read_text(encoding="utf8"))
    fourth=json.loads((root/"fourth-increment-manifest.json").read_text(encoding="utf8"))
    fourth_cfg=json.loads((root/"fourth-source-manifest.json").read_text(encoding="utf8"))
    fifth=json.loads((root/"fifth-increment-manifest.json").read_text(encoding="utf8"))
    fifth_cfg=json.loads((root/"fifth-source-manifest.json").read_text(encoding="utf8"))
    if digest(root/"fifth-increment-manifest.json")!=FIFTH or digest(root/"fifth-source-manifest.json")!=FIFTH_SOURCE:raise ValueError("Changed exact fifth receipt/source lineage")
    cfg=json.loads((root/"source-manifest.json").read_text(encoding="utf8"))
    if digest(root/"fourth-increment-manifest.json")!=FOURTH or digest(root/"fourth-source-manifest.json")!=FOURTH_SOURCE or digest(root/"third-increment-manifest.json")!=THIRD or digest(root/"third-source-manifest.json")!=THIRD_SOURCE:raise ValueError("Changed exact fourth receipt/source lineage")
    source=digest(root/"source-manifest.json")
    if digest(root/"pilot-corpus-manifest.json")!=PILOT_CORPUS or digest(root/"prior-increment-manifest.json")!=FIRST or digest(root/"second-increment-manifest.json")!=SECOND or digest(root/"second-source-manifest.json")!=SECOND_SOURCE:raise ValueError("Changed immutable acquisition lineage")
    common={"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"pilotCorpusSha256":PILOT_CORPUS,"priorIncrementSha256":FIRST,"secondIncrementSha256":SECOND,"secondSourceManifestSha256":SECOND_SOURCE,"thirdIncrementSha256":THIRD,"thirdSourceManifestSha256":THIRD_SOURCE,"fourthIncrementSha256":FOURTH,"fourthSourceManifestSha256":FOURTH_SOURCE,"fifthIncrementSha256":FIFTH,"fifthSourceManifestSha256":FIFTH_SOURCE,"language":lang}
    if any(r.get(k)!=v for k,v in common.items()) or any(cfg.get(k)!=v for k,v in common.items()) or r.get("schema")!="oa-public-acquisition-language-increment-v6" or cfg.get("schema")!="oa-approved-public-source-language-increment-v6" or r.get("accepted") is not True or r.get("testReserved") is not True or r.get("heldAudioDecoded") is not False or r["sourceManifestSha256"]!=source or cfg["baseSourceManifestSha256"]!=PILOT_SOURCE or cfg["license"]!="CC-BY-4.0" or r["tokenInventorySha256"]!=canonical_hash(tokens) or r["blockedTextSha256"]!=canonical_hash(sorted(blocked[0])) or r["blockedPhoneSha256"]!=canonical_hash(sorted(blocked[1])):raise ValueError("Changed acquisition safety lineage")
    if cfg["attribution"]!=pilot["sources"]["attribution"] or cfg["officialHeldMetadata"]!=[s for s in pilot["sources"]["sources"] if s["lang"]==lang and s["partition"]!="train"]:raise ValueError("Changed approved attribution or held metadata")
    oldsources=pilot["sources"]["sources"]+previous["sources"]+third_cfg["sources"]+fourth_cfg["sources"]+fifth_cfg["sources"]
    oldpins={s["sha256"] for s in oldsources};oldpaths={(s["repository"],s["path"]) for s in oldsources}
    families={"en":("openslr/librispeech_asr",r"clean/train\.(?:100|360)/\d+\.parquet"),"es":("facebook/multilingual_librispeech",r"spanish/train-\d+-of-\d+\.parquet")}
    old_by_path={(x["repository"],x["path"]):x for x in oldsources}
    approved=set();seen_paths=set()
    for s in cfg["sources"]:
        l=s["lang"];repo,pattern=families[l];rev=s["revision"];path=s["path"];pin=s["sha256"];proof=cfg["sourceProof"][l]
        old_pin=old_by_path.get((repo,path))
        is_revisit=path in proof["revisitedPaths"]
        valid_pin=(old_pin is not None and old_pin["sha256"]==pin and old_pin["partition"]=="train" and old_pin["lang"]==l and path not in proof["newPaths"]) if is_revisit else (old_pin is None and pin not in oldpins and path in proof["newPaths"])
        if l!=lang or not valid_pin or (repo,path) in seen_paths or s["partition"]!="train" or s["license"]!="CC-BY-4.0" or s["repository"]!=repo or not re.fullmatch(pattern,path) or not re.fullmatch(r"[0-9a-f]{40}",rev) or not re.fullmatch(r"[0-9a-f]{64}",pin) or s["url"]!="https://huggingface.co/datasets/"+repo+"/resolve/"+rev+"/"+path or not 0<s["size"]<=600*1024*1024 or s["attribution"]!=cfg["attribution"][l] or proof["revision"]!=rev or proof["repository"]!=repo or proof["license"]!="CC-BY-4.0" or (l,pin) in approved:raise ValueError("Unapproved new pinned source")
        approved.add((l,pin));seen_paths.add((repo,path))
    prior=pilot["records"]+first["records"]+second["records"]+third["records"]+fourth["records"]+fifth["records"]
    known={(x["lang"],x["id"]) for x in prior};texts={(x["lang"],x["textSha256"]) for x in prior};pcm={x["pcmSha256"] for x in prior};held={(x["lang"],x["speaker"]) for x in prior if x["part"]!="train"}
    oldtime=Counter();newtime=Counter()
    for x in prior:
        if x["part"]=="train":oldtime[x["lang"],x["speaker"]]+=x["seconds"]
    for x in r["records"]:
        l=x["lang"];k=(l,x["id"]);t=(l,x["textSha256"]);sk=(l,x["speaker"])
        if l!=lang or x["part"]!="train" or (l,x["sourceSha256"]) not in approved or k in known or t in texts or x["pcmSha256"] in pcm or sk in held or not 1<=x["seconds"]<=20.5:raise ValueError("Sixth acquisition overlaps retained or held recordings")
        known.add(k);texts.add(t);pcm.add(x["pcmSha256"]);newtime[sk]+=x["seconds"]
        if oldtime[sk]+newtime[sk]>TOTAL_SPEAKER_CAP+1e-5 or newtime[sk]>NEW_SPEAKER_CAP+1e-5:raise ValueError("Changed cumulative speaker cap")
    for l in (lang,):
        rr=[x for x in r["records"] if x["lang"]==l];s=r["stats"][l];seconds=sum(x["seconds"] for x in rr)
        if not MINIMUM<=seconds<=TARGET+1e-5 or len(rr)!=s["newRows"] or len({x["speaker"] for x in rr})!=s["newSubsetSpeakers"] or len({x["speaker"] for x in rr})<3 or not math.isclose(seconds/3600,s["additionalAcquiredHours"],rel_tol=1e-10) or s["additionalUsedHours"]!=0 or not math.isclose(s["combinedAcquiredHours"],fifth["stats"][l]["combinedAcquiredHours"]+s["additionalAcquiredHours"],rel_tol=1e-10):raise ValueError("Changed distinct sixth-acquisition accounting")
        if len(old.groups[(l,"train")])!=pilot["selected"][l+":train"]["rows"]:raise ValueError("Changed original training pool")
    return r,pilot,cfg

def reconstruct_sixth(root,cache,store,old,tokens,blocked,lang):
    import pyarrow.parquet as pq
    import soundfile as sf
    receipt,pilot,cfg=verify_receipt(root,old,tokens,blocked,lang)
    RECEIPT=digest(root/"manifest.json");SOURCE=digest(root/"source-manifest.json")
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
        path.unlink();print("OA_PUBLIC_INCREMENT6_RECONSTRUCT "+json.dumps({"source":s["sha256"],"rows":found}),flush=True)
    if verified!={(r["sourceSha256"],r["row"]) for r in receipt["records"]}:raise ValueError("Incomplete acquired replay")
    # Reuse exactly the original sealed validation feature payload, never
    # fetch/decode new held recordings. The training pool is increment-only.
    for l in LANGS:
        for row in old.groups[(l,"validation")]:
            writer.groups[(l,"validation")].append(row);records.append(row[4])
    report={**pilot,"sources":{**pilot["sources"],"sources":cfg["sources"]+[s for s in pilot["sources"]["sources"] if s["partition"]!="train"]},"sourceManifestSha256":SOURCE,"records":records,"selected":{":".join(k):v.stats() for k,v in writer.groups.items()},"incrementReceiptSha256":RECEIPT,"parentIndexSha256":identity["parentIndexSha256"],"recomputedHashDifferences":differences,"limitations":"Increment train rows only; exact prior sealed validation rows copied. Original and additional receipts preserved. No test audio, no raw audio publication."}
    writer.seal(report)
    reader=Reader(store,identity,tokens)
    for l in LANGS:
        if len(reader.groups[(l,"train")])!=(receipt["stats"][lang]["newRows"] if l==lang else 0) or [r[4] for r in reader.groups[(l,"validation")]]!=[r[4] for r in old.groups[(l,"validation")]]:raise ValueError("Changed increment/validation count")
    return reader,receipt
