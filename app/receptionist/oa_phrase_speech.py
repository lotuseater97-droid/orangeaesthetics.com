"""Generate new synthetic full-question and approved-response native/audio features.
Reuse already pinned training source assets; independent append-only profiles.
No V9 or existing short-phrase corpus regeneration; own future training data.
"""
import argparse
import json
import hashlib
import shutil
import tempfile
from pathlib import Path
from oa_sequence_corpus import assets,render_native
from oa_sequence import np,features,digest,canonical_hash
from oa_phrase_frontend import Frontend
from custom_speech_v2_train import augment_v2
from oa_voice_math import waveform,spec
PLAN={"en":[("en_US-ljspeech-medium",0),("en_GB-vctk-medium",0)],
      "es":[("es_MX-ald-medium",0),("es_ES-sharvard-medium",0)]}
SCHEMA="oa-full-question-response-native-v1"
MAX_BYTES=180*1024*1024
def hash_bytes(b):return hashlib.sha256(b).hexdigest()
def plan_rows(front,questions,lang):
    # Same question text never appears as multiple acoustic targets.
    seen={};out=[]
    for q in questions:
        if q["lang"]!=lang:continue
        k=q["text"]
        if k in seen:
            if seen[k]!=q["phones"]:raise ValueError("Conflicting question targets")
            continue
        seen[k]=q["phones"];out.append({"kind":"question","text":k,"phones":q["phones"],"labels":q["labels"],"listenerCompatible":q["listenerCompatible"]})
    responses={}
    for r in front.m["responses"]:
        if r["lang"]==lang:
            for c in r["chunks"]:
                t=c["text"]
                if t in responses and responses[t]!=c["phones"]:raise ValueError("Conflicting response chunk")
                responses[t]=c["phones"]
    out.extend({"kind":"response","text":t,"phones":s} for t,s in responses.items())
    if not 0<len(out)<=600:raise ValueError("Unbounded profile plan")
    return out
def verify_shard(path,ident,rows):
    m=json.loads((path/"manifest.json").read_text(encoding="utf8"))
    if m.get("identity")!=ident or m.get("complete") is not True or m.get("utterances")!=len(rows):raise ValueError("Changed or incomplete profile")
    for name in ("native.pcm","rows.json","frames.npy","mel.npy","linear.npy"):
        p=path/name
        if p.is_symlink() or not 0<p.stat().st_size<=MAX_BYTES or digest(p)!=m["files"][name]:raise ValueError("Changed profile file "+name)
    return m
def generate(out,root,lang,name,sid,source,rows,front_sha,phone_count):
    from piper_tts import PiperVoice
    ident={"synthetic":True,"schema":SCHEMA,"lang":lang,"voice":f"piper:{name}:{sid}","source":source,
           "frontendSha256":front_sha,"rowsSha256":canonical_hash(rows),"codeSha256":digest(Path(__file__))}
    folder=out/"shards"/canonical_hash(ident)
    if folder.exists():
        r=verify_shard(folder,ident,rows);print("OA_PHRASE_SHARD "+json.dumps({"reused":True,**r}),flush=True);return r
    folder.parent.mkdir(parents=True,exist_ok=True);tmp=Path(tempfile.mkdtemp(prefix=".partial-",dir=folder.parent))
    voice=PiperVoice.load(str(root/(name+".onnx")),use_cuda=False);rng=np.random.default_rng(int(canonical_hash(ident)[:16],16))
    meta=[];frames=[];mels=[];linears=[];noff=foff=soff=0
    try:
        with (tmp/"native.pcm").open("wb") as native:
            for q in rows:
                if not q["phones"] or len(q["phones"])>180 or any(type(i) is not int or not 2<=i<phone_count for i in q["phones"]):raise ValueError("Invalid authoritative target")
                need=len(q["phones"])+sum(a==b for a,b in zip(q["phones"],q["phones"][1:]))
                for retry in range(4):
                    try:
                        raw,rate,prepared,quality=render_native(name,sid,voice,q["text"],rng,retry)
                        if q["kind"]=="question":
                            seqs=[]
                            for cond in ("clean","phone12db"):
                                audio=augment_v2(prepared,rng,cond,True);f=features(audio)
                                if f is None or (len(f)+1)//2<need:raise ValueError("Unusable complete question sequence")
                                seqs.append((cond,audio,f))
                            spectra=None
                        else:
                            # Native response targets, not telephone-conditioned.
                            mel,lin=spec(waveform(raw,rate));seqs=[];spectra=(mel,lin)
                        break
                    except ValueError as exc:why=str(exc)
                else:raise ValueError(f"{ident['voice']} {q['kind']} {q['text']}: {why}")
                native.write(raw);r={**q,"nativeOffset":noff,"nativeBytes":len(raw),"nativeRate":rate,"nativeSha256":hash_bytes(raw),"sourceQuality":quality,"retry":retry}
                noff+=len(raw)
                r["conditions"]=[]
                for cond,audio,f in seqs:
                    r["conditions"].append({"condition":cond,"offset":foff,"frames":len(f),"pcmSha256":hash_bytes(audio)})
                    frames.append(f.astype(np.float16));foff+=len(f)
                if spectra is not None:
                    mel,lin=spectra;r["spectralOffset"]=soff;r["spectralFrames"]=len(mel)
                    mels.append(mel.astype(np.float16));linears.append(lin.astype(np.float16));soff+=len(mel)
                meta.append(r)
                if noff>MAX_BYTES:raise ValueError("Native shard bound exceeded")
        for file,arr in (("frames.npy",frames),("mel.npy",mels),("linear.npy",linears)):
            if not arr:raise ValueError("Incomplete question/response shard")
            np.save(tmp/file,np.concatenate(arr),allow_pickle=False)
        (tmp/"rows.json").write_text(json.dumps(meta,ensure_ascii=False),encoding="utf8")
        result={"complete":True,"identity":ident,"utterances":len(meta),"questionRows":sum(len(r["conditions"]) for r in meta),
                "responseRows":sum(r["kind"]=="response" for r in meta),"nativeSeconds":sum(r["nativeBytes"]/2/r["nativeRate"] for r in meta),
                "questionFrames":foff,"responseFrames":soff,"files":{n:digest(tmp/n) for n in ("native.pcm","rows.json","frames.npy","mel.npy","linear.npy")}}
        (tmp/"manifest.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
        verify_shard(tmp,ident,rows);tmp.rename(folder)
        print("OA_PHRASE_SHARD "+json.dumps({"reused":False,**result}),flush=True);return result
    finally:
        if tmp.exists():shutil.rmtree(tmp)
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("plan","assets","out"):p.add_argument("--"+n,type=Path,required=True)
    p.add_argument("--resume",action="store_true");a=p.parse_args()
    front=Frontend(a.plan/"frontend.json");questions=json.loads((a.plan/"questions.json").read_text(encoding="utf8"))
    am=assets(a.assets);a.out.mkdir(parents=True,exist_ok=a.resume)
    result={"synthetic":True,"complete":False,"schema":SCHEMA,"frontendSha256":digest(a.plan/"frontend.json"),
        "questionsSha256":digest(a.plan/"questions.json"),"assets":am,"shards":[],"failures":[]}
    for n in {n for v in PLAN.values() for n,_ in v}:shutil.copyfile(a.assets/(n+".MODEL_CARD"),a.out/(n+".MODEL_CARD"))
    def save():
        p=a.out/"manifest.tmp";p.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8");p.replace(a.out/"manifest.json")
    save()
    for lang,voices in PLAN.items():
        rows=plan_rows(front,questions,lang)
        for name,sid in voices:
            try:result["shards"].append(generate(a.out,a.assets,lang,name,sid,am[name],rows,result["frontendSha256"],len(front.tokens)))
            except Exception as exc:
                result["failures"].append({"lang":lang,"voice":f"piper:{name}:{sid}","error":str(exc)})
                print("OA_PHRASE_FAILURE "+json.dumps(result["failures"][-1]),flush=True)
            save()
    if result["failures"] or len(result["shards"])!=4:raise ValueError("Incomplete corpus; completed profiles retained")
    result["complete"]=True;save()
    print("OA_PHRASE_CORPUS "+json.dumps({"profiles":4,"nativeUtterances":sum(r["utterances"] for r in result["shards"]),
        "questionRows":sum(r["questionRows"] for r in result["shards"]),"responseRows":sum(r["responseRows"] for r in result["shards"]),
        "nativeHours":sum(r["nativeSeconds"] for r in result["shards"])/3600,"manifestSha256":digest(a.out/"manifest.json")}),flush=True)
if __name__=="__main__":main()
