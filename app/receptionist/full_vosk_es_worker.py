"""Diagnostic only: Spanish full-size Vosk static-graph recognition.
Explicit local model, synthetic audio only, no runtime download or promotion.
"""
import argparse
import audioop
import io
import json
import sys
import wave
from pathlib import Path
from vosk_adapter import recognize_wav
from whisper_worker import decode, emit, MAX_LINE

ELIGIBLE = ("menu", "price", "service")

def empty(state):
    return {"synthetic": True, "text": "", "confidence": 0.0, "confidenceState": state}

def handle(req, factory):
    pcm, rate = decode(req)
    if req["lang"] != "es" or req.get("context") not in ELIGIBLE:
        return empty("restricted")
    if req.get("conditioning", "raw") != "raw" or req.get("decoding", "guided") != "guided":
        raise ValueError("Unsupported full-model diagnostic mode")
    if audioop.rms(pcm, 2) < 120:
        return empty("silence")
    if rate == 8000:
        pcm, _ = audioop.ratecv(pcm, 2, 1, 8000, 16000, None)
    wav = io.BytesIO()
    with wave.open(wav, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(16000)
        out.writeframes(pcm)
    wav.seek(0)
    # No forced vocabulary or unsupported dynamic grammar for the full static graph.
    result = recognize_wav(wav, factory, synthetic=True)
    result["confidenceState"] = ("word-confidence" if result["text"] and result["confidence"] > 0
                                 else "zero-or-unavailable" if result["text"] else "empty")
    return result

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic", action="store_true", required=True)
    p.add_argument("--en-model", required=True)
    p.add_argument("--es-model", required=True)
    args = p.parse_args()
    root = Path(args.es_model).resolve()
    if root != Path(args.en_model).resolve() or not all((root / f).is_file() for f in ("am/final.mdl", "conf/model.conf", "graph/HCLG.fst")):
        p.error("Explicit identical local full Spanish static-graph model folders required")
    from vosk import Model, KaldiRecognizer, SetLogLevel
    SetLogLevel(-1)
    model = Model(str(root))
    factory = lambda rate: KaldiRecognizer(model, rate)
    emit({"ready": True, "synthetic": True, "missing": {}, "model": "vosk-full-es-static-diagnostic"})
    while True:
        line = sys.stdin.buffer.readline(MAX_LINE + 1)
        if not line or len(line) > MAX_LINE or not line.endswith(b"\n"):
            return
        req = None
        try:
            req = json.loads(line)
            result = handle(req, factory)
            if sys.platform.startswith("linux"):
                import resource
                usage = resource.getrusage(resource.RUSAGE_SELF)
                result["peakRssKiB"] = usage.ru_maxrss
                result["cpuSeconds"] = round(usage.ru_utime + usage.ru_stime, 3)
            emit({"id": req["id"], "ok": True, "result": result})
        except Exception:
            emit({"id": req.get("id") if isinstance(req, dict) else None, "ok": False})

if __name__ == "__main__":
    main()
