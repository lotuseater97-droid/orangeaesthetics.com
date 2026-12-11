"""Stream selected complete public recordings into bounded, sealed feature shards."""
import hashlib, io, json, subprocess, unicodedata
from collections import defaultdict, Counter
from pathlib import Path
from oa_human_corpus import (LANGS, CHAR, MAX_PUBLIC_SECONDS, textnorm, ids, need, verify_partitions, download, transcript_column, public_features, telephone, symbols, normalized, canonical_hash, digest, np)
from oa_public_feature_store import Writer,Reader
import oa_human_corpus
import oa_public_feature_store

def identity_for(source_file,tokens,blocked):
    return {"sourceManifestSha256":digest(source_file),"tokensSha256":canonical_hash(tokens),"excludedTextsSha256":canonical_hash(sorted(blocked[0])),"excludedPhonesSha256":canonical_hash(sorted(blocked[1])),"extractorSha256":digest(Path(oa_human_corpus.__file__)),"streamSha256":digest(Path(__file__)),"storeCodeSha256":digest(Path(oa_public_feature_store.__file__)),"phonemizerVersion":subprocess.check_output(["espeak-ng","--version"],text=True).strip(),"numpyVersion":np.__version__}

def prepare_sharded(source_file,root,tokens,blocked,store,identity):
    import pyarrow.parquet as pq
    import soundfile as sf
    cfg=json.loads(source_file.read_text(encoding="utf8"))
    if cfg["license"]!="CC-BY-4.0" or cfg["schema"]!="oa-human-source-v1":raise ValueError("Unapproved human source manifest")
    root.mkdir(parents=True,exist_ok=True)
    meta=[]; paths=[]; unique={}
    for s in cfg["sources"]:
        path=download(s,root);paths.append(path)
        pf=pq.ParquetFile(path)
        column=transcript_column(pf,s["lang"])
        rr=pf.read(columns=["id","speaker_id",column]).to_pylist()
        for i,row in enumerate(rr):
            if row["id"] is None or row["speaker_id"] is None or not row[column]:raise ValueError("Missing speaker or text metadata")
            r={"lang":s["lang"],"part":s["partition"],"id":str(row["id"]),"speaker":str(row["speaker_id"]),"text":str(row[column]),"source":s["sha256"],"index":i}
            meta.append(r)
            unique.setdefault((r["lang"],r["id"]),r)
    speaker_counts=verify_partitions(meta)
    public_held={(r["lang"],normalized(r["text"])) for r in meta if r["part"]!="train"}
    blocked_text,blocked_phones=blocked
    tokenmap={c:i for i,c in enumerate(tokens) if i>=2}
    writer=Writer(store,identity,tokens); groups=writer.groups; records=[]; seconds=Counter(); byspeaker=Counter(); skipped=Counter()
    train_audio=set(); val_audio=set(); all_audio=set()
    # Deterministic file ordering and per-speaker quotas; no model selection.
    for s,path in zip(cfg["sources"],paths):
        lang,part=s["lang"],s["partition"]
        if part=="test":continue # untouched audio and labels for future scoring
        limit=12*3600 if part=="train" else 1800
        cap=3600 if part=="train" else 90
        index=-1
        for b in pq.ParquetFile(path).iter_batches(batch_size=32,columns=["id","speaker_id","audio"]):
            for row in b.to_pylist():
                index+=1
                if seconds[(lang,part)]>=limit:continue
                key=(lang,str(row["id"])); identity=unique[key]
                if identity["source"]!=s["sha256"] or identity["index"]!=index:continue
                speaker=identity["speaker"];sk=(lang,part,speaker)
                if byspeaker[sk]>=cap:continue
                t=textnorm(identity["text"])
                if any(c.isalnum() and c not in CHAR for c in unicodedata.normalize("NFC",identity["text"].casefold())) or not t or (lang,normalized(t)) in blocked_text or (part=="train" and (lang,normalized(t)) in public_held):
                    skipped[(lang,part,"text")]+=1;continue
                raw=row["audio"]["bytes"]
                if not raw:raise ValueError("Missing embedded public audio bytes")
                x,rate=sf.read(io.BytesIO(raw),dtype="float32",always_2d=True)
                duration=len(x)/rate
                # Never crop a long sentence into a falsely labeled fragment.
                if x.shape[1]!=1 or not 1<=duration<=MAX_PUBLIC_SECONDS or byspeaker[sk]+duration>cap or seconds[(lang,part)]+duration>limit:
                    skipped[(lang,part,"duration_or_cap")]+=1;continue
                pcm=np.round(np.clip(x[:,0],-0.9999,0.9999)*32767).astype("<i2").tobytes()
                f=public_features(pcm,rate)
                y=ids(t)
                if f is None or need(y)>(len(f)+1)//2:
                    skipped[(lang,part,"character_alignment")]+=1;continue
                weak=symbols(lang,t)
                p=[tokenmap[c] for c in weak] if all(c in tokenmap for c in weak) else []
                if p and (lang,tuple(p)) in blocked_phones:
                    skipped[(lang,part,"phone_overlap")]+=1;continue
                if p and need(p)>(len(f)+1)//2:p=[]
                seed=int(canonical_hash([lang,identity["id"],"phone12db"])[:8],16)
                tf=public_features(telephone(pcm,rate,seed),8000)
                if tf is not None and need(y)>(len(tf)+1)//2:tf=None
                if tf is not None and p and need(p)>(len(tf)+1)//2:tf=None
                audiohash=hashlib.sha256(pcm).hexdigest()
                other=val_audio if part=="train" else train_audio
                own=train_audio if part=="train" else val_audio
                if audiohash in other:raise ValueError("Duplicate PCM across public train and validation")
                if audiohash in own:continue
                if audiohash in all_audio:raise ValueError("Duplicate original PCM across languages")
                all_audio.add(audiohash)
                own.add(audiohash)
                r={"lang":lang,"part":part,"id":identity["id"],"speaker":hashlib.sha256((lang+":"+speaker).encode()).hexdigest(),"sourceSha256":s["sha256"],"row":index,"seconds":duration,"textSha256":canonical_hash(t),"pcmSha256":audiohash,"featureSha256":hashlib.sha256(f.tobytes()).hexdigest(),"telephoneFeatureSha256":None if tf is None else hashlib.sha256(tf.tobytes()).hexdigest(),"weakPhoneAvailable":bool(p)}
                records.append(r);groups[(lang,part)].append((f,tf,y,p,r))
                seconds[(lang,part)]+=duration;byspeaker[sk]+=duration
        print("OA_HUMAN_SOURCE "+json.dumps({"lang":lang,"part":part,"sourceSha256":s["sha256"],"seconds":round(seconds[(lang,part)],2),"rows":len(groups[(lang,part)])}),flush=True)
    stats={}
    for lang in LANGS:
        for part in ("train","validation"):
            g=groups[(lang,part)]
            if len(g)<(100 if part=="train" else 20) or len(g.speakers)<3:raise ValueError("Insufficient selected speaker diversity")
            stats[lang+":"+part]=g.stats()
    report={"synthetic":False,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"sourceManifestSha256":digest(source_file),"sources":cfg,"speakerCountsInSourceMetadata":speaker_counts,"selected":stats,"records":records,"skipped":{":".join(k):v for k,v in skipped.items()},"testReserved":True,"testAudioDecoded":False,"limitations":"Audiobook speech, complete 1-20.5s clips only; long utterances public training only; no runtime change, deterministic source-order quotas, weak eSpeak phone labels not human annotations. Speaker separation verified across selected public source metadata; prior synthetic LibriTTS teacher lineage may overlap identities. No global unseen-speaker claim."}
    writer.seal(report)
    reader=Reader(store,identity,tokens)
    return reader.groups,reader.report
