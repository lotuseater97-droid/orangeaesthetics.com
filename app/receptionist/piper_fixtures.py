"""Generate only predefined synthetic test utterances using explicitly installed local Piper voices."""
import argparse
import hashlib
import io
import json
import subprocess
import time
import wave
from pathlib import Path

def validate_cases(raw, mode):
    cap = 256 if mode == "recognition" else 1200
    if not isinstance(raw,list) or not 1 <= len(raw) <= 100:
        raise ValueError("Invalid synthetic fixture list")
    for row in raw:
        if not isinstance(row,dict) or row.get("lang") not in ("en","es") or not isinstance(row.get("phrase"),str) or not 1 <= len(row["phrase"]) <= cap:
            raise ValueError("Invalid synthetic phrase")
    return raw

def generate(cases, voices, output, mode, voice_assets=None):
    duration_limit = 8 if mode == "recognition" else 75
    output.mkdir()
    records = []
    for i,row in enumerate(cases):
        start=time.perf_counter()
        wav=io.BytesIO()
        with wave.open(wav,"wb") as w:
            voices[row["lang"]].synthesize_wav(row["phrase"],w)
        result=subprocess.run(["ffmpeg","-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],input=wav.getvalue(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15,check=True).stdout
        if not result or len(result)%2 or len(result)>duration_limit*16000:
            raise ValueError("Synthetic fixture exceeds bounded telephone PCM")
        (output/f"{i}.pcm").write_bytes(result)
        records.append({"index":i,"lang":row["lang"],"sha256":hashlib.sha256(result).hexdigest(),"seconds":round(len(result)/16000,3),"generationMs":round((time.perf_counter()-start)*1000)})
    (output/"manifest.json").write_text(json.dumps({"synthetic":True,"mode":mode,"records":records,**({"voiceAssets":voice_assets} if voice_assets is not None else {})},indent=2),encoding="utf-8")
    print("PIPER_FIXTURES "+json.dumps({"mode":mode,"count":len(records),"maxGenerationMs":max(r["generationMs"] for r in records),"maxSeconds":max(r["seconds"] for r in records)}))

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--cases",required=True)
    p.add_argument("--out",required=True)
    p.add_argument("--en-voice",required=True)
    p.add_argument("--es-voice",required=True)
    p.add_argument("--mode",choices=("recognition","prompts"),required=True)
    args=p.parse_args()
    source=Path(args.cases)
    if source.stat().st_size>100000:
        p.error("Fixture list too large")
    cases=validate_cases(json.loads(source.read_text(encoding="utf-8")),args.mode)
    paths={lang:Path(path).resolve() for lang,path in (("en",args.en_voice),("es",args.es_voice))}
    for path in paths.values():
        if not path.is_file() or path.suffix!=".onnx" or not Path(str(path)+".json").is_file():
            p.error("Existing local Piper model and configuration required")
    from piper_tts import PiperVoice
    voices={lang:PiperVoice.load(str(path),use_cuda=False) for lang,path in paths.items()}
    assets = {}
    for lang,path in paths.items():
        with path.open("rb") as f:
            digest = hashlib.file_digest(f,"sha256").hexdigest()
        with Path(str(path)+".json").open("rb") as f:
            config_digest = hashlib.file_digest(f,"sha256").hexdigest()
        assets[lang]={"name":path.name,"sha256":digest,"configSha256":config_digest}
    generate(cases,voices,Path(args.out),args.mode,assets)
if __name__=="__main__":
    main()
