"""Train-only numerical compatibility preflight. No tolerance or held-label
selection. Exact original model/index pins and full corpus verification remain.
"""
import argparse,hashlib,io,json,os,subprocess,sys,tempfile
from pathlib import Path
PARENT="5d0c5b9dd66d44932286de224231ca3cde8ecd2cfa9257bbd751b91ff1c595d3"
INDEX="6c4c6851d4ad4a70643aeb80c39b93431455ba61af1b76ef2fb0e9cb05c1090c"
def digest(p):
    with open(p,"rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def probe(root):
    from oa_human_corpus import public_features,telephone,canonical_hash
    from oa_public_feature_store import sha_array
    rows=json.loads((root/"samples.json").read_text())
    for i,r in enumerate(rows):
        pcm=(root/str(i)).read_bytes();rate=r["rate"]
        f=public_features(pcm,rate);seed=int(canonical_hash([r["lang"],r["id"],"phone12db"])[:8],16)
        tf=public_features(telephone(pcm,rate,seed),8000)
        if f is None or sha_array(f)!=r["featureSha256"] or tf is None or sha_array(tf)!=r["telephoneFeatureSha256"]:return 2
    return 0
def main():
    if len(sys.argv)==3 and sys.argv[1]=="--probe":return probe(Path(sys.argv[2]))
    p=argparse.ArgumentParser()
    for k in ("parent","cache","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args()
    if digest(a.parent/"weights.pt")!=PARENT or digest(a.parent/"old-index.json")!=INDEX:raise ValueError("Changed numerical probe parent")
    idx=json.loads((a.parent/"old-index.json").read_text())
    if digest(a.parent/"old-corpus-manifest.json")!=idx["corpusManifestSha256"]:raise ValueError("Changed numerical probe manifest")
    m=json.loads((a.parent/"old-corpus-manifest.json").read_text())
    from oa_human_corpus import np,download
    import pyarrow.parquet as pq
    import soundfile as sf
    a.cache.mkdir(parents=True,exist_ok=True);a.out.parent.mkdir(parents=True,exist_ok=True)
    source=next(s for s in m["sources"]["sources"] if s["lang"]=="en" and s["partition"]=="train")
    candidates=[r for r in m["records"] if r["sourceSha256"]==source["sha256"] and r["part"]=="train" and r["telephoneFeatureSha256"]]
    rows=[candidates[0],candidates[len(candidates)//2],candidates[-1]]
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);wanted={r["row"]:(i,r) for i,r in enumerate(rows)};found=set()
        path=download(source,a.cache);offset=-1
        for batch in pq.ParquetFile(path).iter_batches(batch_size=32,columns=["id","speaker_id","audio"]):
            for row in batch.to_pylist():
                offset+=1
                if offset not in wanted:continue
                i,r=wanted[offset];x,rate=sf.read(io.BytesIO(row["audio"]["bytes"]),dtype="float32",always_2d=True)
                pcm=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes()
                if x.shape[1]!=1 or str(row["id"])!=r["id"] or len(x)/rate!=r["seconds"] or hashlib.sha256(pcm).hexdigest()!=r["pcmSha256"]:raise ValueError("Changed probe original")
                rows[i]={**r,"rate":rate};(root/str(i)).write_bytes(pcm);found.add(i)
            if len(found)==len(rows):break
        if len(found)!=len(rows):raise ValueError("Missing training-only probe originals")
        (root/"samples.json").write_text(json.dumps(rows))
        # Discover available SIMD flags from the installed NumPy, not CPU assumptions.
        from numpy._core._multiarray_umath import __cpu_features__
        features=__cpu_features__
        flags=Path("/proc/cpuinfo").read_text().lower()
        cores=["","Haswell","Zen","SkylakeX","Cooperlake","Sandybridge","Nehalem"]
        if not features.get("AVX2"):cores=[x for x in cores if x not in ("Haswell","Zen","SkylakeX","Cooperlake")]
        if not features.get("AVX512F"):cores=[x for x in cores if x not in ("SkylakeX","Cooperlake")]
        if "avx512_bf16" not in flags:cores=[x for x in cores if x!="Cooperlake"]
        if not features.get("AVX"):cores=[x for x in cores if x!="Sandybridge"]
        avx512=",".join(k for k,v in features.items() if v and k.startswith("AVX512"))
        wide=",".join(k for k,v in features.items() if v and (k.startswith("AVX512") or k in ("AVX2","FMA3")))
        masks=list(dict.fromkeys(["",avx512,wide]))
        attempts=[];match=None
        for core in cores:
            for mask in masks:
                env={**os.environ,"OPENBLAS_NUM_THREADS":"1","OPENBLAS_CORETYPE":core,"NPY_DISABLE_CPU_FEATURES":mask}
                q=subprocess.run([sys.executable,__file__,"--probe",str(root)],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=45)
                attempts.append({"core":core,"disabled":mask,"exit":q.returncode})
                if q.returncode==0:match={"OPENBLAS_CORETYPE":core,"NPY_DISABLE_CPU_FEATURES":mask};break
            if match is not None:break
        report={"matched":match is not None,"parentWeightsSha256":PARENT,"parentStoreSha256":INDEX,"trainingProbeRows":len(rows),"attempts":attempts,"environment":match,"heldProbeRows":0}
        a.out.write_text(json.dumps(report,indent=2))
        print("OA_PUBLIC_NUMERIC_PROFILE "+json.dumps(report),flush=True)
        if match is None:raise ValueError("No exact numeric profile; no optimization, do not weaken feature hashes")
        with open(os.environ["GITHUB_ENV"],"a") as f:
            for k,v in match.items():f.write(k+"="+v+"\n")
    return 0
if __name__=="__main__":sys.exit(main())
