"""Persistent offline ASR worker. Synthetic fixtures only; no sockets or model downloads."""
import argparse
import audioop
import base64
import io
import json
import os
import sys
import wave
from vosk_adapter import recognize_wav
from speech_grammar import grammar_for
from pcm_conditioning import condition_pcm

MAX_LINE = 350000

def pcm_wav(pcm, rate):
    if not isinstance(pcm, bytes) or rate not in (8000, 16000) or not 0 < len(pcm) <= rate * 2 * 8 or len(pcm) % 2:
        raise ValueError("Invalid PCM turn")
    if rate == 8000:
        pcm, _ = audioop.ratecv(pcm, 2, 1, 8000, 16000, None)
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(pcm)
    out.seek(0)
    return out

def handle_request(req, factories):
    if not isinstance(req, dict) or req.get("synthetic") is not True:
        raise ValueError("Synthetic input required")
    if type(req.get("id")) is not int or req["id"] < 1:
        raise ValueError("Invalid request ID")
    if req.get("lang") not in factories or type(req.get("rate")) is not int or not isinstance(req.get("pcm"), str):
        raise ValueError("Invalid ASR request")
    pcm = base64.b64decode(req["pcm"], validate=True)
    context = req.get("context", "legacy")
    if context not in ("legacy", "menu", "price", "service", "restricted"):
        raise ValueError("Invalid speech context")
    decoding = req.get("decoding", "guided")
    if decoding not in ("guided", "unconstrained") or decoding == "unconstrained" and context not in ("menu", "price", "service"):
        raise ValueError("Invalid experimental decoding mode")
    key = (req["lang"], "unconstrained") if decoding == "unconstrained" else req["lang"] if context == "legacy" else (req["lang"], context)
    if key not in factories:
        raise ValueError("Speech context unavailable")
    profile=req.get("conditioning", "raw")
    if profile not in ("raw","quiet-gate") or profile!="raw" and context not in ("menu","price","service"):
        raise ValueError("Invalid guided conditioning profile")
    if decoding=="unconstrained" and profile!="raw":
        raise ValueError("Unconstrained candidate requires raw PCM")
    if profile=="quiet-gate":
        pcm=condition_pcm(pcm,req["rate"])
    return recognize_wav(pcm_wav(pcm, req["rate"]), factories[key], synthetic=True)

def emit(value):
    print(json.dumps(value, ensure_ascii=True, separators=(",", ":")), flush=True)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--synthetic", action="store_true", required=True)
    p.add_argument("--en-model", required=True)
    p.add_argument("--es-model", required=True)
    args = p.parse_args()
    if not all(os.path.isdir(x) for x in (args.en_model, args.es_model)):
        p.error("Both local model folders must exist")
    from vosk import Model, KaldiRecognizer, SetLogLevel
    SetLogLevel(-1)
    factories = {}
    missing_words = {}
    for lang, path in (("en", args.en_model), ("es", args.es_model)):
        model = Model(path)
        grammar, missing = grammar_for(model, lang)
        missing_words[lang] = missing
        factories[lang] = lambda rate, m=model, g=grammar: KaldiRecognizer(m, rate, g)
        factories[(lang, "unconstrained")] = lambda rate, m=model: KaldiRecognizer(m, rate)
        for context in ("menu", "price", "service", "restricted"):
            guided, _ = grammar_for(model, lang, context)
            factories[(lang, context)] = lambda rate, m=model, g=guided: KaldiRecognizer(m, rate, g)
    emit({"ready": True, "synthetic": True, "missing": missing_words})
    while True:
        line = sys.stdin.buffer.readline(MAX_LINE + 1)
        if not line:
            return
        if len(line) > MAX_LINE or not line.endswith(b"\n"):
            return
        req = None
        try:
            req = json.loads(line)
            result = handle_request(req, factories)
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
