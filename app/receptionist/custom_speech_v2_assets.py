"""Explicit disposable synthetic training asset fetch, not runtime code."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

ROOT = "https://huggingface.co/rhasspy/piper-voices"
SOURCE = Path(__file__).with_name("custom_speech_v2_voices.json")
ASSETS = json.loads(SOURCE.read_text(encoding="utf8"))
RESERVED = {"en_US-norman-medium","es_MX-claude-high"}

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def validate_plan():
    assert not RESERVED.intersection(ASSETS)
    for name,item in ASSETS.items():
        assert re.fullmatch("[a-f0-9]{40}",item["revision"])
        assert item["lang"] in ("en","es")
        assert not set(item["train"]).intersection(item["dev"])
        assert item["train"] or item["dev"]
        assert len(set(item["train"]+item["dev"]))==len(item["train"]+item["dev"])
        assert item["sha256"] is None or re.fullmatch("[a-f0-9]{64}",item["sha256"])

def fetch(out):
    validate_plan()
    out.mkdir(parents=True,exist_ok=False)
    manifest={}
    for name,item in ASSETS.items():
        rev,folder=item["revision"],item["folder"]
        expected=item["sha256"]
        if expected is None:
            # Source model was retrained at this immutable commit. Fetch its
            # published LFS metadata, not a mutable main-branch model.
            url=f"https://huggingface.co/api/models/rhasspy/piper-voices/tree/{rev}/{folder}"
            raw=subprocess.check_output(["curl","--fail","--silent","--show-error","--location","--max-time","30",url])
            listing=json.loads(raw)
            entry=next(x for x in listing if x["path"]==f"{folder}/{name}.onnx")
            expected=entry["lfs"].get("oid") or entry["lfs"].get("sha256")
            if not re.fullmatch("[a-f0-9]{64}",expected or ""):
                raise ValueError("Missing immutable upstream LFS SHA256")
        for source,destination in [(name+".onnx",name+".onnx"),(name+".onnx.json",name+".onnx.json"),("MODEL_CARD",name+".MODEL_CARD")]:
            subprocess.run(["curl","--fail","--silent","--show-error","--location","--retry","2",
                            "--max-time","180","--max-filesize","150000000","-o",str(out/destination),
                            f"{ROOT}/resolve/{rev}/{folder}/{source}"],check=True)
        path=out/(name+".onnx")
        if digest(path)!=expected:
            raise ValueError("Voice model SHA256 mismatch: "+name)
        config=json.loads((out/(name+".onnx.json")).read_text(encoding="utf8"))
        if any(type(s) is not int or not 0<=s<config["num_speakers"] for s in item["train"]+item["dev"]):
            raise ValueError("Invalid planned speaker identity: "+name)
        manifest[name]={**item,"sha256":expected,"configSha256":digest(out/(name+".onnx.json")),
                        "cardSha256":digest(out/(name+".MODEL_CARD")),"numSpeakers":config["num_speakers"]}
        print("CUSTOM_V2_VOICE "+json.dumps({"name":name,**manifest[name]}),flush=True)
    (out/"assets.json").write_text(json.dumps(manifest,indent=2),encoding="utf8")
    return manifest

def verify(root):
    validate_plan()
    manifest=json.loads((root/"assets.json").read_text(encoding="utf8"))
    if set(manifest)!=set(ASSETS):
        raise ValueError("Invalid voice bundle")
    for name,planned in ASSETS.items():
        row=manifest[name]
        for k,v in planned.items():
            if v is not None and row.get(k)!=v:
                raise ValueError("Changed voice plan")
        for suffix,k in ((".onnx","sha256"),(".onnx.json","configSha256"),(".MODEL_CARD","cardSha256")):
            if not re.fullmatch("[a-f0-9]{64}",row[k]) or digest(root/(name+suffix))!=row[k]:
                raise ValueError("Changed training voice asset")
    return manifest

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--out",type=Path,required=True)
    fetch(p.parse_args().out)
