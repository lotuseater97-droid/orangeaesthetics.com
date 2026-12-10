"""Append-only second sequence corpus: no modification of V1 generators/shards.
Use exact prior IPA plan and validated synthetic voice provenance. Retain native
audio once per phrase. No holdout voices, no patient audio, no runtime models.
"""
import argparse
import json
import shutil
import subprocess
import tempfile
from pathlib import Path
from oa_sequence import np,LANGS,SCHEMA,features,digest,canonical_hash
from oa_sequence_corpus import (PLAN,entries,identity,read_shard,render_native,
    MAX_ROWS,MAX_SHARD_BYTES,CONDITIONS,augment_v2)
from custom_speech_diversity import PIPER,KOKORO_VOICES,assets,verify_assets,Kokoro,prepare_synthetic_pcm
BASE_SHA="41fbca08b48c1b2d33fa556e1c5572e8aec45611e9b8c79baaf1758df3c70a78"
EXT_SCHEMA="oa-sequence-extension-v1"
NEW={"en":[("en_US-libritts-high",sid,"native") for sid in PIPER["en_US-libritts-high"]["ids"]],
     "es":[("es_ES-carlfm-x_low",0,"native")]+[("kokoro",name,"es-419") for name in KOKORO_VOICES]}
def voice_id(name,sid):
    return "kokoro:"+sid if name=="kokoro" else f"piper:{name}:{sid}"
def base_manifest(root):
    p=root/"manifest.json"
    if digest(p)!=BASE_SHA:raise ValueError("Changed immutable first sequence corpus")
    m=json.loads(p.read_text(encoding="utf8"))
    if m.get("complete") is not True or m.get("synthetic") is not True or m.get("schema")!=SCHEMA:raise ValueError("Incomplete original sequence corpus")
    return m
def new_identity(lang,name,sid,pron,source,phone_hash):
    if (name,sid,pron) not in NEW[lang]:raise ValueError("Unknown extension profile")
    # Use original identity fields plus new renderer/source version. Original
    # generator and original feature code remain byte-identical.
    row=identity(lang,name,sid,source,phone_hash)
    row.update({"voice":voice_id(name,sid),"pronunciation":pron,
                "extensionSchema":EXT_SCHEMA,"extensionCodeSha256":digest(Path(__file__))})
    return row
def kokoro_native(k,name,pron,phrase,rng,attempt):
    speed=float(rng.uniform(.88,1.12)) if attempt==0 else max(.65,.95-.1*attempt)
    with k.torch.inference_mode():
        results=list(k.pipes[pron](phrase,voice=k.packs[name],speed=speed))
    if len(results)!=1:raise ValueError("Synthetic phrase was split")
    _,ps,audio=tuple(results[0])
    if not ps or audio is None or not len(audio):raise ValueError("No synthetic speech")
    raw=audio.detach().cpu().numpy().reshape(-1)
    if not np.isfinite(raw).all() or not 0<len(raw)<=24000*8:raise ValueError("Invalid generated audio")
    pcm=np.clip(raw*32767,-32768,32767).astype("<i2").tobytes()
    narrow=subprocess.run(["ffmpeg","-v","error","-f","s16le","-ac","1","-ar","24000","-i","pipe:0",
        "-ac","1","-ar","8000","-f","s16le","pipe:1"],input=pcm,stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,timeout=15,check=True).stdout
    prepared,quality=prepare_synthetic_pcm(narrow)
    return pcm,24000,prepared,quality

def generate_profile(out,lang,ident,lookup,inventory,render):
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
                        pcm,rate,prepared,quality=render(phrase,rng,attempt)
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
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    for arg in ("base","assets","out"):p.add_argument("--"+arg,type=Path,required=True)
    p.add_argument("--resume",action="store_true")
    args=p.parse_args();bm=base_manifest(args.base)
    am=assets(args.assets);verify_assets(args.assets,am)
    args.out.mkdir(parents=True,exist_ok=args.resume)
    for name in PIPER:shutil.copyfile(args.assets/(name+".MODEL_CARD"),args.out/(name+".MODEL_CARD"))
    for name in ("README.md","VOICES.md"):shutil.copyfile(args.assets/("kokoro-"+name),args.out/("kokoro-"+name))
    result={"synthetic":True,"complete":False,"schema":EXT_SCHEMA,"baseSha256":BASE_SHA,
            "phonePlanSha256":bm["phonePlanSha256"],"assets":am,"shards":[],"failures":[]}
    old={r["identity"]["voice"] for r in bm["shards"]}
    planned=[voice_id(n,s) for rows in NEW.values() for n,s,_ in rows]
    if len(set(planned))!=len(planned) or set(planned)&old or any(x in v for v in planned for x in ("norman","claude","joe-medium","davefx")):
        raise ValueError("Duplicate or reserved extension voice")
    def persist():
        tmp=args.out/"manifest.json.tmp";tmp.write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding="utf8");tmp.replace(args.out/"manifest.json")
    persist()
    from piper_tts import PiperVoice
    loaded=None;last=None;k=None
    for lang in LANGS:
        for name,sid,pron in NEW[lang]:
            source=am["kokoro"] if name=="kokoro" else am["piper"][name]
            ident=new_identity(lang,name,sid,pron,source,bm["phonePlanSha256"])
            try:
                path=args.out/"shards"/canonical_hash(ident)
                if not path.exists():
                    if name=="kokoro":
                        if k is None:k=Kokoro(args.assets)
                    elif last!=name:
                        loaded=PiperVoice.load(str(args.assets/(name+".onnx")),use_cuda=False);last=name
                def render(phrase,rng,attempt):
                    if name=="kokoro":return kokoro_native(k,sid,pron,phrase,rng,attempt)
                    return render_native(name,sid,loaded,phrase,rng,attempt)
                row=generate_profile(args.out,lang,ident,bm["lookup"],bm["tokens"],render)
                result["shards"].append(row)
            except Exception as exc:
                result["failures"].append({"voice":ident["voice"],"error":str(exc)})
                print("OA_MORE_SHARD_FAILED "+json.dumps(result["failures"][-1]),flush=True)
            persist()
    if result["failures"] or len(result["shards"])!=len(planned):raise ValueError("Incomplete extension, verified shards retained")
    result["complete"]=True;persist()
    print("OA_MORE_CORPUS "+json.dumps({"newSpeakers":len(planned),"newExamples":sum(r["rows"] for r in result["shards"]),
        "nativeUtterances":sum(r["nativeUtterances"] for r in result["shards"]),
        "nativeHours":sum(r["nativeSeconds"] for r in result["shards"])/3600,
        "manifestSha256":digest(args.out/"manifest.json")}),flush=True)
if __name__=="__main__":main()
