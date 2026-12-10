"""Diagnostic-only custom model worker. One local model per language, no Vosk."""
import argparse
import hashlib
import json
import sys
import time
from pathlib import Path
from custom_speech import LANGS, load_model, recognize
from whisper_worker import decode, emit, MAX_LINE

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--en-model",required=True)
    p.add_argument("--es-model",required=True)
    args=p.parse_args()
    paths={lang:Path(getattr(args,lang+"_model")).resolve() for lang in LANGS}
    # Training artifacts supply a manifest; validate both model hashes before loading.
    if paths["en"].parent!=paths["es"].parent:
        p.error("One explicit local model bundle required")
    manifest=json.loads((paths["en"].parent/"manifest.json").read_text(encoding="utf8"))
    if manifest.get("synthetic") is not True:
        p.error("Synthetic model bundle required")
    for lang,path in paths.items():
        if path.stat().st_size>25*1024*1024 or hashlib.sha256(path.read_bytes()).hexdigest()!=manifest["languages"][lang]["weightsSha256"]:
            p.error("Model bundle checksum mismatch")
    models={lang:load_model(path,lang) for lang,path in paths.items()}
    emit({"ready":True,"synthetic":True,"missing":{},"model":"oa-custom-v1-diagnostic"})
    while True:
        line=sys.stdin.buffer.readline(MAX_LINE+1)
        if not line or len(line)>MAX_LINE or not line.endswith(b"\n"):
            return
        req=None
        try:
            req=json.loads(line)
            pcm,rate=decode(req)
            if req.get("conditioning","raw")!="raw" or req.get("decoding","guided")!="guided":
                raise ValueError("Unsupported custom diagnostic mode")
            start=time.perf_counter()
            result=recognize(pcm,rate,req["lang"],req["context"],models[req["lang"]])
            result["inferenceMs"]=round((time.perf_counter()-start)*1000,3)
            if sys.platform.startswith("linux"):
                import resource
                usage=resource.getrusage(resource.RUSAGE_SELF)
                result["peakRssKiB"]=usage.ru_maxrss
                result["cpuSeconds"]=round(usage.ru_utime+usage.ru_stime,3)
            emit({"id":req["id"],"ok":True,"result":result})
        except Exception:
            emit({"id":req.get("id") if isinstance(req,dict) else None,"ok":False})
if __name__=="__main__":
    main()
