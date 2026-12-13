"""Build a self-contained diagnostic Windows runtime using the installed pinned
CPython distribution and explicitly pinned inference wheels. No training data,
optimizers, training frameworks or original application files."""
import argparse,hashlib,json,shutil,subprocess,sys,zipfile,tempfile,os
from pathlib import Path
MODEL_MANIFEST="5537911c38ea8b79a63fba881df18685ced9fab36cb2fc2ddfa02e42918f2279"
BLOCKED={".pt",".pth",".parquet",".wav"}
FORBIDDEN={"torch","tensorflow","transformers","pyarrow","scipy","whisper","piper_tts","vosk","kokoro"}
def sha(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def clean(root):
    # Strip unwanted data shipped inside interpreter/dependency distributions.
    # Never silently drop anything from our own model or application payload.
    removed=[]
    for p in list(root.rglob("*")):
        if p.is_symlink():raise ValueError("Symlink in portable package")
        if p.is_file() and p.suffix.lower() in BLOCKED:
            rel=p.relative_to(root)
            if rel.parts[0] not in ("Lib","deps"):
                raise ValueError("Research file in protected application/model payload: "+rel.as_posix())
            removed.append({"file":rel.as_posix(),"bytes":p.stat().st_size,"sha256":sha(p)})
            p.unlink()
    verify(root)
    return sorted(removed,key=lambda x:x["file"])
def verify(root):
    bad=[p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_symlink() or (p.is_file() and p.suffix.lower() in BLOCKED)]
    deps=root/"deps"
    bad += [p.relative_to(root).as_posix() for p in deps.iterdir() if p.name.casefold() in FORBIDDEN or any(p.name.casefold().startswith(x+"-") for x in FORBIDDEN)]
    if bad:raise ValueError("Forbidden packaged paths: "+json.dumps(sorted(bad)))
    return [p for p in root.rglob("*") if p.is_file()]
def model_files(root):
    if sha(root/"manifest.json")!=MODEL_MANIFEST:raise ValueError("Changed selected inference manifest")
    m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    expected={"manifest.json","voice/manifest.json",*m["modelFiles"]}
    actual={p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()}
    if actual!=expected or any(p.is_symlink() for p in root.rglob("*")):raise ValueError("Unexpected selected inference files")
    if any((root/n).stat().st_size!=v["bytes"] or sha(root/n)!=v["sha256"] for n,v in m["modelFiles"].items()):raise ValueError("Changed exact inference payload")
    return m
def run_probe(root,report):
    # Isolated interpreter; no site import via ._pth; no external models or Python network calls.
    exe=root.resolve()/"python.exe";app=root.resolve()/"app"
    subprocess.run([str(exe),str(app/"oa_compact_offline_launcher.py"),"--synthetic-only","--models",str((root/"models").resolve()),"--out",str(report.resolve())],check=True,cwd=root,env={k:v for k,v in os.environ.items() if not k.upper().startswith(("PYTHONPATH","PYTHONHOME"))})
    z=json.loads(report.read_text(encoding="utf8"))
    if z["loadedTrainingFramework"] is not False or z["canExecute"] is not False or z["promotionAllowed"] is not False or z["totalParameters"]!=3115025 or z["modelBytes"]!=12537181:raise ValueError("Invalid measured probe")
    return z
def main():
    p=argparse.ArgumentParser();p.add_argument("--models",type=Path,required=True);p.add_argument("--out",type=Path,required=True);p.add_argument("--report",type=Path,required=True);p.add_argument("--zip",type=Path,required=True);a=p.parse_args()
    if sys.platform!="win32" or sys.version_info[:3]!=(3,11,9):raise ValueError("Require pinned Windows CPython")
    model_files(a.models);root=a.out;root.mkdir(parents=True,exist_ok=False);base=Path(sys.base_prefix)
    for pattern in ("python.exe","python3.dll","python311.dll","vcruntime*.dll","LICENSE.txt"):
        for f in base.glob(pattern):shutil.copyfile(f,root/f.name)
    if not (root/"python.exe").exists() or not (root/"python311.dll").exists():raise ValueError("Missing portable interpreter")
    shutil.copytree(base/"DLLs",root/"DLLs")
    shutil.copytree(base/"Lib",root/"Lib",ignore=shutil.ignore_patterns("site-packages","__pycache__","test","tests","idlelib","ensurepip","tkinter","turtledemo"))
    (root/"python311._pth").write_text("Lib\nDLLs\n.\ndeps\napp\n",encoding="ascii")
    deps=root/"deps";subprocess.run([sys.executable,"-m","pip","install","--only-binary=:all:","--no-deps","--no-compile","--target",str(deps),"numpy==2.2.6","onnxruntime==1.20.1","psutil==6.1.1","coloredlogs==15.0.1","humanfriendly==10.0","flatbuffers==24.3.25","packaging==24.2","protobuf==5.29.3","sympy==1.13.3","mpmath==1.3.0"],check=True)
    app=root/"app";app.mkdir()
    for name in ("oa_compact_runtime_probe.py","oa_compact_offline_launcher.py","oa_voice_continue_runtime.py","oa_voice_runtime.py","oa_voice_math.py","oa_sequence.py","custom_speech.py","guided-phrases.json"):
        shutil.copyfile(Path(__file__).with_name(name),app/name)
    shutil.copytree(a.models,root/"models")
    readme="Diagnostic-only offline CPU probe. No call handling or patient data. Run: python.exe app/oa_compact_offline_launcher.py --synthetic-only --models models --out probe-result.json\n"
    (root/"README.txt").write_text(readme,encoding="utf8")
    removed=clean(root)
    print("OA_REMOVED_UNUSED_DEPENDENCY_DATA",json.dumps(removed),flush=True)
    model_files(root/"models")
    m=run_probe(root,a.report)
    for p in list(root.rglob("__pycache__")):shutil.rmtree(p,ignore_errors=True)
    files=verify(root);installed={p.relative_to(root).as_posix():{"bytes":p.stat().st_size,"sha256":sha(p)} for p in files}
    with zipfile.ZipFile(a.zip,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for f in files:z.write(f,f.relative_to(root).as_posix())
    with tempfile.TemporaryDirectory(prefix="oa-compact-extracted-") as tmp:
        extracted=Path(tmp)/"package";extracted.mkdir()
        with zipfile.ZipFile(a.zip) as z:
            if z.testzip() is not None or set(z.namelist())!=set(installed) or len(z.namelist())!=len(installed):raise ValueError("Changed portable archive")
            z.extractall(extracted)
        if any((extracted/n).stat().st_size!=v["bytes"] or sha(extracted/n)!=v["sha256"] for n,v in installed.items()):raise ValueError("Extracted file mismatch")
        model_files(extracted/"models");verify(extracted)
        extracted_report=Path(tmp)/"recheck.json";again=run_probe(extracted,extracted_report)
    m.update({"installedBytes":sum(f["bytes"] for f in installed.values()),"compressedPortableZipBytes":a.zip.stat().st_size,"portableZipSha256":sha(a.zip),"installedFiles":len(files),"includedPythonVersion":sys.version,"installerIsPortableDiagnosticZip":True,"removedDependencyData":removed,"isolatedPythonNetworkAudit":True,"nativeNetworkIsolationProven":False,"extractedPackageVerified":True,"extractedProbe":again,"modelManifestSha256":MODEL_MANIFEST,"completeOperationalReceptionist":False})
    a.report.write_text(json.dumps(m,indent=2),encoding="utf8");print("OA_COMPACT_WINDOWS_PACKAGE",json.dumps(m),flush=True)
if __name__=="__main__":main()
