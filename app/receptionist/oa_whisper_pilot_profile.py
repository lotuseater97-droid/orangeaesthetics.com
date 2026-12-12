"""Exact train-only numerical profile preflight for the frozen 80-band controls.
No weights, held audio, or model scoring are used for profile selection.
Every one of the twelve immutable original feature hashes must match.
"""
import argparse,json,os,subprocess,sys,tempfile
from pathlib import Path

KEYS=("MKL_CBWR","ATEN_CPU_CAPABILITY","OPENBLAS_CORETYPE","NPY_DISABLE_CPU_FEATURES")

def candidates():
    from numpy._core._multiarray_umath import __cpu_features__ as f
    base={k:os.environ.get(k,"") for k in KEYS}
    values=[base]
    for mkl in ("AUTO","COMPATIBLE","SSE4_2","AVX","AVX2","AVX512"):
        if mkl=="AVX512" and not f.get("AVX512F"):continue
        if mkl=="AVX2" and not f.get("AVX2"):continue
        if mkl=="AVX" and not f.get("AVX"):continue
        values.append({**base,"MKL_CBWR":mkl})
    for aten in ("default","avx2","avx512"):
        if aten=="avx512" and not f.get("AVX512F"):continue
        if aten=="avx2" and not f.get("AVX2"):continue
        values.append({**base,"ATEN_CPU_CAPABILITY":aten})
        if aten!="default":values.append({**base,"ATEN_CPU_CAPABILITY":aten,"MKL_CBWR":aten.upper()})
    wide=",".join(k for k,v in f.items() if v and k.startswith("AVX512"))
    if f.get("AVX2"):
        values.append({**base,"OPENBLAS_CORETYPE":"Haswell","NPY_DISABLE_CPU_FEATURES":wide})
        values.append({**base,"OPENBLAS_CORETYPE":"Haswell","NPY_DISABLE_CPU_FEATURES":wide,"MKL_CBWR":"AVX2","ATEN_CPU_CAPABILITY":"avx2"})
    if f.get("AVX512F"):
        values.append({**base,"OPENBLAS_CORETYPE":"SkylakeX","MKL_CBWR":"AVX512"})
    return list({tuple(v[k] for k in KEYS):v for v in values}.values())

def environment(profile):
    env=os.environ.copy()
    for k in KEYS:
        if profile[k]:env[k]=profile[k]
        else:env.pop(k,None)
    return env

def exact_match(expected,observed):
    return len(expected)==12 and len(observed)==12 and expected==observed

def probe(root,mode):
    import torch
    from oa_whisper_frontend_probe import features,sha_bytes
    torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    rows=json.loads((root/"samples.json").read_text())
    observed=[sha_bytes(features((root/str(i)).read_bytes(),r["rate"],mode).numpy().astype("<f4").tobytes()) for i,r in enumerate(rows)]
    print(json.dumps(observed),flush=True)

def main():
    if len(sys.argv)==4 and sys.argv[1]=="--probe":
        probe(Path(sys.argv[2]),sys.argv[3]);return
    from oa_whisper_pilot_learning import immutable,control,scan,CONTROL_DATA,CONTROL_COMPARISON
    from oa_whisper_frontend_probe import MODES
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True)
    p.add_argument("--mode",choices=MODES,required=True)
    for k in ("pilot","sources","control","cache","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args()
    _,cfg,train=immutable(a);d,*_=control(a)
    by={(r["lang"],r["id"]):r for r in train}
    selected=[by[(r["lang"],r["id"])] for r in d["selected"]]
    expected=[r["features"][a.mode] for r in d["selected"]]
    if len(selected)!=12 or len(set((r["lang"],r["id"]) for r in selected))!=12:raise ValueError("Changed exact training controls")
    a.out.parent.mkdir(parents=True,exist_ok=True)
    attempts=[];match=None;observed=None
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);samples=[None]*12
        def consume(i,r,pcm,rate,text):
            c=d["selected"][i]
            if any(c[k]!=r[k] for k in ("lang","id","speaker","pcmSha256","textSha256","seconds")) or c["originalRate"]!=rate:raise ValueError("Changed control original, not a numerical profile issue")
            (root/str(i)).write_bytes(pcm);samples[i]={"rate":rate}
        scan(a,cfg,selected,"train",consume)
        (root/"samples.json").write_text(json.dumps(samples))
        for env in candidates():
            try:
                q=subprocess.run([sys.executable,__file__,"--probe",str(root),a.mode],env=environment(env),capture_output=True,text=True,timeout=90)
                result=json.loads(q.stdout.splitlines()[-1]) if q.returncode==0 else []
                if not isinstance(result,list):result=[]
                n=sum(x==y for x,y in zip(expected,result))
                attempts.append({"environment":env,"matchedRows":n,"returncode":q.returncode,"observedHashes":result})
                if exact_match(expected,result):match=env;observed=result;break
            except (subprocess.TimeoutExpired,ValueError,IndexError) as e:
                attempts.append({"environment":env,"matchedRows":0,"errorType":type(e).__name__})
    report={"schema":"oa-whisper-pilot-profile-v1","mode":a.mode,"controlDataSha256":CONTROL_DATA,"controlComparisonSha256":CONTROL_COMPARISON,"trainingProbeRows":12,"heldProbeRows":0,"expectedHashes":expected,"matchedHashes":observed,"environment":match,"attempts":attempts,"canExecute":False}
    a.out.write_text(json.dumps(report,indent=2),encoding="utf8")
    print("OA_WHISPER_PROFILE "+json.dumps({"mode":a.mode,"matched":match is not None,"attempts":len(attempts),"bestRows":max((x["matchedRows"] for x in attempts),default=0)}),flush=True)
    if match is None:raise ValueError("No exact twelve-row numerical profile; no optimization")
    if os.environ.get("GITHUB_ENV"):
        with open(os.environ["GITHUB_ENV"],"a") as f:
            for k,v in match.items():f.write(k+"="+v+"\n")
if __name__=="__main__":main()
