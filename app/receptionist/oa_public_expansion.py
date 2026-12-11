"""Incremental public ASR acquisition from already approved pinned source shards.
Training-only acquisition, not additional learning until actual optimization.
No raw audio redistribution, test audio decoding, or new source permissions.
"""
import argparse,hashlib,io,json,unicodedata
from collections import Counter,defaultdict
from pathlib import Path
from oa_human_corpus import (np,LANGS,CHAR,MAX_PUBLIC_SECONDS,canonical_hash,digest,download,transcript_column,textnorm,ids,normalized,symbols,need,verify_partitions,public_features,telephone,prior_exclusions)
from oa_public_selected_corpus import PILOT_CORPUS,PILOT_SOURCE
from oa_public_joint_train import BASE,CHECK,GUIDED,CHALLENGE_PIN,V4_PIN,V5_PIN,load_base
from oa_public_text_mask_data import write
TARGET=5*3600
MINIMUM=3600
TOTAL_SPEAKER_CAP=3600
NEW_SPEAKER_CAP=1200

def prior_inventory(records):
    known=set();text=set();pcm=set();seconds=Counter();speakers=defaultdict(set)
    for r in records:
        l,p=r["lang"],r["part"];k=(l,r["id"])
        if k in known:raise ValueError("Duplicate pilot utterance")
        known.add(k);text.add((l,r["textSha256"]));pcm.add(r["pcmSha256"])
        speakers[(l,p)].add(r["speaker"])
        if p=="train":seconds[l,r["speaker"]]+=r["seconds"]
    return known,text,pcm,seconds,speakers

def allowed_duration(old,new,lang,speaker,duration,total):
    return 1<=duration<=MAX_PUBLIC_SECONDS and old[lang,speaker]+new[lang,speaker]+duration<=TOTAL_SPEAKER_CAP and new[lang,speaker]+duration<=NEW_SPEAKER_CAP and total[lang]+duration<=TARGET

def acquire(a,tokens,blocked):
    import pyarrow.parquet as pq
    import soundfile as sf
    if digest(a.pilot/"corpus-manifest.json")!=PILOT_CORPUS or digest(a.sources)!=PILOT_SOURCE:raise ValueError("Changed pinned source/pilot lineage")
    old=json.loads((a.pilot/"corpus-manifest.json").read_text(encoding="utf8"));cfg=json.loads(a.sources.read_text(encoding="utf8"))
    if old["sources"]!=cfg or cfg["license"]!="CC-BY-4.0" or old.get("testReserved") is not True or old.get("testAudioDecoded") is not False:raise ValueError("Changed public source permission or test boundary")
    a.out.mkdir(parents=True,exist_ok=False);a.cache.mkdir(parents=True,exist_ok=True)
    known,text,pcm,old_seconds,old_speakers=prior_inventory(old["records"])
    metadata=[];paths={};by_source={};unique={}
    for s in cfg["sources"]:
        path=download(s,a.cache);pf=pq.ParquetFile(path);col=transcript_column(pf,s["lang"])
        rs=[]
        for i,r in enumerate(pf.read(columns=["id","speaker_id",col]).to_pylist()):
            if r["id"] is None or r["speaker_id"] is None or not r[col]:raise ValueError("Missing source identity")
            row={"lang":s["lang"],"part":s["partition"],"id":str(r["id"]),"speaker":str(r["speaker_id"]),"text":str(r[col]),"source":s["sha256"],"row":i}
            rs.append(row);metadata.append(row);unique.setdefault((row["lang"],row["id"]),row)
        by_source[s["sha256"]]=rs
        if s["partition"]=="train":paths[s["sha256"]]=path
        else:path.unlink() # Held metadata only. Never read held audio.
    partition_counts=verify_partitions(metadata)
    held={(r["lang"],normalized(textnorm(r["text"]))) for r in metadata if r["part"]!="train"}
    held_speakers={(r["lang"],hashlib.sha256((r["lang"]+":"+r["speaker"]).encode()).hexdigest()) for r in metadata if r["part"]!="train"}
    old_counts=Counter(r["sourceSha256"] for r in old["records"])
    train_sources=sorted((s for s in cfg["sources"] if s["partition"]=="train"),key=lambda s:(s["lang"],old_counts[s["sha256"]],s["sha256"]))
    # Prefer unconsumed shards and cap each speaker's new contribution.
    tokenmap={c:i for i,c in enumerate(tokens) if i>=2};seconds=Counter();by_speaker=Counter();skips=Counter();records=[]
    for s in train_sources:
        l=s["lang"];path=paths[s["sha256"]];rows=by_source[s["sha256"]];index=-1
        if seconds[l]>=TARGET-1:path.unlink();continue
        for b in pq.ParquetFile(path).iter_batches(batch_size=32,columns=["id","speaker_id","audio"]):
            for rr in b.to_pylist():
                index+=1;r=rows[index];k=(l,r["id"])
                if seconds[l]>=TARGET-1:break
                if k in known or unique[k]!=r:skips[l,"known_or_duplicate"]+=1;continue
                speaker=hashlib.sha256((l+":"+r["speaker"]).encode()).hexdigest()
                if (l,speaker) in held_speakers:raise ValueError("Held speaker leakage")
                if old_seconds[l,speaker]+by_speaker[l,speaker]>=TOTAL_SPEAKER_CAP-1 or by_speaker[l,speaker]>=NEW_SPEAKER_CAP-1:continue
                t=textnorm(r["text"]);th=canonical_hash(t)
                if any(c.isalnum() and c not in CHAR for c in unicodedata.normalize("NFC",r["text"].casefold())) or not t or (l,th) in text or (l,normalized(t)) in held or (l,normalized(t)) in blocked[0]:skips[l,"text"]+=1;continue
                if str(rr["id"])!=r["id"] or str(rr["speaker_id"])!=r["speaker"]:raise ValueError("Changed row metadata order")
                x,rate=sf.read(io.BytesIO(rr["audio"]["bytes"]),dtype="float32",always_2d=True);duration=len(x)/rate
                if x.shape[1]!=1 or not allowed_duration(old_seconds,by_speaker,l,speaker,duration,seconds):skips[l,"duration_or_cap"]+=1;continue
                raw=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes();phash=hashlib.sha256(raw).hexdigest()
                if phash in pcm:skips[l,"pcm"]+=1;continue
                f=public_features(raw,rate);y=ids(t)
                if f is None or need(y)>(len(f)+1)//2:skips[l,"alignment"]+=1;continue
                weak=symbols(l,t);p=[tokenmap[c] for c in weak] if all(c in tokenmap for c in weak) else []
                if p and (l,tuple(p)) in blocked[1]:skips[l,"held_phone"]+=1;continue
                if p and need(p)>(len(f)+1)//2:p=[]
                seed=int(canonical_hash([l,r["id"],"phone12db"])[:8],16)
                tf=public_features(telephone(raw,rate,seed),8000)
                if tf is not None and max(need(y),need(p))>(len(tf)+1)//2:tf=None
                rec={"lang":l,"part":"train","id":r["id"],"speaker":speaker,"sourceSha256":s["sha256"],"row":index,"seconds":duration,"textSha256":th,"pcmSha256":phash,"featureSha256":hashlib.sha256(f.tobytes()).hexdigest(),"telephoneFeatureSha256":None if tf is None else hashlib.sha256(tf.tobytes()).hexdigest(),"weakPhoneAvailable":bool(p)}
                records.append(rec);known.add(k);text.add((l,th));pcm.add(phash);seconds[l]+=duration;by_speaker[l,speaker]+=duration
            if seconds[l]>=TARGET-1:break
        path.unlink();print("OA_PUBLIC_EXPANSION_SOURCE "+json.dumps({"lang":l,"source":s["sha256"],"newHours":seconds[l]/3600,"newRows":sum(r["lang"]==l for r in records)}),flush=True)
    stats={}
    for l in LANGS:
        r=[v for v in records if v["lang"]==l];speakers={v["speaker"] for v in r}
        if seconds[l]<MINIMUM or len(speakers)<3:raise ValueError("Insufficient verified additional source hours")
        prior=old["selected"][l+":train"]["hours"]
        stats[l]={"additionalAcquiredHours":seconds[l]/3600,"additionalUsedHours":0,"newRows":len(r),"newSubsetSpeakers":len(speakers),"newToPilotSpeakers":len(speakers-old_speakers[l,"train"]),"combinedAcquiredHours":prior+seconds[l]/3600,"combinedUsedHours":prior,"targetAdditionalHours":TARGET/3600}
    report={"schema":"oa-public-acquisition-increment-v1","publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"testReserved":True,"heldAudioDecoded":False,"sourceManifestSha256":PILOT_SOURCE,"pilotCorpusSha256":PILOT_CORPUS,"tokenInventorySha256":canonical_hash(tokens),"blockedTextSha256":canonical_hash(sorted(blocked[0])),"blockedPhoneSha256":canonical_hash(sorted(blocked[1])),"sourceMetadataSpeakerCounts":partition_counts,"stats":stats,"records":records,"skipped":{":".join(k):v for k,v in skips.items()},"limitations":"New original training audio decoded, checked and feature fingerprints recorded. No optimizer steps and no new used hours. Feature payload is not retained in this lightweight acquisition receipt; reconstruct from pinned sources before training. Same source families; not independent validation of conversational recognition."}
    write(a.out/"manifest.json",report);(a.out/"source-manifest.json").write_bytes(a.sources.read_bytes());(a.out/"pilot-corpus-manifest.json").write_bytes((a.pilot/"corpus-manifest.json").read_bytes())
    print("OA_PUBLIC_EXPANSION_RESULT "+json.dumps({k:v for k,v in report.items() if k!="records"}),flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","guided","sources","cache","pilot","out","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();base,m=load_base(a.prior);del base
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"));acquire(a,m["tokens"],blocked)
if __name__=="__main__":main()
