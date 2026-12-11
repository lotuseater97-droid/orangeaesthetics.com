"""Build a portable, model-pinned synthetic voice lab. No corpus or teachers."""
import argparse,base64,hashlib,json,shutil,subprocess,zipfile
from pathlib import Path
from oa_sequence import digest
PIN_ASR={"hearing-current":"31cd2f40551461c9329ff965530c66d18f8ae9eec6b4989bffd2efaec4d85166","hearing-previous":"89b336644a46f47b0c122c6ef66b6fc839dab846873bbea6917360ad5ab05059"}
PIN_VOICE={"voice-current":"6daf493162e3aceeda504afe8e76932358e20729e13290beabe7986f01a80f2e","voice-previous":"77995bdb0acbc38be9b18ec34f062b27ef778b46dddeda137b92cefed5eb12ad"}
PIN_EXP={"en-v1":"f07900f46d4df2752907115e1710c44ef970c130f8cf97f7c09a9c39d25fb429","es-v1":"abeb1a2b4ccaa22ef7a662d12d66373bd6ff97e2a064af529ad961ac720256a9","en-v2":"f2a75cca5e8bd86db360f3f0d6e3fd65c2411e375499ab2089aa667d2a35f59a","es-v2":"c34b282137f664c1dd74b74fcb5d9e249562f0976d648857adb6bc86dacf70d7"}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--inputs",type=Path,required=True);p.add_argument("--out",type=Path,required=True);p.add_argument("--zip",type=Path,required=True);a=p.parse_args()
    source=Path(__file__).resolve().parent;repo=source.parent.parent
    a.out.mkdir(parents=True,exist_ok=False);app=a.out/"app";app.mkdir();models=a.out/"models";models.mkdir()
    # Source modules only from the tracked receptionist tree; no credentials,
    # databases, binary teachers, generated media or whole training corpora.
    names=subprocess.check_output(["git","-C",str(repo),"ls-files","-z","--","app/receptionist"]).decode().split("\0")
    for name in names:
        if not name:continue
        f=repo/name
        if f.parent==source and f.suffix in (".py",".mjs",".js",".json",".html") and f.is_file() and not f.is_symlink():
            shutil.copyfile(f,app/f.name)
    for name in ("Setup.cmd","Run.cmd","README.txt"):
        shutil.copyfile(source/"voice-lab-package"/name,a.out/name)
    shutil.copyfile(source/"voice-lab-package"/"launch.mjs",a.out/"launch.mjs")
    def copy(name,files):
        root=a.inputs/name;target=models/name;target.mkdir()
        for filename in files:
            f=root/filename
            if not f.is_file() or f.is_symlink():raise ValueError("Missing pinned input "+str(f))
            shutil.copyfile(f,target/filename)
        return target
    for name,expected in PIN_ASR.items():
        root=copy(name,("manifest.json","weights.pt"));m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
        if m.get("synthetic") is not True or m.get("diagnosticOnly") is not True or m["weightsSha256"]!=expected or digest(root/"weights.pt")!=expected:raise ValueError("Wrong acoustic model")
    for name,expected in PIN_VOICE.items():
        root=copy(name,("manifest.json","acoustic.onnx","vocoder.onnx","phase.onnx"));m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
        if m.get("synthetic") is not True or m["acousticSha256"]!=expected or any(digest(root/(k+".onnx"))!=m[k+"OnnxSha256"] for k in ("acoustic","vocoder","phase")):raise ValueError("Wrong voice export")
    plan=copy("frontend",("frontend.json",))
    if digest(plan/"frontend.json")!="012ad00df83d29fe7e73088f26cf67e5bb3593ceae4c30d8163139594c12dcbb":raise ValueError("Wrong phonetic frontend")
    lang=copy("language",("model.json",));m=json.loads((lang/"model.json").read_text(encoding="utf8"))
    if m["weightsSha256"]!="dea19ba1808ac060ccd29e1be21b5127c4c64684f26598bf85628b844933d777" or hashlib.sha256(base64.b64decode(m["weights"],validate=True)).hexdigest()!=m["weightsSha256"]:raise ValueError("Wrong language weights")
    for name,expected in PIN_EXP.items():
        root=copy(name,("manifest.json","plan.json"));m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
        if digest(root/"manifest.json")!=expected or digest(root/"plan.json")!=m["planSha256"] or m.get("complete") is not True:raise ValueError("Wrong expansion plan")
    fixtures=a.inputs/"fixtures";m=json.loads((fixtures/"manifest.json").read_text(encoding="utf8"))
    if m["synthetic"] is not True or len(m["rows"])!=6:raise ValueError("Invalid synthetic fixtures")
    dst=a.out/"fixtures";dst.mkdir();shutil.copyfile(fixtures/"manifest.json",dst/"manifest.json")
    for row in m["rows"]:
        name=row["file"]
        if Path(name).name!=name or row["rate"]!=8000 or digest(fixtures/name)!=row["sha256"]:raise ValueError("Invalid fixture identity")
        shutil.copyfile(fixtures/name,dst/name)
    files={p.relative_to(a.out).as_posix():digest(p) for p in sorted(a.out.rglob("*")) if p.is_file()}
    m={"synthetic":True,"diagnosticOnly":True,"source":subprocess.check_output(["git","-C",str(repo),"rev-parse","HEAD"]).decode().strip(),"files":files,"hearing":PIN_ASR,"voice":PIN_VOICE,"expansions":PIN_EXP}
    (a.out/"PACKAGE-MANIFEST.json").write_text(json.dumps(m,indent=2),encoding="utf8")
    with zipfile.ZipFile(a.zip,"w",zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for f in sorted(a.out.rglob("*")):
            if f.is_file():z.write(f,"Orange-Aesthetics-Voice-Lab/"+f.relative_to(a.out).as_posix())
    print("OA_VOICE_LAB_PACKAGE "+json.dumps({"source":m["source"],"files":len(files),"bytes":a.zip.stat().st_size,"sha256":digest(a.zip),"hearing":PIN_ASR,"voice":PIN_VOICE}),flush=True)
if __name__=="__main__":main()
