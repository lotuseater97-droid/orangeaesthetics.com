"""Measure a separate connected Windows diagnostic built from the exact existing package."""
import argparse,hashlib,json,os,shutil,subprocess,threading,time,zipfile
from pathlib import Path
import psutil
def sha(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def main():
    p=argparse.ArgumentParser()
    for k in ("package","frontend","en","es","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=False);root=a.out/"installed";root.mkdir()
    z=a.package/"oa-compact-windows-diagnostic.zip"
    if sha(z)!="39924fc8cdc353e11cb64bc6c6e6b154cfb9bffa086f77f68992249d97e9566e":raise ValueError("Changed preserved diagnostic ZIP")
    with zipfile.ZipFile(z) as q:
        if q.testzip() is not None or any(Path(n).is_absolute() or ".." in Path(n).parts for n in q.namelist()):raise ValueError("Invalid retained ZIP")
        q.extractall(root)
    app=root/"app";repo=Path(__file__).parent
    for n in ("oa_compact_connected_worker.py","oa_compact_connected.mjs","oa_phrase_frontend.py","store.mjs","engine.mjs","approved-catalog.mjs","staff.mjs","sms-fixture.mjs","sms-segments.mjs","voice-prompts.mjs"):
        shutil.copyfile(repo/n,app/n)
    f=a.frontend/"frontend.json"
    if sha(f)!="012ad00df83d29fe7e73088f26cf67e5bb3593ceae4c30d8163139594c12dcbb":raise ValueError("Changed approved frontend")
    m=json.loads(f.read_text(encoding="utf8"));m["questions"]=[]
    m["dataSha256"]=hashlib.sha256(json.dumps({k:m[k] for k in ("tokens","listenerTokens","questions","responses")},sort_keys=True,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
    (app/"responses.json").write_text(json.dumps(m,ensure_ascii=False,separators=(",",":")),encoding="utf8")
    node=Path(shutil.which("node") or "")
    if not node.is_file():raise ValueError("Missing pinned node")
    shutil.copyfile(node,root/"node.exe")
    if subprocess.check_output([str((root/"node.exe").resolve()),"--version"],text=True).strip()!="v22.14.0":raise ValueError("Changed pinned Node version")
    for q in root.rglob("__pycache__"):shutil.rmtree(q,ignore_errors=True)
    if any(q.suffix.lower() in (".pt",".pth",".parquet",".wav") for q in root.rglob("*") if q.is_file()):raise ValueError("Research payload in package")
    installed=sum(q.stat().st_size for q in root.rglob("*") if q.is_file())
    out=(a.out/"connected.json").resolve()
    env={k:v for k,v in os.environ.items() if not k.upper().startswith(("PYTHONPATH","PYTHONHOME","NODE_OPTIONS"))}
    proc=subprocess.Popen([str((root/"node.exe").resolve()),str((app/"oa_compact_connected.mjs").resolve()),"--synthetic-only",str(root.resolve()),str(a.en.resolve()),str(a.es.resolve()),str(out)],cwd=root,env=env)
    samples=[];cpus={};start=time.perf_counter()
    while proc.poll() is None:
        try:
            parent=psutil.Process(proc.pid);ps=[parent,*parent.children(recursive=True)];rss=0
            for q in ps:
                try:
                    rss+=q.memory_info().rss;c=q.cpu_times();cpus[q.pid]=max(cpus.get(q.pid,0),c.user+c.system)
                except (psutil.NoSuchProcess,psutil.AccessDenied):pass
            samples.append({"rss":rss,"processes":len(ps)})
        except (psutil.NoSuchProcess,psutil.AccessDenied):pass
        time.sleep(.02)
    if proc.wait()!=0 or not out.is_file() or not samples:raise ValueError("Connected diagnostic failed")
    result=json.loads(out.read_text(encoding="utf8"));result.update({"installedBytes":installed,"originalDiagnosticZipSha256":sha(z),"peakSampledProcessTreeRSSBytes":max(x["rss"] for x in samples),"maxProcesses":max(x["processes"] for x in samples),"samples":len(samples),"elapsedSeconds":time.perf_counter()-start,"sampledProcessCpuSeconds":sum(cpus.values()),"trainingFrameworkIncluded":False,"osNetworkIsolationProven":False})
    out.write_text(json.dumps(result,indent=2),encoding="utf8")
    print("OA_COMPACT_CONNECTED",{k:v for k,v in result.items() if k not in ("events","speech","synths")},flush=True)
if __name__=="__main__":main()
