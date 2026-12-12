"""Train-only numerical forensics for the independent legacy ASR feature lineage.
No held audio, model scoring, altered extractor, or changed feature fingerprints.
"""
import argparse,io,json,math,os,platform,subprocess,sys,tempfile
from pathlib import Path
import contextlib
from oa_human_corpus import public_features,public_pcm8,telephone,canonical_hash,digest,WINDOW,HOP,WIN,BANK,np
from oa_public_feature_store import sha_array
from oa_whisper_pilot_learning import scan,read
from oa_whisper_frontend_probe import write,sha_bytes
from oa_direct_es_complement import inputs,RECEIPT,SOURCE,OLD_INDEX,PARENT
from oa_public_combined_profile import PARENT as LEGACY_PARENT

KEYS=("OPENBLAS_CORETYPE","NPY_DISABLE_CPU_FEATURES")

def profiles():
    from numpy._core._multiarray_umath import __cpu_features__ as flags
    cores=["","Nehalem","Sandybridge"]
    if flags.get("AVX2"):cores+=["Haswell","Zen"]
    if flags.get("AVX512F"):cores+=["SkylakeX","Cooperlake"]
    masks=list(dict.fromkeys(["",",".join(k for k,v in flags.items() if v and k.startswith("AVX512")),",".join(k for k,v in flags.items() if v and (k.startswith("AVX512") or k in ("AVX2","FMA3")))]))
    return [{"OPENBLAS_CORETYPE":c,"NPY_DISABLE_CPU_FEATURES":m} for c in cores for m in masks]

def env_for(profile):
    env=os.environ.copy()
    env["OPENBLAS_NUM_THREADS"]="1"
    for k in KEYS:
        if profile[k]:env[k]=profile[k]
        else:env.pop(k,None)
    return env

def host():
    from numpy._core._multiarray_umath import __cpu_features__
    import soundfile,pyarrow
    cpu={}
    if Path("/proc/cpuinfo").exists():
        for line in Path("/proc/cpuinfo").read_text().split("\n\n")[0].splitlines():
            if ":" in line:
                k,v=line.split(":",1)
                if k.strip() in ("vendor_id","model name","cpu family","model","stepping","flags","microcode"):cpu[k.strip()]=v.strip()
    report=io.StringIO()
    with contextlib.redirect_stdout(report):np.show_config();np.show_runtime()
    return {"platform":platform.platform(),"python":sys.version,"libc":platform.libc_ver(),"cpu":cpu,"numpy":np.__version__,"numpyConfigAndRuntime":report.getvalue(),"cpuFeatures":__cpu_features__,"soundfile":soundfile.__version__,"sndfile":soundfile.__libsndfile_version__,"pyarrow":pyarrow.__version__,"environment":{k:os.environ.get(k,"") for k in KEYS}}

def trace(pcm,rate):
    raw=public_pcm8(pcm,rate);x=np.frombuffer(raw,dtype="<i2").astype(np.float32)/32768
    if len(x)<800 or float(np.sqrt(np.mean(x*x)))<.003:raise ValueError("Unexpected rejected train original")
    count=max(1,math.ceil((len(x)-WINDOW)/HOP)+1);x=np.pad(x,(0,max(0,(count-1)*HOP+WINDOW-len(x))))
    frames=np.lib.stride_tricks.sliding_window_view(x,WINDOW)[::HOP];windowed=frames*WIN;fft=np.fft.rfft(windowed,n=256,axis=1);power=np.abs(fft)**2;projection=power@BANK.T;bands=np.log(np.maximum(projection,1e-8));out=(np.clip(bands-float(bands.max()),-12,0)/6+1).astype(np.float32)
    actual=public_features(pcm,rate)
    if actual is None or not np.array_equal(actual,out):raise ValueError("Legacy numerical trace differs from original extractor")
    return {"pcm8":sha_bytes(raw),"window":sha_array(WIN),"bank":sha_array(BANK),"frames":sha_array(windowed),"fft":sha_array(fft),"power":sha_array(power),"projection":sha_array(projection),"log":sha_array(bands),"feature":sha_array(actual)}

def child(root):
    result=[]
    for i,r in enumerate(read(root/"samples.json")):
        raw=(root/str(i)).read_bytes();rate=r["rate"]
        seed=int(canonical_hash([r["lang"],r["id"],"phone12db"])[:8],16)
        phone=telephone(raw,rate,seed)
        result.append({"clean":trace(raw,rate),"telephone":trace(phone,8000),"inputPcmSha256":sha_bytes(raw),"telephonePcmSha256":sha_bytes(phone)})
    print(json.dumps({"host":host(),"stages":result}),flush=True)

def three(rows):
    if len(rows)<3:raise ValueError("Insufficient original train probes")
    return [rows[0],rows[len(rows)//2],rows[-1]]

def main():
    if len(sys.argv)==3 and sys.argv[1]=="--trace":child(Path(sys.argv[2]));return
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("parent","pilot","sources","receipt","cache","out","profile"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();d,c,old,cfg=inputs(a)
    en_source=next(s for s in cfg["sources"] if s["lang"]=="en" and s["partition"]=="train")
    es_source=next(s for s in cfg["sources"] if s["lang"]=="es" and s["partition"]=="train")
    old_rows=[]
    for s in (en_source,es_source):old_rows+=three([r for r in old["records"] if r["part"]=="train" and r["sourceSha256"]==s["sha256"] and r["telephoneFeatureSha256"]])
    new_source=next(s for s in c["sources"] if sum(r["sourceSha256"]==s["sha256"] and bool(r["telephoneFeatureSha256"]) for r in d["records"])>=3)
    new_rows=three([r for r in d["records"] if r["part"]=="train" and r["sourceSha256"]==new_source["sha256"] and r["telephoneFeatureSha256"]])
    rows=old_rows+new_rows;expected=[(r["featureSha256"],r["telephoneFeatureSha256"]) for r in rows]
    if len({(r["lang"],r["id"]) for r in rows})!=9 or any(r["part"]!="train" for r in rows):raise ValueError("Changed train-only probes")
    attempts=[];match=None
    a.out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);samples=[None]*9
        def consume(offset):
            def save(i,r,pcm,rate,text):
                j=i+offset;(root/str(j)).write_bytes(pcm);samples[j]={**r,"rate":rate}
            return save
        scan(a,cfg,old_rows,"train",consume(0));scan(a,c,new_rows,"train",consume(6));write(root/"samples.json",samples)
        for profile in profiles():
            try:
                q=subprocess.run([sys.executable,__file__,"--trace",str(root)],env=env_for(profile),capture_output=True,text=True,timeout=120)
                if q.returncode:
                    attempts.append({"environment":profile,"returncode":q.returncode,"error":q.stderr[-1000:],"matchedRows":0});continue
                z=json.loads(q.stdout.splitlines()[-1]);stages=z["stages"]
                if len(stages)!=9 or any(s["inputPcmSha256"]!=r["pcmSha256"] for s,r in zip(stages,rows)):raise ValueError("Changed trace inputs")
                observed=[(s["clean"]["feature"],s["telephone"]["feature"]) for s in stages];matches=[x==y for x,y in zip(expected,observed)]
                attempts.append({"environment":profile,"host":z["host"],"stages":stages,"matchedRows":sum(matches),"matchedOldEnglish":sum(matches[:3]),"matchedOldSpanish":sum(matches[3:6]),"matchedNewSpanish":sum(matches[6:])})
                if all(matches):match=profile;break
            except (ValueError,IndexError,subprocess.TimeoutExpired) as e:attempts.append({"environment":profile,"matchedRows":0,"errorType":type(e).__name__})
    write(a.out,{"schema":"oa-legacy-feature-diagnosis-v1","parentCheckpointSha256":PARENT,"parentStoreSha256":OLD_INDEX,"complementReceiptSha256":RECEIPT,"sourceSha256":SOURCE,"trainRows":9,"heldRows":0,"rows":rows,"expectedHashes":expected,"attempts":attempts,"environment":match,"canExecute":False})
    print("OA_LEGACY_DIAGNOSIS",json.dumps({"matched":match is not None,"attempts":len(attempts),"bestRows":max(x["matchedRows"] for x in attempts)}),flush=True)
    if match is None:raise ValueError("No exact shared legacy environment; separate compatible stores needed, no optimization")
    write(a.profile,{"matched":True,"parentWeightsSha256":LEGACY_PARENT,"parentStoreSha256":OLD_INDEX,"trainingProbeRows":3,"additionalTrainProbeRows":6,"heldProbeRows":0,"environment":match,"diagnosisSha256":digest(a.out)})
    if os.environ.get("GITHUB_ENV"):
        with open(os.environ["GITHUB_ENV"],"a") as f:
            for k,v in match.items():f.write(k+"="+v+"\n")
if __name__=="__main__":main()
