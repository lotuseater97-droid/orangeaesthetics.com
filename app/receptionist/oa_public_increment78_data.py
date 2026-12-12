"""Exact accepted seventh/eighth English recordings, reconstructed for training only.
The complete acquisition ledger is checked before any selected audio is decoded.
No new counts for augmented, previously counted or rejected source recordings.
"""
import hashlib,io,json,math,re
from collections import Counter,defaultdict
from pathlib import Path
from oa_human_corpus import np,LANGS,ids,need,textnorm,normalized,symbols,download,transcript_column,public_features,telephone,canonical_hash,digest
from oa_public_selected_corpus import PILOT_CORPUS,PILOT_SOURCE
from oa_public_feature_store import Writer,Reader,sha_array
from oa_public_stream_corpus import identity_for
from oa_public_increment6_data import SIXTH
from oa_public_expansion import MINIMUM,TARGET,TOTAL_SPEAKER_CAP,NEW_SPEAKER_CAP

PINS={7:("6c4451f4df326f28e3da6c2e033dd223ed9a6f83712eed3ecd0dee83074cd672","d274910715c14e2181f956a679eed0b6de7c402e5b14432a29356ef5983857cb"),8:("eed6414858e2b55d096d3a639941d4eaba6154d019315411d8e0ec2c4f8a86a9","b1cd0417c7b4aeee6718800101be5cbb9f85249a5e2aa50ce166ee42a9e0e073")}
NAMES={7:("seventh-en-manifest.json","seventh-en-source-manifest.json"),8:("manifest.json","source-manifest.json")}
CHAIN={
 "pilot-corpus-manifest.json":PILOT_CORPUS,
 "prior-increment-manifest.json":"aa5919f82d0199cfd79a98c4270326f7479498b24b3e17be9fb3153f81a09b2a",
 "second-increment-manifest.json":"1ee1b4fc3eda08ce703cdd9fc4dcbb2528292556dcf7e5d8d93349766bc1cc32",
 "third-increment-manifest.json":"0f20c638d55707840cdb8d4727130e518e9f9fc2faeb4e51f995156ba1365566",
 "fourth-increment-manifest.json":"bc39f51a25345f9eb485735671662056372d51bb674a4a3fa07fbc70f1ec6a79",
 "fifth-increment-manifest.json":"12456940e879d26e0211f2c24b553adb1967a18ac3573600a63538335e109c1e",
 "sixth-en-manifest.json":SIXTH["en"][0],"sixth-es-manifest.json":SIXTH["es"][0],
 NAMES[7][0]:PINS[7][0],NAMES[8][0]:PINS[8][0]}
SOURCE_CHAIN={"second-source-manifest.json":"b991215c30c9eef7476073251a1199fc27e676b2457aa6704043489803f0ee03","third-source-manifest.json":"de8f811e909a115df9c5cade7c72c8ac438a01af2a878d36c8de9294a241283c","fourth-source-manifest.json":"0890719cda32468e590c7536c221f07310744bde8e05887ac92b53bfbc2948e8","fifth-source-manifest.json":"628b01ea85d90291221fef7f29cc97c2dd32b016e74814e53296441fb55af735","sixth-en-source-manifest.json":SIXTH["en"][1],"sixth-es-source-manifest.json":SIXTH["es"][1],NAMES[7][1]:PINS[7][1],NAMES[8][1]:PINS[8][1]}
def verify_receipt(root,old,tokens,blocked,increment):
    if increment not in PINS:raise ValueError("Unrecognized increment")
    docs={}
    for name,pin in {**CHAIN,**SOURCE_CHAIN}.items():
        if digest(root/name)!=pin:raise ValueError("Changed accepted acquisition lineage "+name)
        docs[name]=json.loads((root/name).read_text())
    pilot=docs["pilot-corpus-manifest.json"];first=docs["prior-increment-manifest.json"]
    records=[r for name in CHAIN for r in docs[name]["records"]]
    # The pilot may have earlier transcript collisions; never introduce any new ones.
    known=set();texts=set();pcm=set();held={(r["lang"],r["speaker"]) for r in pilot["records"] if r["part"]!="train"};cumulative=Counter();hours=Counter()
    for name in CHAIN:
        recent=Counter()
        for r in docs[name]["records"]:
            l=r["lang"];k=(l,r["id"]);t=(l,r["textSha256"]);sk=(l,r["speaker"])
            if k in known or r["pcmSha256"] in pcm or (name!="pilot-corpus-manifest.json" and t in texts):raise ValueError("Duplicate acquired recording/text")
            if name!="pilot-corpus-manifest.json" and r["part"]!="train":raise ValueError("Held row in accepted increment")
            if r["part"]=="train":
                if sk in held or not 1<=r["seconds"]<=20.5:raise ValueError("Held speaker or invalid duration")
                cumulative[sk]+=r["seconds"];recent[sk]+=r["seconds"];hours[l]+=r["seconds"]/3600
                if cumulative[sk]>TOTAL_SPEAKER_CAP+1e-5 or (name!="pilot-corpus-manifest.json" and recent[sk]>NEW_SPEAKER_CAP+1e-5):raise ValueError("Speaker cap")
            known.add(k);texts.add(t);pcm.add(r["pcmSha256"])
    if not math.isclose(hours["en"],51.99805147569445,rel_tol=1e-10) or not math.isclose(hours["es"],35.481103125000004,rel_tol=1e-10):raise ValueError("Changed acquisition totals")
    rn,sn=NAMES[increment];r,cfg=docs[rn],docs[sn];stats=r["stats"]["en"]
    if r["schema"]!="oa-public-acquisition-language-increment-v"+str(increment) or cfg["schema"]!="oa-approved-public-source-language-increment-v"+str(increment) or r["accepted"] is not True or r["testReserved"] is not True or r["heldAudioDecoded"] is not False or r["sourceManifestSha256"]!=PINS[increment][1] or r["tokenInventorySha256"]!=canonical_hash(tokens) or r["blockedTextSha256"]!=canonical_hash(sorted(blocked[0])) or r["blockedPhoneSha256"]!=canonical_hash(sorted(blocked[1])) or r["blockedTextSha256"]!=first["blockedTextSha256"] or r["blockedPhoneSha256"]!=first["blockedPhoneSha256"]:raise ValueError("Changed safety or exact acquisition lineage")
    if any(x.get("language")!="en" or x.get("canExecute") is not False or x.get("publicHumanASROnly") is not True or x.get("diagnosticOnly") is not True for x in (r,cfg)) or cfg["license"]!="CC-BY-4.0" or cfg["attribution"]!=pilot["sources"]["attribution"] or cfg["officialHeldMetadata"]!=[s for s in pilot["sources"]["sources"] if s["lang"]=="en" and s["partition"]!="train"]:raise ValueError("Changed language, authority or license")
    source_ids=set();paths=set();proof=cfg["sourceProof"]["en"]
    if proof["revisitedPaths"] or proof["repository"]!="openslr/librispeech_asr" or proof["license"]!="CC-BY-4.0":raise ValueError("Unexpected source reuse")
    for s in cfg["sources"]:
        path=s["path"];h=s["sha256"];rev=s["revision"]
        if s["lang"]!="en" or s["partition"]!="train" or s["repository"]!="openslr/librispeech_asr" or s["license"]!="CC-BY-4.0" or s["attribution"]!=cfg["attribution"]["en"] or not re.fullmatch(r"clean/train\.(100|360)/\d+\.parquet",path) or not re.fullmatch(r"[0-9a-f]{64}",h) or not re.fullmatch(r"[0-9a-f]{40}",rev) or rev!=proof["revision"] or s["url"]!="https://huggingface.co/datasets/openslr/librispeech_asr/resolve/"+rev+"/"+path or not 0<s["size"]<=600*1024*1024 or path in paths or h in source_ids:raise ValueError("Invalid source pin")
        paths.add(path);source_ids.add(h)
    if paths!=set(proof["newPaths"]) or any(x["lang"]!="en" or x["part"]!="train" or x["sourceSha256"] not in source_ids for x in r["records"]):raise ValueError("Changed selected sources")
    if len(r["records"])!=stats["newRows"] or len(r["records"])!={7:1447,8:1465}[increment] or len({x["speaker"] for x in r["records"]})!=17 or not math.isclose(sum(x["seconds"] for x in r["records"])/3600,stats["additionalAcquiredHours"],rel_tol=1e-10) or stats["additionalUsedHours"]!=0:raise ValueError("Changed new rows")
    if len(old.groups[("en","train")])!=pilot["selected"]["en:train"]["rows"]:raise ValueError("Changed original training pool")
    return r,pilot,cfg

def reconstruct_78(root,cache,store,old,tokens,blocked,increment):
    import pyarrow.parquet as pq
    import soundfile as sf
    lang="en"
    receipt,pilot,cfg=verify_receipt(root,old,tokens,blocked,increment)
    RECEIPT,SOURCE=PINS[increment]
    identity=identity_for(root/NAMES[increment][1],tokens,blocked)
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
        path.unlink();print("OA_PUBLIC_INCREMENT78_RECONSTRUCT "+json.dumps({"source":s["sha256"],"rows":found}),flush=True)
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
