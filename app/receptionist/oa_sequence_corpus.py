"""Training-only versioned high-resolution acoustic shards and native PCM.
Keep exact synthetic label, language and speaker lineage. Original fixed-grid
features are retained as baselines but cannot recover time sequences.
"""
import argparse
import io
import json
import re
import shutil
import subprocess
import tempfile
import unicodedata
import wave
from pathlib import Path
from oa_sequence import (np,LANGS,VOCAB,UNKNOWN,LABELS,SCHEMA,BANDS,MAX_FRAMES,
                         MAX_PHONE_TOKENS,BLANK,UNSEEN,digest,canonical_hash,features)
from custom_speech_v2_assets import ASSETS,ROOT
from custom_speech_v2_train import expanded_negatives,augment_v2,speakers
from custom_speech_diversity import prepare_synthetic_pcm
from custom_speech import normalize

SEED=20261214
# First bounded batch uses already verified training identities, not dev or V9.
PLAN={"en":[("en_US-ljspeech-medium",0),("en_GB-vctk-medium",0),("en_GB-vctk-medium",5),("espeak","en-us+m1")],
      "es":[("es_MX-ald-medium",0),("es_ES-sharvard-medium",0),("es_ES-sharvard-medium",1),("espeak","es-la+f3")]}
CONDITIONS=("clean","phone12db")
MAX_ROWS=1200
MAX_SHARD_BYTES=160*1024*1024
RENDER_VERSION="oa-native-and-sequence-v1"

def entries(lang):
    out=[(label,p) for label,row in VOCAB[lang].items() for p in row["phrases"]]
    out += [(UNKNOWN,p) for p in expanded_negatives(lang,"train")]
    assert len({(a,normalize(b)) for a,b in out})==len(out)
    return out

def voice_id(name,sid):
    return "espeak:"+sid if name=="espeak" else f"piper:{name}:{sid}"

def validate_plan():
    for lang in LANGS:
        allowed={row[0] for row in speakers(lang,"train")}
        forbidden={row[0] for row in speakers(lang,"dev")}
        actual={voice_id(*row) for row in PLAN[lang]}
        if len(actual)!=len(PLAN[lang]) or not actual<=allowed or actual&forbidden:
            raise ValueError("Unexpected or held-out voice")
        if any("norman" in v or "claude" in v for v in actual):raise ValueError("Reserved voice")

def fetch_file(url,path,cap):
    subprocess.run(["curl","--fail","--silent","--show-error","--location","--retry","2",
         "--max-time","180","--max-filesize",str(cap),"-o",str(path),url],check=True)
    if not 0<path.stat().st_size<=cap:raise ValueError("Unbounded training asset")
    return digest(path)

def assets(root):
    root.mkdir(parents=True,exist_ok=False);manifest={}
    for name in sorted({n for rows in PLAN.values() for n,_ in rows if n!="espeak"}):
        row=ASSETS[name]
        url=f"{ROOT}/resolve/{row['revision']}/{row['folder']}/"
        hashes={}
        for suffix,filename,cap in (("card","MODEL_CARD",64000),("config",name+".onnx.json",200000),("model",name+".onnx",150000000)):
            dest=root/(name+(".MODEL_CARD" if suffix=="card" else ".onnx.json" if suffix=="config" else ".onnx"))
            hashes[suffix]=fetch_file(url+filename,dest,cap)
        if hashes["model"]!=row["sha256"]:raise ValueError("Changed pinned synthetic voice")
        manifest[name]={**row,"hashes":hashes}
    manifest["espeak"]={"version":subprocess.check_output(["espeak-ng","--version"],text=True).strip(),
                       "role":"synthetic training and IPA labels only"}
    return manifest

def symbols(lang,phrase):
    # Use complete IPA symbol sequence, not isolated keyword or inferred
    # model transcription. Character units retain stress/length/word markers;
    # this is not a claim of perfect phone segmentation.
    voice={"en":"en-us","es":"es-la"}[lang]
    raw=subprocess.check_output(["espeak-ng","-q","--ipa","-v",voice,"--",phrase],
                                text=True,encoding="utf8",timeout=10)
    ipa=unicodedata.normalize("NFC"," ".join(raw.split()))
    seq=tuple(c for c in ipa if unicodedata.category(c)!="Cf")
    if not 0<len(seq)<=MAX_PHONE_TOKENS:raise ValueError("Invalid complete IPA target")
    return seq

def lexicon_plan():
    texts={};tokens=set()
    for lang in LANGS:
        texts[lang]={p:list(symbols(lang,p)) for _,p in entries(lang)}
        for seq in texts[lang].values():tokens.update(seq)
    inventory=[BLANK,UNSEEN]+sorted(tokens)
    index={t:i for i,t in enumerate(inventory)}
    lookup={lang:{p:[index[c] for c in seq] for p,seq in rows.items()} for lang,rows in texts.items()}
    lex={lang:[] for lang in LANGS}
    for lang in LANGS:
        lex[lang]=[{"label":label,"phrase":p,"phones":lookup[lang][p]} for label,p in entries(lang) if label!=UNKNOWN]
    return inventory,lookup,lex

def native_wave(data):
    with wave.open(io.BytesIO(data),"rb") as w:
        rate=w.getframerate()
        if w.getnchannels()!=1 or w.getsampwidth()!=2 or not 8000<=rate<=48000:
            raise ValueError("Invalid native synthetic wave")
        pcm=w.readframes(rate*8+1)
    if not 0<len(pcm)<=rate*16 or len(pcm)%2:raise ValueError("Invalid native duration")
    return pcm,rate

def render_native(name,sid,voice,phrase,rng,attempt):
    if name=="espeak":
        speed=int(rng.integers(135,190)) if attempt==0 else 120-10*attempt
        pitch=int(rng.integers(42,60))
        wav=subprocess.check_output(["espeak-ng","--stdout","-v",sid,"-s",str(speed),"-p",str(pitch),"--",phrase],timeout=15)
    else:
        from piper_tts import SynthesisConfig
        out=io.BytesIO()
        length=float(rng.uniform(.85,1.2)) if attempt==0 else 1.1+.2*attempt
        with wave.open(out,"wb") as w:
            voice.synthesize_wav(phrase,w,syn_config=SynthesisConfig(speaker_id=sid,length_scale=length,noise_scale=.5,noise_w_scale=.333))
        wav=out.getvalue()
    pcm,rate=native_wave(wav)
    # Preserve original native waveform for future own TTS training; recognition
    # gets a separate telephone-rate copy and training-only correction.
    narrow=subprocess.run(["ffmpeg","-v","error","-f","s16le","-ac","1","-ar",str(rate),"-i","pipe:0",
             "-ac","1","-ar","8000","-f","s16le","pipe:1"],input=pcm,stdout=subprocess.PIPE,
             stderr=subprocess.PIPE,timeout=15,check=True).stdout
    prepared,quality=prepare_synthetic_pcm(narrow)
    return pcm,rate,prepared,quality

def identity(lang,name,sid,source,phone_hash):
    return {"synthetic":True,"schema":SCHEMA,"renderer":RENDER_VERSION,"lang":lang,"voice":voice_id(name,sid),
            "seed":SEED,"source":source,"phonesSha256":phone_hash,
            "entriesSha256":canonical_hash(entries(lang)),"conditions":list(CONDITIONS),
            "featureCodeSha256":digest(Path(__file__).with_name("oa_sequence.py")),
            "corpusCodeSha256":digest(Path(__file__)),
            "repairCodeSha256":digest(Path(__file__).with_name("custom_speech_diversity.py"))}

def read_shard(path,expected,phone_count,lookup):
    man=path/"manifest.json";fp=path/"frames.npy";mp=path/"rows.json";native=path/"native.pcm"
    if any(p.is_symlink() for p in (path,man,fp,mp,native)) or man.stat().st_size>150000:raise ValueError("Invalid shard paths")
    row=json.loads(man.read_text(encoding="utf8"))
    if row.get("complete") is not True or row.get("identity")!=expected:raise ValueError("Changed sequence shard identity")
    for f,k,limit in ((fp,"framesSha256",MAX_SHARD_BYTES),(mp,"rowsSha256",8*1024*1024),(native,"nativeSha256",MAX_SHARD_BYTES)):
        if not 0<f.stat().st_size<=limit or digest(f)!=row[k]:raise ValueError("Changed bounded shard "+f.name)
    frames=np.load(fp,mmap_mode="r",allow_pickle=False)
    meta=json.loads(mp.read_text(encoding="utf8"))
    if frames.ndim!=2 or frames.shape[1]!=BANDS or frames.dtype!=np.float16 or not np.isfinite(frames).all() or len(meta)>MAX_ROWS:
        raise ValueError("Invalid acoustic frames")
    lang=expected["lang"];seen=set();cursor=0;native_cursor=0;native_seen={}
    required={(label,p,c) for label,p in entries(lang) for c in CONDITIONS}
    with native.open("rb") as nf:
        for m in meta:
            key=(m["label"],m["phrase"],m["condition"])
            if key not in required or key in seen or m["lang"]!=lang or m["voice"]!=expected["voice"]:
                raise ValueError("Unexpected or duplicate training row")
            seen.add(key);n=m["frames"];start=m["offset"]
            if type(n) is not int or not 1<=n<=MAX_FRAMES or start!=cursor:raise ValueError("Invalid frame range")
            cursor+=n
            phones=m["phones"]
            if phones!=lookup[lang][m["phrase"]] or not phones or len(phones)>MAX_PHONE_TOKENS or any(type(i) is not int or not 2<=i<phone_count for i in phones):
                raise ValueError("Changed authoritative phone labels")
            if len(phones)+sum(a==b for a,b in zip(phones,phones[1:]))>(n+1)//2:raise ValueError("Impossible CTC alignment")
            if not re.fullmatch("[a-f0-9]{64}",m["pcmSha256"]):raise ValueError("Missing conditioned PCM identity")
            ident=(m["nativeOffset"],m["nativeBytes"],m["nativeRate"],m["nativeSha256"])
            if m["phrase"] in native_seen:
                if native_seen[m["phrase"]]!=ident:raise ValueError("Changed native source")
            else:
                off,nb,rate,sha=ident
                if off!=native_cursor or type(nb) is not int or nb%2 or not 0<nb<=rate*16 or not 8000<=rate<=48000:
                    raise ValueError("Invalid native source range")
                nf.seek(off);audio=nf.read(nb)
                import hashlib
                if len(audio)!=nb or hashlib.sha256(audio).hexdigest()!=sha:raise ValueError("Changed native recording")
                native_seen[m["phrase"]]=ident;native_cursor+=nb
    if seen!=required or cursor!=len(frames) or native_cursor!=native.stat().st_size or len(meta)!=row["rows"]:
        raise ValueError("Incomplete sequence shard")
    return frames,meta,row

def generate(root,out,lang,name,sid,voice,ident,lookup,inventory):
    import hashlib
    path=out/"shards"/canonical_hash(ident)
    if path.exists():
        _,_,row=read_shard(path,ident,len(inventory),lookup)
        print("OA_SEQUENCE_SHARD "+json.dumps({"reused":True,**row}),flush=True)
        return row
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=Path(tempfile.mkdtemp(prefix=".incomplete-",dir=path.parent))
    rng=np.random.default_rng(int(canonical_hash(ident)[:16],16))
    frame_parts=[];meta=[];offset=0;native_offset=0
    try:
        with (tmp/"native.pcm").open("wb") as native:
            for label,phrase in entries(lang):
                target=lookup[lang][phrase]
                need=len(target)+sum(a==b for a,b in zip(target,target[1:]))
                for attempt in range(4):
                    try:
                        pcm,rate,prepared,quality=render_native(name,sid,voice,phrase,rng,attempt)
                        samples=[]
                        for cond in CONDITIONS:
                            audio=augment_v2(prepared,rng,cond,True)
                            seq=features(audio)
                            if seq is None or (len(seq)+1)//2<need:
                                raise ValueError("Inadequate time sequence for complete CTC target")
                            samples.append((cond,audio,seq))
                        break
                    except ValueError as exc:
                        reason=str(exc)
                        print("OA_SEQUENCE_RETRY "+json.dumps({"voice":ident["voice"],"phrase":phrase,"attempt":attempt+1,"reason":reason}),flush=True)
                else:raise ValueError(f"Unusable {ident['voice']}/{phrase}: {reason}")
                native.write(pcm);native_sha=hashlib.sha256(pcm).hexdigest()
                for cond,audio,seq in samples:
                    frame_parts.append(seq.astype(np.float16))
                    meta.append({"lang":lang,"voice":ident["voice"],"label":label,"phrase":phrase,"condition":cond,
                                 "phones":target,"offset":offset,"frames":len(seq),"pcmSha256":hashlib.sha256(audio).hexdigest(),
                                 "nativeOffset":native_offset,"nativeBytes":len(pcm),"nativeRate":rate,"nativeSha256":native_sha,
                                 "sourceQuality":quality,"renderRetries":attempt})
                    offset+=len(seq)
                native_offset+=len(pcm)
                if len(meta)>MAX_ROWS or native_offset>MAX_SHARD_BYTES:raise ValueError("Shard exceeds bound")
        np.save(tmp/"frames.npy",np.concatenate(frame_parts),allow_pickle=False)
        (tmp/"rows.json").write_text(json.dumps(meta,ensure_ascii=False),encoding="utf8")
        row={"complete":True,"identity":ident,"rows":len(meta),"nativeUtterances":len(meta)//len(CONDITIONS),
             "nativeSeconds":round(sum(m["nativeBytes"]/2/m["nativeRate"] for m in meta if m["condition"]=="clean"),4),
             "frameCount":offset,"framesSha256":digest(tmp/"frames.npy"),"rowsSha256":digest(tmp/"rows.json"),"nativeSha256":digest(tmp/"native.pcm")}
        (tmp/"manifest.json").write_text(json.dumps(row,indent=2,ensure_ascii=False),encoding="utf8")
        read_shard(tmp,ident,len(inventory),lookup)
        tmp.rename(path)
        print("OA_SEQUENCE_SHARD "+json.dumps({"reused":False,**row}),flush=True)
        return row
    finally:
        if tmp.exists():shutil.rmtree(tmp)

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",required=True,action="store_true")
    p.add_argument("--assets",type=Path,required=True);p.add_argument("--out",type=Path,required=True)
    p.add_argument("--resume",action="store_true")
    args=p.parse_args()
    validate_plan()
    inventory,lookup,lex=lexicon_plan();phone_hash=canonical_hash({"tokens":inventory,"lookup":lookup,"lexicon":lex})
    am=assets(args.assets)
    args.out.mkdir(parents=True,exist_ok=args.resume)
    for name in am:
        if name!="espeak":shutil.copyfile(args.assets/(name+".MODEL_CARD"),args.out/(name+".MODEL_CARD"))
    result={"synthetic":True,"complete":False,"schema":SCHEMA,"renderer":RENDER_VERSION,"tokens":inventory,
            "lookup":lookup,"lexicon":lex,"phonePlanSha256":phone_hash,"assets":am,"shards":[],"failures":[]}
    def persist():
        tmp=args.out/"manifest.json.tmp";tmp.write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding="utf8");tmp.replace(args.out/"manifest.json")
    persist()
    from piper_tts import PiperVoice
    for lang in LANGS:
        loaded=None;last=None
        for name,sid in PLAN[lang]:
            ident=identity(lang,name,sid,am[name],phone_hash)
            try:
                path=args.out/"shards"/canonical_hash(ident)
                if not path.exists() and name!="espeak" and name!=last:
                    loaded=PiperVoice.load(str(args.assets/(name+".onnx")),use_cuda=False);last=name
                row=generate(args.assets,args.out,lang,name,sid,loaded,ident,lookup,inventory)
                result["shards"].append(row)
            except Exception as exc:
                result["failures"].append({"voice":ident["voice"],"error":str(exc)})
                print("OA_SEQUENCE_SHARD_FAILED "+json.dumps(result["failures"][-1]),flush=True)
            persist()
    if result["failures"] or len(result["shards"])!=sum(map(len,PLAN.values())):
        raise ValueError("Incomplete sequence corpus; successful shards saved")
    result["complete"]=True;persist()
    print("OA_SEQUENCE_CORPUS "+json.dumps({"speakers":len(result["shards"]),"examples":sum(r["rows"] for r in result["shards"]),
          "nativeUtterances":sum(r["nativeUtterances"] for r in result["shards"]),"nativeHours":sum(r["nativeSeconds"] for r in result["shards"])/3600,
          "phoneTokens":len(inventory),"manifestSha256":digest(args.out/"manifest.json")}),flush=True)
if __name__=="__main__":main()
