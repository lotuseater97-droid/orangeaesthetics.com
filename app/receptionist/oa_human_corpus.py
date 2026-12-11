"""Public human ASR research corpus. Explicitly separate from synthetic/runtime data.
No patient data, no identity inference, no voice cloning, no raw audio publication.
"""
import audioop, hashlib, io, json, math, re, subprocess, unicodedata
from collections import defaultdict, Counter
from pathlib import Path
from oa_sequence import np, digest, canonical_hash, BANK, WIN, HOP, WINDOW, RATE
from oa_phone_metrics import normalized
from oa_phrase_prepare import symbols

ALPHABET = ["<blank>"] + list(" abcdefghijklmnopqrstuvwxyzáéíóúüñ'")
CHAR = {c:i for i,c in enumerate(ALPHABET)}
LANGS = ("en","es")
PARTS = ("train","validation","test")

def textnorm(text):
    text=unicodedata.normalize("NFC", text.casefold()).replace("’","'")
    # Preserve every supported letter, including Spanish distinctions.
    return " ".join("".join(c if c in CHAR else " " for c in text).split())

def ids(text):
    return [CHAR[c] for c in text]

def need(seq):
    return len(seq)+sum(a==b for a,b in zip(seq,seq[1:]))

def verify_partitions(meta):
    speakers=defaultdict(set); utterances={}
    for r in meta:
        key=(r["lang"],r["id"])
        val=(r["part"],r["speaker"],r["text"])
        if key in utterances and utterances[key]!=val:
            raise ValueError("Conflicting public utterance identity")
        utterances[key]=val
        speakers[(r["lang"],r["part"])].add(r["speaker"])
    for lang in LANGS:
        for i,p in enumerate(PARTS):
            if not speakers[(lang,p)]:raise ValueError("Missing official partition")
            for q in PARTS[i+1:]:
                if speakers[(lang,p)] & speakers[(lang,q)]:
                    raise ValueError("Public speaker leaked across official partitions")
    return {lang+":"+p:len(speakers[(lang,p)]) for lang in LANGS for p in PARTS}

def download(s,root):
    dst=root/(s["sha256"]+".parquet")
    if not dst.exists():
        tmp=dst.with_suffix(".tmp")
        subprocess.run(["curl","--fail","--location","--retry","3","--max-time","900","--output",str(tmp),s["url"]],check=True)
        if digest(tmp)!=s["sha256"]:raise ValueError("Public corpus SHA256 mismatch")
        tmp.replace(dst)
    if digest(dst)!=s["sha256"]:raise ValueError("Public corpus SHA256 mismatch")
    return dst

def prior_exclusions(prior, plans, guided=None, v9=None):
    # Read only identity metadata; never train on any retained challenge recording.
    texts=set(); phones=set()
    def add(r):
        lang=r.get("lang")
        text=r.get("text",r.get("phrase"))
        if lang in LANGS and text:texts.add((lang,normalized(text)))
        if lang in LANGS and r.get("phones"):phones.add((lang,tuple(r["phones"])))
    p=json.loads((prior/"split.json").read_text(encoding="utf8"))
    for rows in p["fullDev"].values():
        for r in rows:add(r)
    for root,sha,is_challenge in plans:
        if is_challenge:
            if digest(root/"plan.json")!=sha:raise ValueError("Changed challenge metadata")
        else:
            if digest(root/"manifest.json")!=sha:raise ValueError("Changed expansion manifest")
            m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
            if m.get("complete") is not True or digest(root/"plan.json")!=m["planSha256"]:raise ValueError("Changed expansion plan")
        for r in json.loads((root/"plan.json").read_text(encoding="utf8")):
            if is_challenge or r["part"]!="train":add(r)
    if guided is not None:
        g=json.loads((guided/"split.json").read_text(encoding="utf8"))
        for rows in g["dev"].values():
            for r in rows:add(r)
        for r in g["sentinel"]:add(r)
    if v9 is not None:
        # V9 is reserved. Exclude its known literal phrases in both languages.
        for m in re.finditer(r'"phrase"\s*:\s*("(?:[^"\\]|\\.)*")',v9.read_text(encoding="utf8")):
            t=json.loads(m.group(1))
            for lang in LANGS:
                texts.add((lang,normalized(t)))
    return texts,phones

# Public-training-only long-form extractor. Do not alter the 8s runtime gate.
MAX_PUBLIC_SECONDS=20.5
def public_pcm8(pcm,rate):
    if type(pcm) is not bytes or rate not in (8000,16000,22050,24000,44100,48000) or not 0<len(pcm)<=2*rate*MAX_PUBLIC_SECONDS or len(pcm)%2:
        raise ValueError("Invalid bounded public mono PCM")
    return pcm if rate==RATE else audioop.ratecv(pcm,2,1,rate,RATE,None)[0]

def public_features(pcm,rate):
    x=np.frombuffer(public_pcm8(pcm,rate),dtype="<i2").astype(np.float32)/32768
    if len(x)<800 or float(np.sqrt(np.mean(x*x)))<.003:return None
    count=max(1,math.ceil((len(x)-WINDOW)/HOP)+1)
    x=np.pad(x,(0,max(0,(count-1)*HOP+WINDOW-len(x))))
    frames=np.lib.stride_tricks.sliding_window_view(x,WINDOW)[::HOP]
    power=np.abs(np.fft.rfft(frames*WIN,n=256,axis=1))**2
    bands=np.log(np.maximum(power@BANK.T,1e-8))
    out=(np.clip(bands-float(bands.max()),-12,0)/6+1).astype(np.float32)
    return out if np.isfinite(out).all() else None

def transcript_column(pf,lang):
    name="text" if lang=="en" else "transcript"
    if not {"id","speaker_id","audio",name}<=set(pf.schema_arrow.names):
        raise ValueError("Unexpected public source schema "+lang)
    return name

def telephone(pcm,rate,seed):
    raw=public_pcm8(pcm,rate)
    x=np.frombuffer(raw,dtype="<i2").astype(np.float32)
    rng=np.random.default_rng(seed)
    noise=rng.standard_normal(len(x)).astype(np.float32)
    rms=np.sqrt(np.mean(x*x));nrms=np.sqrt(np.mean(noise*noise))
    y=np.clip(x+noise*(rms/(max(float(nrms),1e-6)*10**(12/20))),-32768,32767).astype("<i2").tobytes()
    return audioop.ulaw2lin(audioop.lin2ulaw(y,2),2)

def prepare(source_file,root,tokens,blocked):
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
    groups=defaultdict(list); records=[]; seconds=Counter(); byspeaker=Counter(); skipped=Counter()
    train_audio=set(); val_audio=set()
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
                own.add(audiohash)
                r={"lang":lang,"part":part,"id":identity["id"],"speaker":hashlib.sha256((lang+":"+speaker).encode()).hexdigest(),"sourceSha256":s["sha256"],"row":index,"seconds":duration,"textSha256":canonical_hash(t),"pcmSha256":audiohash,"featureSha256":hashlib.sha256(f.tobytes()).hexdigest(),"telephoneFeatureSha256":None if tf is None else hashlib.sha256(tf.tobytes()).hexdigest(),"weakPhoneAvailable":bool(p)}
                records.append(r);groups[(lang,part)].append((f,tf,y,p,r))
                seconds[(lang,part)]+=duration;byspeaker[sk]+=duration
        print("OA_HUMAN_SOURCE "+json.dumps({"lang":lang,"part":part,"sourceSha256":s["sha256"],"seconds":round(seconds[(lang,part)],2),"rows":len(groups[(lang,part)])}),flush=True)
    stats={}
    for lang in LANGS:
        for part in ("train","validation"):
            rows=groups[(lang,part)]
            if len(rows)<(100 if part=="train" else 20) or len({r[4]["speaker"] for r in rows})<3:raise ValueError("Insufficient selected speaker diversity")
            stats[lang+":"+part]={"rows":len(rows),"speakers":len({r[4]["speaker"] for r in rows}),"hours":seconds[(lang,part)]/3600,"weakPhoneRows":sum(bool(r[3]) for r in rows),"telephoneRows":sum(r[1] is not None for r in rows)}
    report={"synthetic":False,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"sourceManifestSha256":digest(source_file),"sources":cfg,"speakerCountsInSourceMetadata":speaker_counts,"selected":stats,"records":records,"skipped":{":".join(k):v for k,v in skipped.items()},"testReserved":True,"testAudioDecoded":False,"limitations":"Audiobook speech, complete 1-20.5s clips only; long utterances public training only; no runtime change, deterministic source-order quotas, weak eSpeak phone labels not human annotations. Speaker separation verified across selected public source metadata; prior synthetic LibriTTS teacher lineage may overlap identities. No global unseen-speaker claim."}
    return groups,report
