"""Recover exact own 80-band feature bytes without training or held-based tuning.
Fingerprint the numerical host and intermediate operations using the twelve
immutable TRAIN controls. Preserve complete previously pinned stores only if
all byte identities match. Train and held archives remain separate.
"""
import argparse,contextlib,io,json,os,platform,subprocess,sys,tempfile,shutil
from pathlib import Path
from collections import Counter
from oa_whisper_pilot_profile import KEYS,candidates,exact_match

EXTRA=("MKL_ENABLE_INSTRUCTIONS","MKL_NUM_THREADS","MKL_DYNAMIC")
ALL=KEYS+EXTRA
CTC_INDEX="4ca007162963f896c675ef1313b52aa5f1d4c6d2481ff7d80138eab8ff7f9849"
CTC_PIN="dd55efc971efb86e4f20584a35ca6e24dc961da501610ac801776849221a56e2"

def environments():
    from numpy._core._multiarray_umath import __cpu_features__ as flags
    base={k:os.environ.get(k,"") for k in ALL}
    seq=[{**base,**x} for x in candidates()]
    wide=",".join(k for k,v in flags.items() if v and (k.startswith("AVX512") or k in ("AVX2","FMA3")))
    for core,cap,instructions in (("Sandybridge","default","AVX"),("Haswell","avx2","AVX2"),("SkylakeX","avx512","AVX512"),("Zen","avx2","AVX2")):
        if instructions=="AVX512" and not flags.get("AVX512F"):continue
        if instructions=="AVX2" and not flags.get("AVX2"):continue
        if instructions=="AVX" and not flags.get("AVX"):continue
        for mkl in ("",instructions):
            seq.append({**base,"OPENBLAS_CORETYPE":core,"ATEN_CPU_CAPABILITY":cap,"MKL_ENABLE_INSTRUCTIONS":instructions,"MKL_CBWR":mkl,"NPY_DISABLE_CPU_FEATURES":wide,"MKL_NUM_THREADS":"3","MKL_DYNAMIC":"FALSE"})
    for limit in ("AVX","AVX2","AVX512"):
        if limit=="AVX512" and not flags.get("AVX512F"):continue
        if limit=="AVX2" and not flags.get("AVX2"):continue
        if limit=="AVX" and not flags.get("AVX"):continue
        seq.append({**base,"MKL_ENABLE_INSTRUCTIONS":limit,"MKL_NUM_THREADS":"3","MKL_DYNAMIC":"FALSE"})
    return list({tuple(x[k] for k in ALL):x for x in seq}.values())

def env_for(e):
    out=os.environ.copy()
    for k in ALL:
        if e[k]:out[k]=e[k]
        else:out.pop(k,None)
    return out

def host():
    import numpy as np
    import scipy,torch,soundfile,pyarrow
    from numpy._core._multiarray_umath import __cpu_features__
    cpu={}
    if Path("/proc/cpuinfo").exists():
        for line in Path("/proc/cpuinfo").read_text().split("\n\n")[0].splitlines():
            if ":" in line:
                k,v=line.split(":",1)
                if k.strip() in ("vendor_id","model name","cpu family","model","stepping","flags","microcode"):cpu[k.strip()]=v.strip()
    config=io.StringIO()
    with contextlib.redirect_stdout(config):np.show_config()
    return {"platform":platform.platform(),"machine":platform.machine(),"python":sys.version,"libc":platform.libc_ver(),"cpu":cpu,"numpy":np.__version__,"numpyConfig":config.getvalue(),"numpyDispatch":__cpu_features__,"scipy":scipy.__version__,"torch":torch.__version__,"torchConfig":torch.__config__.show(),"torchParallel":torch.__config__.parallel_info(),"torchCapability":torch.backends.cpu.get_cpu_capability(),"soundfile":soundfile.__version__,"sndfile":soundfile.__libsndfile_version__,"pyarrow":pyarrow.__version__,"runnerImage":os.environ.get("ImageOS"),"runnerImageVersion":os.environ.get("ImageVersion"),"environment":{k:os.environ.get(k,"") for k in ALL}}

def traces(root):
    import numpy as np
    import torch
    from oa_whisper_frontend_probe import features,sha_bytes,BANK,NFFT,HOP,RATE,resample
    torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    def sha(x):
        if torch.is_tensor(x):x=x.detach().cpu().contiguous().numpy()
        return sha_bytes(x.tobytes(order="C"))
    results=[]
    for i,r in enumerate(json.loads((root/"samples.json").read_text())):
        pcm=(root/str(i)).read_bytes();x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768.;x=resample(x,r["rate"],RATE)
        win=torch.hann_window(NFFT)
        z=torch.stft(torch.from_numpy(x),n_fft=NFFT,hop_length=HOP,window=win,center=True,return_complex=True)
        p=z.abs().square();product=BANK@p;mel=product.clamp(min=1e-10).log10();f=((torch.maximum(mel,mel.max()-8.)+4.)/4.).T.contiguous()
        official=features(pcm,r["rate"],"native16")
        if not torch.equal(f,official):raise ValueError("Diagnostic trace differs from unchanged extractor")
        results.append({"pcm":sha_bytes(pcm),"resample":sha(x),"bank":sha(BANK),"window":sha(win),"stft":sha(z),"power":sha(p),"matmul":sha(product),"log10":sha(mel),"feature":sha(official.numpy().astype("<f4"))})
    print(json.dumps({"host":host(),"stages":results}),flush=True)

def controls(a):
    from oa_sequence_frozen_comparison import receipt,DATA,COMPARISON
    from oa_whisper_pilot_learning import immutable,scan
    d,_=receipt(a);_,cfg,train=immutable(a);by={(r["lang"],r["id"]):r for r in train}
    selected=[by[(r["lang"],r["id"])] for r in d["selected"]];expected=[r["featureSha256"] for r in d["selected"]]
    if len(set((r["lang"],r["id"]) for r in selected))!=12:raise ValueError("Changed train controls")
    return d,cfg,selected,expected

def diagnose(a):
    from oa_sequence_frozen_comparison import DATA,COMPARISON
    from oa_whisper_pilot_learning import scan
    from oa_whisper_frontend_probe import write
    d,cfg,selected,expected=controls(a);attempts=[];chosen=None
    a.out.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);samples=[None]*12
        def consume(i,r,pcm,rate,t):
            old=d["selected"][i]
            if any(old[k]!=r[k] for k in ("lang","id","speaker","pcmSha256","textSha256","seconds")) or old["originalRate"]!=rate:raise ValueError("Changed control original")
            (root/str(i)).write_bytes(pcm);samples[i]={"rate":rate}
        scan(a,cfg,selected,"train",consume);(root/"samples.json").write_text(json.dumps(samples))
        for env in environments():
            try:
                q=subprocess.run([sys.executable,__file__,"--trace",str(root)],env=env_for(env),capture_output=True,text=True,timeout=90)
                if q.returncode!=0:
                    attempts.append({"environment":env,"matchedRows":0,"returncode":q.returncode,"error":q.stderr[-1000:]});continue
                z=json.loads(q.stdout.splitlines()[-1]);actual=[x["feature"] for x in z["stages"]]
                matches=sum(x==y for x,y in zip(expected,actual))
                attempts.append({"environment":env,"matchedRows":matches,"host":z["host"],"stages":z["stages"]})
                if exact_match(expected,actual):chosen=env;break
            except (ValueError,IndexError,subprocess.TimeoutExpired) as e:attempts.append({"environment":env,"matchedRows":0,"errorType":type(e).__name__})
    write(a.out/"diagnosis.json",{"schema":"oa-own-feature-recovery-v1","dataSha256":DATA,"comparisonSha256":COMPARISON,"trainProbeRows":12,"heldProbeRows":0,"expectedHashes":expected,"environment":chosen,"attempts":attempts,"canExecute":False})
    print("OA_FEATURE_RECOVERY",json.dumps({"attempts":len(attempts),"best":max(x["matchedRows"] for x in attempts),"matched":chosen is not None}),flush=True)
    if chosen is None:raise ValueError("No exact compatible numerical host; diagnostic only")
    # Re-execute captures in a new process using the actual matched environment.
    # No old profile, source or feature hash is overwritten.
    if os.environ.get("GITHUB_ENV"):
        with open(os.environ["GITHUB_ENV"],"a") as f:
            for k,v in chosen.items():f.write(k+"="+v+"\n")

def verified(a):
    from oa_sequence_frozen_comparison import DATA,COMPARISON
    from oa_whisper_pilot_learning import read
    d,cfg,selected,expected=controls(a);q=read(a.diagnosis/"diagnosis.json");e=q.get("environment")
    if q["schema"]!="oa-own-feature-recovery-v1" or q["dataSha256"]!=DATA or q["comparisonSha256"]!=COMPARISON or q["trainProbeRows"]!=12 or q["heldProbeRows"]!=0 or q["canExecute"] is not False or q["expectedHashes"]!=expected or not isinstance(e,dict) or set(e)!=set(ALL) or any(os.environ.get(k,"")!=v for k,v in e.items()) or not any(t.get("environment")==e and exact_match(expected,[x["feature"] for x in t.get("stages",[])]) for t in q["attempts"]):
        raise ValueError("Missing exact train-only diagnostic")
    return q

def train_index(a):
    from oa_human_corpus import digest
    from oa_whisper_pilot_learning import immutable,read
    from oa_sequence_frozen_comparison import TOKENIZER,DATA
    if digest(a.ctc/"index.json")!=CTC_INDEX or digest(a.ctc/"final.pt")!=CTC_PIN:raise ValueError("Changed completed CTC store pin")
    q=read(a.ctc/"index.json");p=read(a.ctc/"prepared.json");m=read(a.ctc/"final-manifest.json")
    _,cfg,original=immutable(a)
    if q["schema"]!="oa-own-human-pilot-320-v1" or q["tokenizerSha256"]!=TOKENIZER or q["dataSha256"]!=DATA or q["heldAudioDecoded"] is not False or q["canExecute"] is not False or p["indexSha256"]!=CTC_INDEX or m["indexSha256"]!=CTC_INDEX or m["checkpointSha256"]!=CTC_PIN or m["completeEpoch"] is not True or m["exactNextStepRecovery"] is not True or len(q["rows"])!=6152 or len(original)!=6152 or any(any(r[k]!=v for k,v in o.items()) or r["featureFile"]!=f"{i:05d}.npy" for i,(r,o) in enumerate(zip(q["rows"],original))):
        raise ValueError("Changed exact training store")
    return q,cfg,original

def capture_train(a):
    import numpy as np
    from oa_human_corpus import digest,ids
    from oa_whisper_pilot_learning import scan
    from oa_whisper_frontend_probe import features,sha_bytes,write
    verified(a);q,cfg,rows=train_index(a)
    a.out.mkdir(parents=True,exist_ok=False);files=a.out/"features";files.mkdir()
    seen=set()
    def consume(i,r,pcm,rate,t):
        row=q["rows"][i];f=features(pcm,rate,"native16").numpy().astype("<f4")
        if sha_bytes(f.tobytes())!=row["ownFeatureSha256"] or len(f)!=row["frames"] or ids(t)!=row["target"]:raise ValueError("Exact training feature mismatch: "+r["lang"]+":"+r["id"])
        path=files/row["featureFile"];np.save(path,f,allow_pickle=False)
        if digest(path)!=row["featureFileSha256"]:raise ValueError("Exact training file mismatch")
        seen.add(i)
    scan(a,cfg,rows,"train",consume)
    if seen!=set(range(6152)):raise ValueError("Incomplete exact store")
    shutil.copyfile(a.ctc/"index.json",a.out/"index.json");shutil.copyfile(a.ctc/"prepared.json",a.out/"prepared.json");shutil.copyfile(a.ctc/"profile.json",a.out/"profile.json")
    write(a.out/"capture.json",{"schema":"oa-own-feature-store-capture-v1","split":"train","indexSha256":CTC_INDEX,"diagnosisSha256":digest(a.diagnosis/"diagnosis.json"),"rows":6152,"heldRows":0,"rawAudioIncluded":False,"canExecute":False})
    print("OA_EXACT_TRAIN_CAPTURE 6152",flush=True)

def capture_held(a):
    import numpy as np
    from oa_human_asr_train import CHALLENGE_PIN
    from oa_human_corpus import digest,LANGS,canonical_hash,telephone,textnorm
    from oa_whisper_pilot_learning import immutable,scan,read
    from oa_whisper_frontend_probe import features,sha_bytes,write
    from oa_full_human_frozen_eval import old_rows,OLD_EVAL
    verified(a);old=old_rows(a);pilot,cfg,_=immutable(a)
    a.out.mkdir(parents=True,exist_ok=False);files=a.out/"features";files.mkdir()
    seen=set();rows=[]
    def add(key,raw,sr,text):
        if key not in old or key in seen:raise ValueError("Changed frozen presentation")
        r=old[key];f=features(raw,sr,"native16").numpy().astype("<f4")
        if text!=r["reference"] or sha_bytes(raw)!=r["inputPcmSha256"] or sha_bytes(f.tobytes())!=r["featureSha256"]:raise ValueError("Exact frozen feature mismatch; no held-driven profile selection")
        n=f"{len(rows):04d}.npy";path=files/n;np.save(path,f,allow_pickle=False);seen.add(key)
        rows.append({k:r[k] for k in ("cohort","lang","condition","id","reference","inputPcmSha256","featureSha256")}|{"file":n,"fileSha256":digest(path),"frames":len(f)})
    selected=[]
    for l in LANGS:selected.extend(sorted([r for r in pilot["records"] if r["lang"]==l and r["part"]=="validation"],key=lambda r:canonical_hash([r["id"],"fixed-human-dev-v1"]))[:160])
    if Counter(r["lang"] for r in selected)!={"en":160,"es":119}:raise ValueError("Changed human cohort")
    def consume(i,r,pcm,rate,text):
        add(("human",r["lang"],"clean",r["id"]),pcm,rate,text)
        if r["telephoneFeatureSha256"] is not None:add(("human",r["lang"],"telephone",r["id"]),telephone(pcm,rate,int(canonical_hash([r["lang"],r["id"],"phone12db"])[:8],16)),8000,text)
    scan(a,cfg,selected,"validation",consume)
    for l in LANGS:
        root=getattr(a,"challenge_"+l);plan=read(root/"plan.json");prior=read(root/"results.json")
        if digest(root/"plan.json")!=CHALLENGE_PIN[l] or len(plan)!=33 or prior["failures"]:raise ValueError("Changed clinic plan")
        refs={(r["text"],r["condition"]):r for r in prior["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
        if len(refs)!=66:raise ValueError("Changed clinic references")
        for channel in ("clean","phone12db"):
            for i,r in enumerate(plan):
                raw=(root/f"{i}-{channel}.pcm").read_bytes();ref=refs[r["text"],channel]
                if sha_bytes(raw)!=ref["pcmSha256"] or ref["phones"]!=r["phones"]:raise ValueError("Changed clinic PCM")
                add(("clinic",l,channel,str(i)),raw,8000,textnorm(r["text"]))
    if seen!=set(old) or len(rows)!=690:raise ValueError("Incomplete frozen store")
    write(a.out/"index.json",{"schema":"oa-own-frozen-feature-store-v1","split":"evaluation-only","baselineSha256":OLD_EVAL,"diagnosisSha256":digest(a.diagnosis/"diagnosis.json"),"heldTraining":False,"canExecute":False,"rows":rows})
    write(a.out/"capture.json",{"schema":"oa-own-feature-store-capture-v1","split":"evaluation-only","indexSha256":digest(a.out/"index.json"),"rows":690,"trainRows":0,"rawAudioIncluded":False,"canExecute":False})
    print("OA_EXACT_HELD_CAPTURE 690",flush=True)

def main():
    if len(sys.argv)==3 and sys.argv[1]=="--trace":traces(Path(sys.argv[2]));return
    import torch
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--phase",choices=("diagnose","train","held"),required=True)
    for k in ("pilot","sources","parent","cache","out"):p.add_argument("--"+k,type=Path,required=True)
    for k in ("diagnosis","ctc","baseline","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="diagnose":diagnose(a)
    elif a.phase=="train":capture_train(a)
    else:capture_held(a)
if __name__=="__main__":main()
