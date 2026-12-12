"""Acquire original Spanish parliamentary training speech, never pretrained weights.
Preserve immutable prior receipt lineage and existing exclusions. VoxPopuli data
is separately licensed; only public gold-transcribed Spanish training audio is decoded.
"""
import argparse,hashlib,io,json,math,re,unicodedata,urllib.request,urllib.parse
from collections import Counter,defaultdict
from pathlib import Path
from oa_human_corpus import np,LANGS,CHAR,MAX_PUBLIC_SECONDS,canonical_hash,digest,download,transcript_column,textnorm,ids,normalized,symbols,need,verify_partitions,public_features,telephone,prior_exclusions
from oa_public_selected_corpus import PILOT_CORPUS,PILOT_SOURCE
from oa_public_expanded_data import RECEIPT
from oa_public_second_data import RECEIPT as SECOND_RECEIPT,SOURCE as SECOND_SOURCE
THIRD_RECEIPT="0f20c638d55707840cdb8d4727130e518e9f9fc2faeb4e51f995156ba1365566"
THIRD_SOURCE="de8f811e909a115df9c5cade7c72c8ac438a01af2a878d36c8de9294a241283c"
FOURTH_RECEIPT="bc39f51a25345f9eb485735671662056372d51bb674a4a3fa07fbc70f1ec6a79"
FOURTH_SOURCE="0890719cda32468e590c7536c221f07310744bde8e05887ac92b53bfbc2948e8"
FIFTH_RECEIPT="12456940e879d26e0211f2c24b553adb1967a18ac3573600a63538335e109c1e"
FIFTH_SOURCE="628b01ea85d90291221fef7f29cc97c2dd32b016e74814e53296441fb55af735"
from oa_public_increment6_data import SIXTH
from oa_public_expansion import prior_inventory,allowed_duration,TARGET,MINIMUM,TOTAL_SPEAKER_CAP,NEW_SPEAKER_CAP
from oa_human_asr_train import load_base,GUIDED,CHALLENGE_PIN,V4_PIN,V5_PIN,write

REPO="facebook/voxpopuli"
LICENSE="CC0-1.0"
LICENSE_URL="https://github.com/facebookresearch/voxpopuli#license"
SOURCE_URL="https://multimedia.europarl.europa.eu/"
SHA=re.compile(r"^[0-9a-f]{64}$")
REV=re.compile(r"^[0-9a-f]{40}$")

def read_url(url,limit=8*1024*1024):
    req=urllib.request.Request(url,headers={"User-Agent":"oa-public-source-pin/1"})
    with urllib.request.urlopen(req,timeout=60) as f:raw=f.read(limit+1)
    if len(raw)>limit:raise ValueError("Unbounded source evidence")
    return raw

def discover_vox(out):
    raw=read_url("https://huggingface.co/api/datasets/"+REPO+"?blobs=true")
    meta=json.loads(raw);rev=meta.get("sha","")
    licenses=meta.get("cardData",{}).get("license")
    licenses=[licenses] if isinstance(licenses,str) else licenses
    if meta.get("id")!=REPO or meta.get("private") is not False or meta.get("gated") not in (None,False) or not REV.fullmatch(rev) or not isinstance(licenses,list) or "cc0-1.0" not in licenses or set(licenses)-{"cc0-1.0","other"}:raise ValueError("Unverified VoxPopuli source license/revision")
    card=read_url("https://huggingface.co/datasets/"+REPO+"/raw/"+rev+"/README.md")
    if b"cc0-1.0" not in card.lower() or b"european parliament" not in card.lower():raise ValueError("Missing pinned data license or attribution")
    (out/"voxpopuli-repository-metadata.json").write_bytes(raw);(out/"voxpopuli-dataset-card.md").write_bytes(card)
    paths=[]
    for f in meta["siblings"]:
        path=f["rfilename"];m=re.fullmatch(r"es/(train|validation|test)-\d+-of-\d+\.parquet",path)
        if not m:continue
        lf=f.get("lfs",{});h=lf.get("sha256","");size=lf.get("size",0)
        if not SHA.fullmatch(h) or type(size) is not int or not 0<size<=4*1024**3:raise ValueError("Missing published SHA256 or bounded file size")
        paths.append({"lang":"es","partition":m.group(1),"repository":REPO,"path":path,"revision":rev,"url":"https://huggingface.co/datasets/"+REPO+"/resolve/"+rev+"/"+path,"sha256":h,"size":size,"license":LICENSE,"licenseSource":LICENSE_URL,"attribution":"VoxPopuli, Wang et al. 2021; European Parliament event recordings, 2009-2020; "+SOURCE_URL})
    if any(not any(s["partition"]==p for s in paths) for p in ("train","validation","test")) or len({s["path"] for s in paths})!=len(paths) or len({s["sha256"] for s in paths})!=len(paths):raise ValueError("Incomplete or duplicate official VoxPopuli split pins")
    return sorted(paths,key=lambda s:s["path"]),{"revision":rev,"metadataSha256":hashlib.sha256(raw).hexdigest(),"cardSha256":hashlib.sha256(card).hexdigest(),"license":LICENSE,"licenseSource":LICENSE_URL,"sourceAttribution":SOURCE_URL,"rightsLimit":"Only original public corpus speech for ASR; no models, software, speaker identity inference, raw audio redistribution or endorsement. Other/third-party rights are not waived."}

def vox_identity(row):
    aid=row.get("audio_id");speaker=row.get("speaker_id");t=row.get("normalized_text")
    if not isinstance(aid,str) or not aid or not isinstance(speaker,str) or not speaker.strip() or speaker.strip().lower() in ("none","unknown","-1") or not isinstance(t,str) or not t.strip():return None
    return "voxpopuli:"+aid,hashlib.sha256(("es:voxpopuli:"+speaker).encode()).hexdigest(),t

def acquire(a,tokens,blocked):
    import pyarrow.parquet as pq
    import soundfile as sf
    if digest(a.sources)!=PILOT_SOURCE or digest(a.pilot/"corpus-manifest.json")!=PILOT_CORPUS or digest(a.first_increment/"manifest.json")!=RECEIPT or digest(a.second_increment/"manifest.json")!=SECOND_RECEIPT or digest(a.second_increment/"source-manifest.json")!=SECOND_SOURCE or digest(a.third_increment/"manifest.json")!=THIRD_RECEIPT or digest(a.third_increment/"source-manifest.json")!=THIRD_SOURCE or digest(a.fourth_increment/"manifest.json")!=FOURTH_RECEIPT or digest(a.fourth_increment/"source-manifest.json")!=FOURTH_SOURCE or digest(a.fifth_increment/"manifest.json")!=FIFTH_RECEIPT or digest(a.fifth_increment/"source-manifest.json")!=FIFTH_SOURCE:raise ValueError("Changed original acquisition lineage")
    old=json.loads((a.pilot/"corpus-manifest.json").read_text());first=json.loads((a.first_increment/"manifest.json").read_text());cfg=json.loads(a.sources.read_text())
    if old["sources"]!=cfg or cfg["license"]!="CC-BY-4.0" or first["pilotCorpusSha256"]!=PILOT_CORPUS or first["sourceManifestSha256"]!=PILOT_SOURCE or first["testReserved"] is not True or first["canExecute"] is not False or first["tokenInventorySha256"]!=canonical_hash(tokens) or first["blockedTextSha256"]!=canonical_hash(sorted(blocked[0])) or first["blockedPhoneSha256"]!=canonical_hash(sorted(blocked[1])):raise ValueError("Changed retained exclusion set")
    second=json.loads((a.second_increment/"manifest.json").read_text());source2=json.loads((a.second_increment/"source-manifest.json").read_text())
    if second["schema"]!="oa-public-acquisition-increment-v2" or second["sourceManifestSha256"]!=SECOND_SOURCE or second["priorIncrementSha256"]!=RECEIPT or second["canExecute"] is not False or second["testReserved"] is not True or second["heldAudioDecoded"] is not False or second["tokenInventorySha256"]!=canonical_hash(tokens) or second["blockedTextSha256"]!=first["blockedTextSha256"] or second["blockedPhoneSha256"]!=first["blockedPhoneSha256"] or source2["license"]!="CC-BY-4.0" or source2["attribution"]!=cfg["attribution"]:raise ValueError("Changed exact second receipt/source lineage")
    third=json.loads((a.third_increment/"manifest.json").read_text());source3=json.loads((a.third_increment/"source-manifest.json").read_text())
    if third["schema"]!="oa-public-acquisition-increment-v3" or third["sourceManifestSha256"]!=THIRD_SOURCE or third["priorIncrementSha256"]!=RECEIPT or third["secondIncrementSha256"]!=SECOND_RECEIPT or third["secondSourceManifestSha256"]!=SECOND_SOURCE or third["canExecute"] is not False or third["testReserved"] is not True or third["heldAudioDecoded"] is not False or third["tokenInventorySha256"]!=canonical_hash(tokens) or third["blockedTextSha256"]!=first["blockedTextSha256"] or third["blockedPhoneSha256"]!=first["blockedPhoneSha256"] or source3["license"]!="CC-BY-4.0" or source3["attribution"]!=cfg["attribution"]:raise ValueError("Changed exact third receipt/source lineage")
    fourth=json.loads((a.fourth_increment/"manifest.json").read_text());source4=json.loads((a.fourth_increment/"source-manifest.json").read_text())
    if fourth["schema"]!="oa-public-acquisition-increment-v4" or fourth["sourceManifestSha256"]!=FOURTH_SOURCE or fourth["priorIncrementSha256"]!=RECEIPT or fourth["secondIncrementSha256"]!=SECOND_RECEIPT or fourth["secondSourceManifestSha256"]!=SECOND_SOURCE or fourth["thirdIncrementSha256"]!=THIRD_RECEIPT or fourth["thirdSourceManifestSha256"]!=THIRD_SOURCE or fourth["canExecute"] is not False or fourth["testReserved"] is not True or fourth["heldAudioDecoded"] is not False or fourth["tokenInventorySha256"]!=canonical_hash(tokens) or fourth["blockedTextSha256"]!=first["blockedTextSha256"] or fourth["blockedPhoneSha256"]!=first["blockedPhoneSha256"] or source4["license"]!="CC-BY-4.0" or source4["attribution"]!=cfg["attribution"]:raise ValueError("Changed exact fourth receipt/source lineage")
    fifth=json.loads((a.fifth_increment/"manifest.json").read_text());source5=json.loads((a.fifth_increment/"source-manifest.json").read_text())
    if fifth["schema"]!="oa-public-acquisition-increment-v5" or fifth["sourceManifestSha256"]!=FIFTH_SOURCE or fifth["priorIncrementSha256"]!=RECEIPT or fifth["secondIncrementSha256"]!=SECOND_RECEIPT or fifth["secondSourceManifestSha256"]!=SECOND_SOURCE or fifth["thirdIncrementSha256"]!=THIRD_RECEIPT or fifth["thirdSourceManifestSha256"]!=THIRD_SOURCE or fifth["fourthIncrementSha256"]!=FOURTH_RECEIPT or fifth["fourthSourceManifestSha256"]!=FOURTH_SOURCE or fifth["canExecute"] is not False or fifth["testReserved"] is not True or fifth["heldAudioDecoded"] is not False or fifth["tokenInventorySha256"]!=canonical_hash(tokens) or fifth["blockedTextSha256"]!=first["blockedTextSha256"] or fifth["blockedPhoneSha256"]!=first["blockedPhoneSha256"] or source5["license"]!="CC-BY-4.0" or source5["attribution"]!=cfg["attribution"]:raise ValueError("Changed exact fifth receipt/source lineage")
    sixth={};sixth_sources={}
    for lang in LANGS:
        root=getattr(a,"sixth_"+lang)
        if (digest(root/"manifest.json"),digest(root/"source-manifest.json"))!=SIXTH[lang]:raise ValueError("Changed accepted sixth receipt")
        r=json.loads((root/"manifest.json").read_text());c=json.loads((root/"source-manifest.json").read_text())
        if r["schema"]!="oa-public-acquisition-language-increment-v6" or c["schema"]!="oa-approved-public-source-language-increment-v6" or r["language"]!=lang or c["language"]!=lang or r["accepted"] is not True or r["testReserved"] is not True or r["heldAudioDecoded"] is not False or r["canExecute"] is not False or c["canExecute"] is not False or c["license"]!="CC-BY-4.0" or c["attribution"]!=cfg["attribution"] or r["fifthIncrementSha256"]!=FIFTH_RECEIPT or r["fifthSourceManifestSha256"]!=FIFTH_SOURCE or r["sourceManifestSha256"]!=SIXTH[lang][1] or r["tokenInventorySha256"]!=canonical_hash(tokens) or r["blockedTextSha256"]!=first["blockedTextSha256"] or r["blockedPhoneSha256"]!=first["blockedPhoneSha256"]:raise ValueError("Changed accepted sixth lineage")
        sixth[lang]=r;sixth_sources[lang]=c
    if a.lang!="es":raise ValueError("VoxPopuli acquisition is Spanish only")
    SEVENTH="6c4451f4df326f28e3da6c2e033dd223ed9a6f83712eed3ecd0dee83074cd672"
    SEVENTH_SOURCE="d274910715c14e2181f956a679eed0b6de7c402e5b14432a29356ef5983857cb"
    if (digest(a.seventh_en/"manifest.json"),digest(a.seventh_en/"source-manifest.json"))!=(SEVENTH,SEVENTH_SOURCE):raise ValueError("Changed seventh English receipt")
    seventh=json.loads((a.seventh_en/"manifest.json").read_text());seventh_cfg=json.loads((a.seventh_en/"source-manifest.json").read_text())
    if seventh["accepted"] is not True or seventh["language"]!="en" or seventh["canExecute"] is not False or seventh["testReserved"] is not True or seventh["heldAudioDecoded"] is not False or seventh["sourceManifestSha256"]!=SEVENTH_SOURCE or seventh["tokenInventorySha256"]!=canonical_hash(tokens) or seventh["blockedTextSha256"]!=first["blockedTextSha256"] or seventh["blockedPhoneSha256"]!=first["blockedPhoneSha256"] or seventh_cfg["license"]!="CC-BY-4.0" or seventh_cfg["attribution"]!=cfg["attribution"]:raise ValueError("Invalid seventh English lineage")
    by_path={}
    for src in cfg["sources"]+source2["sources"]+source3["sources"]+source4["sources"]+source5["sources"]+[src for c in sixth_sources.values() for src in c["sources"]]+seventh_cfg["sources"]:
        key=(src["repository"],src["path"])
        oldsrc=by_path.get(key)
        if oldsrc is not None and any(oldsrc[k]!=src[k] for k in ("sha256","lang","partition")):raise ValueError("Conflicting previously pinned source")
        by_path[key]=src
    approved={**cfg,"sources":list(by_path.values())}
    prior_records=[*old["records"],*first["records"],*second["records"],*third["records"],*fourth["records"],*fifth["records"],*sixth["en"]["records"],*sixth["es"]["records"],*seventh["records"]]
    a.out.mkdir(parents=True,exist_ok=False);a.cache.mkdir(parents=True,exist_ok=True)
    vox,proof=discover_vox(a.out)
    new=[s for s in vox if s["partition"]=="train"];vox_held=[s for s in vox if s["partition"]!="train"]
    mls_held=[s for s in cfg["sources"] if s["lang"]=="es" and s["partition"]!="train"]
    pinned={"schema":"oa-voxpopuli-spanish-source-v1","language":"es","publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"license":LICENSE,"sourceProof":proof,"sources":new,"officialHeldMetadata":mls_held,"voxHeldMetadata":vox_held,"priorSourceLicense":"CC-BY-4.0","priorAttribution":cfg["attribution"],"sixthReceiptSha256":{l:SIXTH[l][0] for l in LANGS},"seventhEnglishReceiptSha256":SEVENTH,"seventhEnglishSourceSha256":SEVENTH_SOURCE,"limitations":"Source-scoped speaker identity; cross-corpus person identity is not established. Existing PCM, utterance, transcript and held phone exclusions remain enforced. No raw audio redistribution."}
    write(a.out/"source-manifest.json",pinned);print("OA_VOXPOPULI_SOURCE_PINS "+json.dumps(pinned),flush=True)
    known,text,pcm,old_seconds,old_speakers=prior_inventory(prior_records)
    held=set();held_speakers=set();partitions=defaultdict(set);held_ids=set()
    # Only official held metadata columns are read, never their audio.
    for s in mls_held:
        path=download(s,a.cache);pf=pq.ParquetFile(path);col=transcript_column(pf,"es")
        for row in pf.read(columns=[col]).to_pylist():
            if row[col]:held.add(("es",normalized(textnorm(str(row[col])))))
        path.unlink()
    held_issues=Counter();held_evidence=[]
    for s in vox_held:
        path=download(s,a.cache)
        if path.stat().st_size!=s["size"]:raise ValueError("Changed held shard bytes")
        pf=pq.ParquetFile(path)
        # Identity, transcript and gold status have independent meanings.
        # A missing normalized transcript may have an original transcript.
        # Unknown speaker/recording identities remain hard failures.
        for row in pf.read(columns=["audio_id","speaker_id","raw_text","normalized_text","is_gold_transcript"]).to_pylist():
            rid=row["audio_id"];sp=row["speaker_id"]
            texts=[textnorm(t) for t in (row["normalized_text"],row["raw_text"]) if isinstance(t,str) and t.strip()]
            valid_id=isinstance(rid,str) and bool(rid.strip())
            valid_sp=isinstance(sp,str) and bool(sp.strip()) and sp.strip().lower() not in ("none","unknown","-1","nan","null")
            part=s["partition"]
            held_issues[part+":rows"]+=1
            if not valid_id:held_issues[part+":missing_recording_id"]+=1
            if not valid_sp:held_issues[part+":missing_speaker_id"]+=1
            if not any(texts):held_issues[part+":missing_both_transcripts"]+=1
            if row["is_gold_transcript"] is not True:held_issues[part+":non_gold"]+=1
            if valid_id:held_ids.add("voxpopuli:"+rid)
            if valid_sp:
                speaker=hashlib.sha256(("es:voxpopuli:"+sp).encode()).hexdigest()
                held_speakers.add(speaker);partitions[part].add(speaker)
            for t in texts:
                if t:held.add(("es",normalized(t)))
        held_evidence.append({"partition":s["partition"],"sourceSha256":s["sha256"],"rows":pf.metadata.num_rows})
        path.unlink()
    diagnostic={"schema":"oa-voxpopuli-held-metadata-audit-v1","sourceManifestSha256":digest(a.out/"source-manifest.json"),"counts":dict(held_issues),"shards":held_evidence,"knownSpeakerOverlap":len(partitions["validation"]&partitions["test"]),"heldAudioDecoded":False,"canExecute":False}
    write(a.out/"held-metadata-audit.json",diagnostic);print("OA_VOXPOPULI_HELD_METADATA "+json.dumps(diagnostic),flush=True)
    if any(n for k,n in held_issues.items() if k.endswith((":missing_recording_id",":missing_speaker_id",":missing_both_transcripts"))):raise ValueError("Unresolved official held metadata; source not accepted")
    if not partitions["validation"] or not partitions["test"] or partitions["validation"]&partitions["test"]:raise ValueError("Missing/disjoint VoxPopuli held speaker partition")
    tokenmap={c:i for i,c in enumerate(tokens) if i>=2};seconds=Counter();by_speaker=Counter();skips=Counter();records=[]
    l="es"
    # One pinned shard at a time: no accumulation of the 30 GB source.
    for s in new:
        if seconds[l]>=TARGET-1:break
        path=download(s,a.cache)
        if path.stat().st_size!=s["size"]:raise ValueError("Changed training shard bytes")
        pf=pq.ParquetFile(path)
        required={"audio_id","speaker_id","normalized_text","is_gold_transcript","audio"}
        if not required<=set(pf.schema_arrow.names):raise ValueError("Changed VoxPopuli schema")
        index=-1
        for batch in pf.iter_batches(batch_size=8,columns=sorted(required)):
            for rr in batch.to_pylist():
                index+=1
                if seconds[l]>=TARGET-1:break
                ident=vox_identity(rr)
                if ident is None or rr["is_gold_transcript"] is not True:skips[l,"identity_or_non_gold"]+=1;continue
                rid,speaker,original=ident;k=(l,rid)
                if rid in held_ids or speaker in held_speakers:skips[l,"held_identity"]+=1;continue
                if k in known:skips[l,"known_or_duplicate"]+=1;continue
                if old_seconds[l,speaker]+by_speaker[l,speaker]>=TOTAL_SPEAKER_CAP-1 or by_speaker[l,speaker]>=NEW_SPEAKER_CAP-1:skips[l,"speaker_cap"]+=1;continue
                t=textnorm(original);th=canonical_hash(t)
                if any(c.isalnum() and c not in CHAR for c in unicodedata.normalize("NFC",original.casefold())) or not t or (l,th) in text or (l,normalized(t)) in held or (l,normalized(t)) in blocked[0]:skips[l,"text"]+=1;continue
                x,rate=sf.read(io.BytesIO(rr["audio"]["bytes"]),dtype="float32",always_2d=True);duration=len(x)/rate
                if x.shape[1]!=1 or not allowed_duration(old_seconds,by_speaker,l,speaker,duration,seconds):skips[l,"duration_or_cap"]+=1;continue
                raw=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes();phash=hashlib.sha256(raw).hexdigest()
                if phash in pcm:skips[l,"pcm"]+=1;continue
                f=public_features(raw,rate);y=ids(t)
                if f is None or need(y)>(len(f)+1)//2:skips[l,"alignment"]+=1;continue
                weak=symbols(l,t);p=[tokenmap[c] for c in weak] if all(c in tokenmap for c in weak) else []
                if p and (l,tuple(p)) in blocked[1]:skips[l,"held_phone"]+=1;continue
                if p and need(p)>(len(f)+1)//2:p=[]
                seed=int(canonical_hash([l,rid,"phone12db"])[:8],16);tf=public_features(telephone(raw,rate,seed),8000)
                if tf is not None and max(need(y),need(p))>(len(tf)+1)//2:tf=None
                records.append({"lang":l,"part":"train","id":rid,"speaker":speaker,"sourceSha256":s["sha256"],"row":index,"seconds":duration,"textSha256":th,"pcmSha256":phash,"featureSha256":hashlib.sha256(f.tobytes()).hexdigest(),"telephoneFeatureSha256":None if tf is None else hashlib.sha256(tf.tobytes()).hexdigest(),"weakPhoneAvailable":bool(p)})
                known.add(k);text.add((l,th));pcm.add(phash);seconds[l]+=duration;by_speaker[l,speaker]+=duration;partitions["train"].add(speaker)
            if seconds[l]>=TARGET-1:break
        path.unlink();print("OA_VOXPOPULI_SHARD "+json.dumps({"source":s["sha256"],"newHours":seconds[l]/3600,"newRows":len(records),"speakers":len(partitions["train"])}),flush=True)
    if partitions["train"]&held_speakers:raise ValueError("Held VoxPopuli speaker used")
    partition_counts={"es:"+p:len(partitions[p]) for p in ("train","validation","test")}
    stats={}
    for l in (a.lang,):
        r=[v for v in records if v["lang"]==l];speakers={v["speaker"] for v in r}
        accepted=seconds[l]>=MINIMUM and len(speakers)>=3
        prior=sixth[l]["stats"][l]["combinedAcquiredHours"]
        stats[l]={"additionalAcquiredHours":seconds[l]/3600,"additionalUsedHours":0,"newRows":len(r),"newSubsetSpeakers":len(speakers),"newToPriorSpeakers":len(speakers-old_speakers[l,"train"]),"combinedAcquiredHours":prior+seconds[l]/3600,"previouslyAcquiredHours":prior,"targetAdditionalHours":TARGET/3600}
    report={"schema":"oa-voxpopuli-spanish-acquisition-v1","language":a.lang,"accepted":accepted,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"testReserved":True,"heldAudioDecoded":False,"sourceManifestSha256":digest(a.out/"source-manifest.json"),"pilotCorpusSha256":PILOT_CORPUS,"priorIncrementSha256":RECEIPT,"secondIncrementSha256":SECOND_RECEIPT,"secondSourceManifestSha256":SECOND_SOURCE,"thirdIncrementSha256":THIRD_RECEIPT,"thirdSourceManifestSha256":THIRD_SOURCE,"fourthIncrementSha256":FOURTH_RECEIPT,"fourthSourceManifestSha256":FOURTH_SOURCE,"fifthIncrementSha256":FIFTH_RECEIPT,"fifthSourceManifestSha256":FIFTH_SOURCE,"sixthReceiptSha256":{l:SIXTH[l][0] for l in LANGS},"sixthSourceSha256":{l:SIXTH[l][1] for l in LANGS},"seventhEnglishReceiptSha256":SEVENTH,"seventhEnglishSourceSha256":SEVENTH_SOURCE,"tokenInventorySha256":canonical_hash(tokens),"blockedTextSha256":canonical_hash(sorted(blocked[0])),"blockedPhoneSha256":canonical_hash(sorted(blocked[1])),"sourceMetadataSpeakerCounts":partition_counts,"stats":stats,"records":records,"skipped":{":".join(k):v for k,v in skips.items()},"limitations":"New distinct source audio acquired and verified only; no optimizer or new used hours. Separate CC0 VoxPopuli data, prior held metadata and earlier receipts retained. Feature fingerprints, not full acoustic payload."}
    write(a.out/"manifest.json",report);(a.out/"pilot-corpus-manifest.json").write_bytes((a.pilot/"corpus-manifest.json").read_bytes());(a.out/"prior-increment-manifest.json").write_bytes((a.first_increment/"manifest.json").read_bytes())
    (a.out/"second-increment-manifest.json").write_bytes((a.second_increment/"manifest.json").read_bytes());(a.out/"second-source-manifest.json").write_bytes((a.second_increment/"source-manifest.json").read_bytes())
    (a.out/"third-increment-manifest.json").write_bytes((a.third_increment/"manifest.json").read_bytes());(a.out/"third-source-manifest.json").write_bytes((a.third_increment/"source-manifest.json").read_bytes())
    (a.out/"fourth-increment-manifest.json").write_bytes((a.fourth_increment/"manifest.json").read_bytes());(a.out/"fourth-source-manifest.json").write_bytes((a.fourth_increment/"source-manifest.json").read_bytes())
    (a.out/"fifth-increment-manifest.json").write_bytes((a.fifth_increment/"manifest.json").read_bytes());(a.out/"fifth-source-manifest.json").write_bytes((a.fifth_increment/"source-manifest.json").read_bytes())
    for lang in LANGS:
        root=getattr(a,"sixth_"+lang)
        (a.out/("sixth-"+lang+"-manifest.json")).write_bytes((root/"manifest.json").read_bytes());(a.out/("sixth-"+lang+"-source-manifest.json")).write_bytes((root/"source-manifest.json").read_bytes())
    print("OA_VOXPOPULI_ES_RESULT "+json.dumps({k:v for k,v in report.items() if k!="records"}),flush=True)
    (a.out/"seventh-en-manifest.json").write_bytes((a.seventh_en/"manifest.json").read_bytes());(a.out/"seventh-en-source-manifest.json").write_bytes((a.seventh_en/"source-manifest.json").read_bytes())
    if not accepted:raise ValueError("Insufficient verified additional source hours for "+a.lang+"; diagnostic partial receipt retained, not accepted")

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","guided","sources","cache","pilot","first_increment","second_increment","third_increment","fourth_increment","fifth_increment","sixth_en","sixth_es","seventh_en","out","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--lang",choices=LANGS,required=True)
    a=p.parse_args();base,m=load_base(a.prior);del base
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"));acquire(a,m["tokens"],blocked)
if __name__=="__main__":main()
