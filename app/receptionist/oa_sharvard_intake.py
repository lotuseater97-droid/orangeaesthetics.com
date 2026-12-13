"""Publisher-licensed Sharvard short original Spanish intake.
A single documented talker is train-only; the other and distinct sentences
are permanently reserved. No raw audio is redistributed or used for cloning.
Only source-scoped speaker separation is established across corpora.
"""
import argparse,hashlib,io,math,re,subprocess,tempfile,zipfile
from pathlib import Path,PurePosixPath
from collections import Counter
import numpy as np
import soundfile as sf
from oa_human_corpus import textnorm,normalized,ids,need,symbols,public_features,telephone,canonical_hash,digest,LANGS
from oa_human_asr_train import load_base,GUIDED,CHALLENGE_PIN,V4_PIN,V5_PIN,prior_exclusions
from oa_public_increment78_data import CHAIN,SOURCE_CHAIN
from oa_public_expansion import TOTAL_SPEAKER_CAP,NEW_SPEAKER_CAP
from oa_public_feature_store import sha_array
from oa_whisper_pilot_learning import read
from oa_whisper_frontend_probe import write,sha_bytes

DOI="10.5281/zenodo.3547446"
SOURCE="https://zenodo.org/records/3547446"
BASE=SOURCE+"/files/"
TEXT="lists-phonemic-SAMPA.txt"
AUDIO="sig.zip"
MD5={TEXT:"7cc2733c7c28cfedf210e89fe66b62bc",AUDIO:"0af6b483ca614662dc541385e108cd2c"}
LIMITS={TEXT:100000,AUDIO:280000000}
RECEIPT="b77e66dccad49611bd6b876cb3ee728c021cd2048d0000a0bc4353f699a5b8df"
ES_SOURCE="a881a25f20839a1fe8870cb7e842457e3148531a4ca66b87a037cbca637f2519"
CREDIT="Aubanel, Vincent; Garcia Lecumberri, Maria Luisa; Cooke, Martin (2014). Sharvard Corpus. Zenodo, version 1. DOI 10.5281/zenodo.3547446. CC BY 4.0."
def download(name,root):
    p=root/name
    subprocess.run(["curl","--fail","--location","--silent","--show-error","--connect-timeout","20","--max-time","300","--max-filesize",str(LIMITS[name]),"--output",str(p),BASE+name+"?download=1"],check=True)
    if not 0<p.stat().st_size<=LIMITS[name]:raise ValueError("Unexpected source size")
    with p.open("rb") as f:h=hashlib.file_digest(f,"md5").hexdigest()
    if h!=MD5[name]:raise ValueError("Changed publisher checksum")
    return p
def ledger(a):
    root=a.receipt
    chain={("eighth-en-manifest.json" if n=="manifest.json" else n):pin for n,pin in CHAIN.items()}
    sources={("eighth-en-source-manifest.json" if n=="source-manifest.json" else n):pin for n,pin in SOURCE_CHAIN.items()}
    chain["manifest.json"]=RECEIPT;sources["source-manifest.json"]=ES_SOURCE
    texts=set();pcm=set();known=set();hours=Counter();held=set()
    for n,pin in {**chain,**sources}.items():
        if digest(root/n)!=pin:raise ValueError("Changed accepted ledger "+n)
        if n not in chain:continue
        for r in read(root/n)["records"]:
            key=(r["lang"],r["id"]);text=(r["lang"],r["textSha256"])
            if key in known or r["pcmSha256"] in pcm or (n!="pilot-corpus-manifest.json" and (text in texts or r["part"]!="train")):raise ValueError("Duplicate accepted ledger")
            known.add(key);texts.add(text);pcm.add(r["pcmSha256"])
            if r["part"]=="train":hours[r["lang"]]+=r["seconds"]/3600
            else:held.add((r["lang"],r["speaker"]))
    if not math.isclose(hours["en"],51.99805147569445,rel_tol=1e-10) or not math.isclose(hours["es"],40.48102758680557,rel_tol=1e-10):raise ValueError("Changed global acquisition hours")
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    base,bm=load_base(a.prior);del base
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"));m=read(root/"manifest.json");tokens=bm["tokens"]
    if m["tokenInventorySha256"]!=canonical_hash(tokens) or m["blockedTextSha256"]!=canonical_hash(sorted(blocked[0])) or m["blockedPhoneSha256"]!=canonical_hash(sorted(blocked[1])):raise ValueError("Changed retained challenge exclusions")
    return texts,pcm,held,hours,tokens,blocked

def sentences(path):
    raw=path.read_bytes()
    try:s=raw.decode("utf-8-sig");encoding="utf-8-sig"
    except UnicodeDecodeError:s=raw.decode("latin-1");encoding="latin-1"
    lines=s.splitlines()
    if lines[0].strip()!="sent|ortho|SAMPA":raise ValueError("Changed publisher transcript schema")
    rows={}
    for line in lines[1:]:
        if not line.strip():continue
        k,ortho,phone=line.split("|")
        if not re.fullmatch(r"shd[0-9]{3}",k) or k in rows or not ortho or not phone:raise ValueError("Invalid publisher sentence")
        text=textnorm(ortho)
        if not text:raise ValueError("Empty original transcript")
        rows[k]={"text":text,"originalTextSha256":sha_bytes(ortho.encode("utf-8")),"publishedPhonemeSha256":sha_bytes(phone.encode("utf-8"))}
    if set(rows)!={f"shd{i:03d}" for i in range(1,701)}:raise ValueError("Incomplete published sentence set")
    # Group duplicate normalized texts together so no text crosses the split.
    ordered=sorted(rows,key=lambda k:canonical_hash([rows[k]["text"],"sharvard-speaker-disjoint-v1"]))
    reserve={rows[k]["text"] for k in ordered[:140]}
    partition={k:"held" if v["text"] in reserve else "train" for k,v in rows.items()}
    return rows,partition,encoding

def wav_key(name):
    p=PurePosixPath(name)
    if p.is_absolute() or ".." in p.parts or "\\" in name:raise ValueError("Unsafe publisher archive name")
    if any(x.startswith("._") or x=="__MACOSX" for x in p.parts):return None
    if p.suffix.lower()!=".wav":return None
    m=re.search(r"shd[0-9]{3}",p.stem.lower())
    if not m:raise ValueError("Unrecognized original audio ID")
    marker=re.sub(r"[^a-z]","",p.stem.lower().replace(m[0],""))
    candidates=set()
    for q in [*(s.lower() for s in p.parts[:-1]),marker]:
        if q in ("f","female"):candidates.add("F")
        if q in ("m","male"):candidates.add("M")
    if len(candidates)!=1:raise ValueError("Unrecognized publisher speaker marker: "+name)
    return next(iter(candidates)),m[0]

def source_index(z,rows):
    files={}
    for info in z.infolist():
        k=wav_key(info.filename)
        if k is None:continue
        if k in files or k[1] not in rows or info.file_size>2000000 or info.file_size<=44 or (info.external_attr>>16)&0o170000==0o120000:raise ValueError("Changed or duplicate original recording")
        files[k]=info
    if set(files)!={(s,k) for s in ("F","M") for k in rows}:raise ValueError("Incomplete documented two-speaker archive")
    return files

def process(a):
    texts,prior_pcm,held_speakers,hours,tokens,blocked=ledger(a)
    tokenmap={c:i for i,c in enumerate(tokens) if i>=2};training=a.phase=="train";who="F" if training else "M"
    prior_texts=set(texts);seen_pcm=set(prior_pcm);used_texts=set(texts)
    a.out.mkdir(parents=True,exist_ok=False);folder=a.out/"features";folder.mkdir()
    with tempfile.TemporaryDirectory(prefix="oa-sharvard-source-") as tmp:
        root=Path(tmp);txt=download(TEXT,root);audio=download(AUDIO,root)
        rows,part,encoding=sentences(txt)
        source={"schema":"oa-sharvard-publisher-source-v1","doi":DOI,"publisher":SOURCE,"license":"CC-BY-4.0","licenseUrl":"https://creativecommons.org/licenses/by/4.0/","attribution":CREDIT,"files":{n:{"md5":MD5[n],"sha256":digest(root/n),"bytes":(root/n).stat().st_size} for n in (TEXT,AUDIO)},"transcriptEncoding":encoding,"sentences":len(rows),"speakerPartition":{"F":"train","M":"evaluation-only"},"sentencePartitionSha256":canonical_hash(part),"sourceScopedSpeakerIdentity":True,"crossSourceSpeakerIdentityProven":False,"noRawAudioRedistribution":True,"canExecute":False}
        write(a.out/"source.json",source);source_sha=digest(a.out/"source.json")
        if not training:
            if a.train_receipt is None:raise ValueError("Independent training receipt required for exclusion")
            t=read(a.train_receipt/"manifest.json")
            if t["schema"]!="oa-sharvard-short-es-v1" or t["part"]!="train" or t["sourceSha256"]!=source_sha or t["canExecute"] is not False or t["accepted"] is not True or t["heldAudioDecoded"] is not False or t["rawAudioIncluded"] is not False or digest(a.train_receipt/"source.json")!=source_sha:raise ValueError("Changed separate train receipt")
            for r in t["records"]:
                if r["speaker"]!=canonical_hash([DOI,"F"]) or r["part"]!="train" or part[r["sentenceId"]]!="train" or r["textSha256"]!=canonical_hash(rows[r["sentenceId"]]["text"]) or r["pcmSha256"] in seen_pcm or ("es",r["textSha256"]) in used_texts:raise ValueError("Changed training exclusion")
                seen_pcm.add(r["pcmSha256"]);used_texts.add(("es",r["textSha256"]))
        elif a.train_receipt is not None:raise ValueError("Unexpected evaluation input")
        selected=[];skips=Counter();seconds=0.;speaker=canonical_hash([DOI,who]);limit=min(3600.,NEW_SPEAKER_CAP,TOTAL_SPEAKER_CAP)
        with zipfile.ZipFile(audio) as z:
            files=source_index(z,rows)
            # Only selected talker and predeclared sentence split are decoded.
            wanted=sorted([k for k in rows if part[k]==("train" if training else "held")],key=lambda k:canonical_hash([k,"sharvard-intake-v1"]))
            for k in wanted:
                t=rows[k]["text"];th=canonical_hash(t);y=ids(t);weak=symbols("es",t);ph=[tokenmap[x] for x in weak] if all(x in tokenmap for x in weak) else []
                if ("es",th) in used_texts or ("es",normalized(t)) in blocked[0] or ph and ("es",tuple(ph)) in blocked[1]:
                    skips["text_or_phone_exclusion"]+=1;continue
                info=files[(who,k)];raw=z.read(info);x,rate=sf.read(io.BytesIO(raw),dtype="float32",always_2d=True)
                sec=len(x)/rate
                if x.shape[1]!=1 or not np.isfinite(x).all() or not 1<=sec<10 or rate not in (8000,16000,22050,24000,44100,48000) or seconds+sec>limit:
                    skips["duration_format_or_cap"]+=1;continue
                pcm=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes();h=sha_bytes(pcm)
                if h in seen_pcm or ("es",speaker) in held_speakers:skips["duplicate_or_held_speaker"]+=1;continue
                ident="sharvard-"+who.lower()+"-"+k
                f=public_features(pcm,rate);phone=public_features(telephone(pcm,rate,int(canonical_hash(["es",ident,"phone12db"])[:8],16)),8000)
                if f is None or phone is None or need(y)>(min(len(f),len(phone))+1)//2:skips["alignment"]+=1;continue
                if ph and need(ph)>(min(len(f),len(phone))+1)//2:ph=[]
                name=f"{len(selected):04d}.npz";p=folder/name
                np.savez(p,clean=f,phone=phone,chars=np.asarray(y,np.int64),phones=np.asarray(ph,np.int64))
                selected.append({"lang":"es","part":"train" if training else "validation","id":ident,"sentenceId":k,"speaker":speaker,"seconds":sec,"sourceSha256":source_sha,"publisherWaveSha256":sha_bytes(raw),"pcmSha256":h,"textSha256":th,"originalTextSha256":rows[k]["originalTextSha256"],"publishedPhonemeSha256":rows[k]["publishedPhonemeSha256"],"featureSha256":sha_array(f),"telephoneFeatureSha256":sha_array(phone),"weakPhoneAvailable":bool(ph),"file":name,"fileSha256":digest(p),"chars":y,"phones":ph,"reference":t})
                seconds+=sec;seen_pcm.add(h);used_texts.add(("es",th))
        if len(selected)<(200 if training else 40):raise ValueError("Insufficient verified short originals; do not credit source")
        report={"schema":"oa-sharvard-short-es-v1","part":"train" if training else "evaluation-only","accepted":training,"sourceSha256":source_sha,"priorReceiptSha256":RECEIPT,"records":selected,"rows":len(selected),"distinctSeconds":seconds,"distinctHours":seconds/3600,"priorSpanishAcceptedHours":hours["es"],"additionalAcceptedTrainHours":seconds/3600 if training else 0.,"additionalUsedHours":0.,"speakerCount":1,"heldAudioDecoded":not training,"trainAudioDecoded":training,"rawAudioIncluded":False,"testReserved":True,"canExecute":False,"promotionAllowed":False,"skipped":dict(skips),"limitation":"Read Spanish sentences, two source-documented speakers, source-scoped split only; no cross-corpus physical speaker identity or conversational representativeness claimed."}
        write(a.out/"manifest.json",report);print("OA_SHARVARD_RECEIPT",{k:v for k,v in report.items() if k!="records"},flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--phase",choices=("train","held"),required=True)
    for k in ("receipt","prior","guided","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es","out"):p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--train_receipt",type=Path);process(p.parse_args())
if __name__=="__main__":main()
