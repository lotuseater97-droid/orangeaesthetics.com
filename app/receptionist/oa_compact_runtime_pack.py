"""Build a self-contained diagnostic Windows runtime using the installed pinned
CPython distribution and explicitly pinned inference wheels. No training data,
optimizers, training frameworks or original application files."""
import argparse,json,shutil,subprocess,sys,zipfile
from pathlib import Path
def main():
    p=argparse.ArgumentParser();p.add_argument("--models",type=Path,required=True);p.add_argument("--out",type=Path,required=True);p.add_argument("--report",type=Path,required=True);p.add_argument("--zip",type=Path,required=True);a=p.parse_args()
    if sys.platform!="win32" or sys.version_info[:3]!=(3,11,9):raise ValueError("Require pinned Windows CPython")
    root=a.out;root.mkdir(parents=True,exist_ok=False);base=Path(sys.base_prefix)
    for pattern in ("python.exe","python3.dll","python311.dll","vcruntime*.dll","LICENSE.txt"):
        for f in base.glob(pattern):shutil.copyfile(f,root/f.name)
    if not (root/"python.exe").exists() or not (root/"python311.dll").exists():raise ValueError("Missing portable interpreter")
    shutil.copytree(base/"DLLs",root/"DLLs")
    shutil.copytree(base/"Lib",root/"Lib",ignore=shutil.ignore_patterns("site-packages","__pycache__","test","tests","idlelib","ensurepip","tkinter","turtledemo"))
    (root/"python311._pth").write_text("Lib\nDLLs\n.\ndeps\napp\n",encoding="ascii")
    deps=root/"deps";subprocess.run([sys.executable,"-m","pip","install","--only-binary=:all:","--no-deps","--target",str(deps),"numpy==2.2.6","onnxruntime==1.20.1","psutil==6.1.1","coloredlogs==15.0.1","humanfriendly==10.0","flatbuffers==24.3.25","packaging==24.2","protobuf==5.29.3","sympy==1.13.3","mpmath==1.3.0"],check=True)
    app=root/"app";app.mkdir()
    for name in ("oa_compact_runtime_probe.py","oa_voice_continue_runtime.py","oa_voice_runtime.py","oa_voice_math.py","oa_sequence.py","custom_speech.py","guided-phrases.json"):
        shutil.copyfile(Path(__file__).with_name(name),app/name)
    shutil.copytree(a.models,root/"models")
    readme="Diagnostic-only offline CPU probe. No call handling or patient data. Run: python.exe app/oa_compact_runtime_probe.py --synthetic-only --models models --out probe-result.json\n"
    (root/"README.txt").write_text(readme,encoding="utf8")
    subprocess.run([str(root.resolve()/"python.exe"),str(app.resolve()/"oa_compact_runtime_probe.py"),"--synthetic-only","--models",str((root/"models").resolve()),"--out",str(a.report.resolve())],check=True,cwd=root)
    for p in list(root.rglob("__pycache__")):shutil.rmtree(p,ignore_errors=True)
    files=[f for f in root.rglob("*") if f.is_file()]
    forbidden={"torch","tensorflow","transformers","pyarrow","scipy","whisper","piper_tts","vosk","kokoro"}
    if any(f.suffix in (".pt",".pth",".parquet",".wav") and f.name!="python311._pth" for f in files) or any(x.name in forbidden for x in deps.iterdir()):raise ValueError("Research file in operational probe")
    with zipfile.ZipFile(a.zip,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for f in files:z.write(f,f.relative_to(root).as_posix())
    m=json.loads(a.report.read_text(encoding="utf8"));m.update({"installedBytes":sum(f.stat().st_size for f in files),"compressedPortableZipBytes":a.zip.stat().st_size,"installedFiles":len(files),"includedPythonVersion":sys.version,"installerIsPortableDiagnosticZip":True})
    a.report.write_text(json.dumps(m,indent=2),encoding="utf8");print("OA_COMPACT_WINDOWS_PACKAGE",json.dumps(m),flush=True)
if __name__=="__main__":main()
