"""Stage-2 bounded acquisition from already approved LibriSpeech/MLS families.
Discover revision and repository-published SHA256 first; decode only approved
new training rows. Preserve old receipt, original held metadata and attribution.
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

CANDIDATES={
    "en":("openslr/librispeech_asr",r"clean/train\.(?:100|360)/\d+\.parquet",3,"https://openslr.org/12"),
    "es":("facebook/multilingual_librispeech",r"spanish/train-\d+-of-\d+\.parquet",9,"https://openslr.org/94")}
SHA=re.compile(r"^[0-9a-f]{64}$")
REV=re.compile(r"^[0-9a-f]{40}$")

def discover(old,language,prior_hours,excluded_paths):
    result=[];proof={}
    for l,(repo,pattern,limit,license_url) in CANDIDATES.items():
        if l!=language:continue
        u="https://huggingface.co/api/datasets/"+repo+"?blobs=true"
        req=urllib.request.Request(u,headers={"Accept":"application/json","User-Agent":"oa-public-source-pin/1"})
        with urllib.request.urlopen(req,timeout=60) as f:
            raw=f.read(8*1024*1024+1)
        if len(raw)>8*1024*1024:raise ValueError("Unbounded dataset metadata")
        meta=json.loads(raw);rev=meta.get("sha","");card=meta.get("cardData",{})
        if meta.get("id")!=repo or meta.get("private") is not False or meta.get("gated") not in (False,None) or not REV.fullmatch(rev) or card.get("license") not in ("cc-by-4.0",["cc-by-4.0"]):raise ValueError("Unverified public CC BY source revision")
        files={s["rfilename"]:s for s in meta["siblings"]}
        # Require the current published metadata still identifies every exact
        # prior source file for this language, including held shards.
        prior=[s for s in old["sources"] if s["lang"]==l]
        for s in prior:
            f=files.get(s["path"],{});published=f.get("lfs",{}).get("sha256")
            if published!=s["sha256"]:raise ValueError("Original source revision drift "+s["path"])
        # Deterministically select previously unpinned published train shards.
        # Bound bytes and spread selected shards over the corpus, not adjacent copies.
        used={s["path"] for s in prior}
        available=sorted(k for k,f in files.items() if re.fullmatch(pattern,k) and k not in used and SHA.fullmatch(f.get("lfs",{}).get("sha256","")) and 0<f.get("lfs",{}).get("size",0)<=600*1024*1024)
        n=min(limit,len(available))
        # Exhausted file discovery is not exhausted utterance inventory.
        paths=[available[(2*i+1)*len(available)//(2*n)] for i in range(n)]
        for path in paths:
            f=files.get(path,{});lf=f.get("lfs",{});h=lf.get("sha256","");size=lf.get("size",f.get("size",0))
            if not SHA.fullmatch(h) or type(size) is not int or not 0<size<=600*1024*1024 or path in {s["path"] for s in prior} or h in {s["sha256"] for s in old["sources"]}:raise ValueError("Unverified new source shard "+path)
            result.append({"lang":l,"partition":"train","repository":repo,"path":path,"revision":rev,"url":"https://huggingface.co/datasets/"+repo+"/resolve/"+rev+"/"+path,"sha256":h,"size":size,"license":"CC-BY-4.0","licenseSource":license_url,"attribution":old["attribution"][l]})
        revisits=sorted((x for x in prior if x["partition"]=="train" and re.fullmatch(pattern,x["path"]) and 0<files[x["path"]].get("lfs",{}).get("size",0)<=600*1024*1024),key=lambda x:(prior_hours[x["sha256"]],x["path"]))
        # Reopen the least-used exact pinned shards, not their already used rows.
        # Bound each acquisition's disk footprint; all duplicates and caps remain enforced.
        revisit=[]
        if l=="es" or not paths:
            for x in revisits:
                if x["path"] in excluded_paths:continue
                y=dict(x);y["size"]=files[x["path"]]["lfs"]["size"]
                y["revision"]=rev;y["url"]="https://huggingface.co/datasets/"+repo+"/resolve/"+rev+"/"+x["path"]
                y["license"]="CC-BY-4.0";y["licenseSource"]=license_url;y["attribution"]=old["attribution"][l]
                result.append(y);revisit.append(x["path"])
        if len(result)!=20 or len({s["path"] for s in result})!=20 or {s["path"] for s in result}&excluded_paths:raise ValueError("Expected exact 20 other MLS main train shards")
        proof[l]={"revisitedPaths":revisit,"repository":repo,"revision":rev,"license":"CC-BY-4.0","licenseSource":license_url,"metadataSha256":hashlib.sha256(raw).hexdigest(),"oldPinnedFilesMatched":len(prior),"newPaths":paths}
    return result,proof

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
    if a.lang!="es":raise ValueError("Complementary MLS acquisition is Spanish only")
    SEVENTH="6c4451f4df326f28e3da6c2e033dd223ed9a6f83712eed3ecd0dee83074cd672"
    SEVENTH_SOURCE="d274910715c14e2181f956a679eed0b6de7c402e5b14432a29356ef5983857cb"
    if (digest(a.seventh_en/"manifest.json"),digest(a.seventh_en/"source-manifest.json"))!=(SEVENTH,SEVENTH_SOURCE):raise ValueError("Changed seventh English receipt")
    seventh=json.loads((a.seventh_en/"manifest.json").read_text());seventh_cfg=json.loads((a.seventh_en/"source-manifest.json").read_text())
    if seventh["accepted"] is not True or seventh["language"]!="en" or seventh["canExecute"] is not False or seventh["testReserved"] is not True or seventh["heldAudioDecoded"] is not False or seventh["sourceManifestSha256"]!=SEVENTH_SOURCE or seventh["tokenInventorySha256"]!=canonical_hash(tokens) or seventh["blockedTextSha256"]!=first["blockedTextSha256"] or seventh["blockedPhoneSha256"]!=first["blockedPhoneSha256"] or seventh_cfg["license"]!="CC-BY-4.0" or seventh_cfg["attribution"]!=cfg["attribution"]:raise ValueError("Invalid seventh English lineage")
    EIGHTH="eed6414858e2b55d096d3a639941d4eaba6154d019315411d8e0ec2c4f8a86a9"
    EIGHTH_SOURCE="b1cd0417c7b4aeee6718800101be5cbb9f85249a5e2aa50ce166ee42a9e0e073"
    FAILED="e49cf2c64e112eb9ac39788ceccb40b4cccc275e90395eb67d971a6af40d6224"
    FAILED_SOURCE="e1588121376d8644efb5170124ba23aa194c3a093957e8a9aba27c44d0a46591"
    if (digest(a.eighth_en/"manifest.json"),digest(a.eighth_en/"source-manifest.json"))!=(EIGHTH,EIGHTH_SOURCE) or (digest(a.rejected_es/"manifest.json"),digest(a.rejected_es/"source-manifest.json"))!=(FAILED,FAILED_SOURCE):raise ValueError("Changed eighth or rejected source evidence")
    eighth=json.loads((a.eighth_en/"manifest.json").read_text());eighth_cfg=json.loads((a.eighth_en/"source-manifest.json").read_text())
    rejected=json.loads((a.rejected_es/"manifest.json").read_text());rejected_cfg=json.loads((a.rejected_es/"source-manifest.json").read_text())
    if eighth["accepted"] is not True or eighth["language"]!="en" or eighth["canExecute"] is not False or eighth["testReserved"] is not True or eighth["heldAudioDecoded"] is not False or eighth["sourceManifestSha256"]!=EIGHTH_SOURCE or eighth["tokenInventorySha256"]!=canonical_hash(tokens) or eighth["blockedTextSha256"]!=first["blockedTextSha256"] or eighth["blockedPhoneSha256"]!=first["blockedPhoneSha256"] or eighth_cfg["license"]!="CC-BY-4.0" or eighth_cfg["attribution"]!=cfg["attribution"] or eighth["seventhEnglishReceiptSha256"]!=SEVENTH:raise ValueError("Invalid eighth English lineage")
    if rejected["accepted"] is not False or rejected["language"]!="es" or rejected["sourceManifestSha256"]!=FAILED_SOURCE or rejected_cfg["license"]!="CC-BY-4.0":raise ValueError("Invalid diagnostic rejection")
    excluded_paths=set(rejected_cfg["sourceProof"]["es"]["revisitedPaths"])
    if len(excluded_paths)!=10 or rejected_cfg["sourceProof"]["es"]["newPaths"]:raise ValueError("Changed complementary shard plan")
    by_path={}
    for src in cfg["sources"]+source2["sources"]+source3["sources"]+source4["sources"]+source5["sources"]+[src for c in sixth_sources.values() for src in c["sources"]]+seventh_cfg["sources"]+eighth_cfg["sources"]:
        key=(src["repository"],src["path"])
        oldsrc=by_path.get(key)
        if oldsrc is not None and any(oldsrc[k]!=src[k] for k in ("sha256","lang","partition")):raise ValueError("Conflicting previously pinned source")
        by_path[key]=src
    approved={**cfg,"sources":list(by_path.values())}
    prior_records=[*old["records"],*first["records"],*second["records"],*third["records"],*fourth["records"],*fifth["records"],*sixth["en"]["records"],*sixth["es"]["records"],*seventh["records"],*eighth["records"]]
    prior_hours=Counter()
    for r in prior_records:
        if r["part"]=="train":prior_hours[r["sourceSha256"]]+=r["seconds"]
    new,proof=discover(approved,a.lang,prior_hours,excluded_paths)
    a.out.mkdir(parents=True,exist_ok=False);a.cache.mkdir(parents=True,exist_ok=True)
    pinned={"schema":"oa-approved-public-source-language-increment-es-complement-v1","language":a.lang,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"license":"CC-BY-4.0","baseSourceManifestSha256":PILOT_SOURCE,"pilotCorpusSha256":PILOT_CORPUS,"priorIncrementSha256":RECEIPT,"secondIncrementSha256":SECOND_RECEIPT,"secondSourceManifestSha256":SECOND_SOURCE,"thirdIncrementSha256":THIRD_RECEIPT,"thirdSourceManifestSha256":THIRD_SOURCE,"fourthIncrementSha256":FOURTH_RECEIPT,"fourthSourceManifestSha256":FOURTH_SOURCE,"fifthIncrementSha256":FIFTH_RECEIPT,"fifthSourceManifestSha256":FIFTH_SOURCE,"sixthReceiptSha256":{l:SIXTH[l][0] for l in LANGS},"sixthSourceSha256":{l:SIXTH[l][1] for l in LANGS},"seventhEnglishReceiptSha256":SEVENTH,"seventhEnglishSourceSha256":SEVENTH_SOURCE,"eighthEnglishReceiptSha256":EIGHTH,"eighthEnglishSourceSha256":EIGHTH_SOURCE,"rejectedSpanishReceiptSha256":FAILED,"rejectedSpanishSourceSha256":FAILED_SOURCE,"excludedPreviouslyFailedPaths":sorted(excluded_paths),"sources":new,"sourceProof":proof,"attribution":cfg["attribution"],"officialHeldMetadata":[s for s in cfg["sources"] if s["lang"]==a.lang and s["partition"]!="train"],"limitations":"Same previously approved CC BY source families, revision and repository-published payload SHA256 pinned before download. No new license family or raw audio redistribution."}
    write(a.out/"source-manifest.json",pinned);print("OA_PUBLIC_ES_COMPLEMENT_SOURCE_PINS "+json.dumps(pinned),flush=True)
    known,text,pcm,old_seconds,old_speakers=prior_inventory(prior_records)
    metadata=[];by_source={};paths={};unique={};held=set();held_speakers=set()
    for s in [*pinned["officialHeldMetadata"],*new]:
        path=download(s,a.cache)
        if "size" in s and path.stat().st_size!=s["size"]:raise ValueError("Changed published byte length")
        pf=pq.ParquetFile(path);col=transcript_column(pf,s["lang"]);rs=[]
        for i,r in enumerate(pf.read(columns=["id","speaker_id",col]).to_pylist()):
            if r["id"] is None or r["speaker_id"] is None or not r[col]:raise ValueError("Missing source identity")
            row={"lang":s["lang"],"part":s["partition"],"id":str(r["id"]),"speaker":str(r["speaker_id"]),"text":str(r[col]),"source":s["sha256"],"row":i}
            rs.append(row);metadata.append(row);unique.setdefault((row["lang"],row["id"]),row)
            if s["partition"]!="train":
                held.add((s["lang"],normalized(textnorm(row["text"]))))
                held_speakers.add((s["lang"],hashlib.sha256((s["lang"]+":"+row["speaker"]).encode()).hexdigest()))
        by_source[s["sha256"]]=rs
        # Keep only metadata, not twenty complete audio shards in local storage.
        path.unlink()
    # Same official partition checks, scoped to this independent language job.
    partitions=defaultdict(set);identities={}
    for r in metadata:
        if r["lang"]!=a.lang:raise ValueError("Unexpected language")
        key=r["id"];val=(r["part"],r["speaker"],r["text"])
        if key in identities and identities[key]!=val:raise ValueError("Conflicting public utterance identity")
        identities[key]=val;partitions[r["part"]].add(r["speaker"])
    for i,p in enumerate(("train","validation","test")):
        if not partitions[p]:raise ValueError("Missing official partition")
        for q in ("train","validation","test")[i+1:]:
            if partitions[p]&partitions[q]:raise ValueError("Public speaker leaked across official partitions")
    partition_counts={a.lang+":"+p:len(partitions[p]) for p in ("train","validation","test")}
    tokenmap={c:i for i,c in enumerate(tokens) if i>=2};seconds=Counter();by_speaker=Counter();skips=Counter();records=[]
    def available_rows(src):
        l=src["lang"];total=0
        for r in by_source[src["sha256"]]:
            k=(l,r["id"]);speaker=hashlib.sha256((l+":"+r["speaker"]).encode()).hexdigest()
            t=textnorm(r["text"])
            if k not in known and unique[k]==r and old_seconds[l,speaker]<TOTAL_SPEAKER_CAP-1 and (l,speaker) not in held_speakers and t and (l,canonical_hash(t)) not in text and (l,normalized(t)) not in held and (l,normalized(t)) not in blocked[0]:total+=1
        return total
    # Metadata-only ordering across already pinned train shards. No held audio
    # or evaluation performance enters source selection.
    eligible={s["path"]:available_rows(s) for s in new}
    write(a.out/"metadata-eligibility.json",{"eligibleRowsBySource":eligible,"partitionSpeakerCounts":partition_counts,"sourceManifestSha256":digest(a.out/"source-manifest.json"),"heldAudioDecoded":False,"canExecute":False});print("OA_PUBLIC_ES_COMPLEMENT_METADATA "+json.dumps(eligible),flush=True)
    ordered=sorted(new,key=lambda src:(-eligible[src["path"]],src["path"]))
    for s in ordered:
        l=s["lang"];rows=by_source[s["sha256"]];index=-1
        if seconds[l]>=TARGET-1 or eligible[s["path"]]==0:continue
        path=download(s,a.cache)
        if path.stat().st_size!=s["size"]:raise ValueError("Changed exact train shard length")
        for b in pq.ParquetFile(path).iter_batches(batch_size=32,columns=["id","speaker_id","audio"]):
            for rr in b.to_pylist():
                index+=1;r=rows[index];k=(l,r["id"])
                if seconds[l]>=TARGET-1:break
                if k in known or unique[k]!=r:skips[l,"known_or_duplicate"]+=1;continue
                speaker=hashlib.sha256((l+":"+r["speaker"]).encode()).hexdigest()
                if (l,speaker) in held_speakers:raise ValueError("Held speaker leakage")
                if old_seconds[l,speaker]+by_speaker[l,speaker]>=TOTAL_SPEAKER_CAP-1 or by_speaker[l,speaker]>=NEW_SPEAKER_CAP-1:skips[l,"speaker_cap"]+=1;continue
                t=textnorm(r["text"]);th=canonical_hash(t)
                if any(c.isalnum() and c not in CHAR for c in unicodedata.normalize("NFC",r["text"].casefold())) or not t or (l,th) in text or (l,normalized(t)) in held or (l,normalized(t)) in blocked[0]:skips[l,"text"]+=1;continue
                if str(rr["id"])!=r["id"] or str(rr["speaker_id"])!=r["speaker"]:raise ValueError("Changed row metadata")
                x,rate=sf.read(io.BytesIO(rr["audio"]["bytes"]),dtype="float32",always_2d=True);duration=len(x)/rate
                if x.shape[1]!=1 or not allowed_duration(old_seconds,by_speaker,l,speaker,duration,seconds):skips[l,"duration_or_cap"]+=1;continue
                raw=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes();phash=hashlib.sha256(raw).hexdigest()
                if phash in pcm:skips[l,"pcm"]+=1;continue
                f=public_features(raw,rate);y=ids(t)
                if f is None or need(y)>(len(f)+1)//2:skips[l,"alignment"]+=1;continue
                weak=symbols(l,t);p=[tokenmap[c] for c in weak] if all(c in tokenmap for c in weak) else []
                if p and (l,tuple(p)) in blocked[1]:skips[l,"held_phone"]+=1;continue
                if p and need(p)>(len(f)+1)//2:p=[]
                seed=int(canonical_hash([l,r["id"],"phone12db"])[:8],16);tf=public_features(telephone(raw,rate,seed),8000)
                if tf is not None and max(need(y),need(p))>(len(tf)+1)//2:tf=None
                rec={"lang":l,"part":"train","id":r["id"],"speaker":speaker,"sourceSha256":s["sha256"],"row":index,"seconds":duration,"textSha256":th,"pcmSha256":phash,"featureSha256":hashlib.sha256(f.tobytes()).hexdigest(),"telephoneFeatureSha256":None if tf is None else hashlib.sha256(tf.tobytes()).hexdigest(),"weakPhoneAvailable":bool(p)}
                records.append(rec);known.add(k);text.add((l,th));pcm.add(phash);seconds[l]+=duration;by_speaker[l,speaker]+=duration
            if seconds[l]>=TARGET-1:break
        path.unlink();print("OA_PUBLIC_ES_COMPLEMENT_SOURCE "+json.dumps({"lang":l,"source":s["sha256"],"newHours":seconds[l]/3600,"newRows":sum(r["lang"]==l for r in records)}),flush=True)
    stats={}
    for l in (a.lang,):
        r=[v for v in records if v["lang"]==l];speakers={v["speaker"] for v in r}
        accepted=seconds[l]>=MINIMUM and len(speakers)>=3
        prior=sixth[l]["stats"][l]["combinedAcquiredHours"]
        stats[l]={"additionalAcquiredHours":seconds[l]/3600,"additionalUsedHours":0,"newRows":len(r),"newSubsetSpeakers":len(speakers),"newToPriorSpeakers":len(speakers-old_speakers[l,"train"]),"combinedAcquiredHours":prior+seconds[l]/3600,"previouslyAcquiredHours":prior,"targetAdditionalHours":TARGET/3600}
    report={"schema":"oa-public-acquisition-language-increment-es-complement-v1","language":a.lang,"accepted":accepted,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"testReserved":True,"heldAudioDecoded":False,"sourceManifestSha256":digest(a.out/"source-manifest.json"),"pilotCorpusSha256":PILOT_CORPUS,"priorIncrementSha256":RECEIPT,"secondIncrementSha256":SECOND_RECEIPT,"secondSourceManifestSha256":SECOND_SOURCE,"thirdIncrementSha256":THIRD_RECEIPT,"thirdSourceManifestSha256":THIRD_SOURCE,"fourthIncrementSha256":FOURTH_RECEIPT,"fourthSourceManifestSha256":FOURTH_SOURCE,"fifthIncrementSha256":FIFTH_RECEIPT,"fifthSourceManifestSha256":FIFTH_SOURCE,"sixthReceiptSha256":{l:SIXTH[l][0] for l in LANGS},"sixthSourceSha256":{l:SIXTH[l][1] for l in LANGS},"seventhEnglishReceiptSha256":SEVENTH,"seventhEnglishSourceSha256":SEVENTH_SOURCE,"eighthEnglishReceiptSha256":EIGHTH,"eighthEnglishSourceSha256":EIGHTH_SOURCE,"rejectedSpanishReceiptSha256":FAILED,"rejectedSpanishSourceSha256":FAILED_SOURCE,"excludedPreviouslyFailedPaths":sorted(excluded_paths),"tokenInventorySha256":canonical_hash(tokens),"blockedTextSha256":canonical_hash(sorted(blocked[0])),"blockedPhoneSha256":canonical_hash(sorted(blocked[1])),"sourceMetadataSpeakerCounts":partition_counts,"stats":stats,"records":records,"skipped":{":".join(k):v for k,v in skips.items()},"limitations":"New distinct source audio acquired and verified only; no optimizer or new used hours. Same source families, original held metadata and earlier receipts retained. Feature fingerprints, not full acoustic payload."}
    write(a.out/"manifest.json",report);(a.out/"pilot-corpus-manifest.json").write_bytes((a.pilot/"corpus-manifest.json").read_bytes());(a.out/"prior-increment-manifest.json").write_bytes((a.first_increment/"manifest.json").read_bytes())
    (a.out/"second-increment-manifest.json").write_bytes((a.second_increment/"manifest.json").read_bytes());(a.out/"second-source-manifest.json").write_bytes((a.second_increment/"source-manifest.json").read_bytes())
    (a.out/"third-increment-manifest.json").write_bytes((a.third_increment/"manifest.json").read_bytes());(a.out/"third-source-manifest.json").write_bytes((a.third_increment/"source-manifest.json").read_bytes())
    (a.out/"fourth-increment-manifest.json").write_bytes((a.fourth_increment/"manifest.json").read_bytes());(a.out/"fourth-source-manifest.json").write_bytes((a.fourth_increment/"source-manifest.json").read_bytes())
    (a.out/"fifth-increment-manifest.json").write_bytes((a.fifth_increment/"manifest.json").read_bytes());(a.out/"fifth-source-manifest.json").write_bytes((a.fifth_increment/"source-manifest.json").read_bytes())
    for lang in LANGS:
        root=getattr(a,"sixth_"+lang)
        (a.out/("sixth-"+lang+"-manifest.json")).write_bytes((root/"manifest.json").read_bytes());(a.out/("sixth-"+lang+"-source-manifest.json")).write_bytes((root/"source-manifest.json").read_bytes())
    print("OA_PUBLIC_ES_COMPLEMENT_RESULT "+json.dumps({k:v for k,v in report.items() if k!="records"}),flush=True)
    (a.out/"seventh-en-manifest.json").write_bytes((a.seventh_en/"manifest.json").read_bytes());(a.out/"seventh-en-source-manifest.json").write_bytes((a.seventh_en/"source-manifest.json").read_bytes())
    for label,root in (("eighth-en",a.eighth_en),("rejected-es",a.rejected_es)):
        for n in ("manifest.json","source-manifest.json"):(a.out/(label+"-"+n)).write_bytes((root/n).read_bytes())
    if not accepted:raise ValueError("Insufficient verified additional source hours for "+a.lang+"; diagnostic partial receipt retained, not accepted")

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","guided","sources","cache","pilot","first_increment","second_increment","third_increment","fourth_increment","fifth_increment","sixth_en","sixth_es","seventh_en","eighth_en","rejected_es","out","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--lang",choices=LANGS,required=True)
    a=p.parse_args();base,m=load_base(a.prior);del base
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"));acquire(a,m["tokens"],blocked)
if __name__=="__main__":main()
