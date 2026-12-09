"""Synthetic benchmark only: pinned local Parakeet TDT CPU inference.
Never used by the receptionist runtime. Token scores are diagnostic, not calibrated.
"""
import argparse
import audioop
import json
import math
import sys
from pathlib import Path
from whisper_worker import decode, emit, MAX_LINE

ASSETS = ("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt")
ELIGIBLE = ("menu", "price", "service")

def empty(state="empty"):
    return {"synthetic": True, "text": "", "confidence": 0.0,
            "confidenceState": state, "tokenCount": 0, "scoreCount": 0}

def inspect_result(result):
    """Require one finite nonpositive natural log probability per emitted token."""
    text = getattr(result, "text", None)
    tokens = getattr(result, "tokens", None)
    scores = getattr(result, "ys_log_probs", None)
    if not isinstance(text, str) or not text.strip():
        return empty()
    if len(text) > 256 or any(x in text.lower() for x in ("[unk]", "<unk>", "<|")):
        return empty("invalid-text")
    count = len(tokens) if isinstance(tokens, (list, tuple)) else 0
    n = len(scores) if isinstance(scores, (list, tuple)) else 0
    base = {"synthetic": True, "text": text.strip(), "confidence": 0.0,
            "confidenceState": "unavailable", "tokenCount": count, "scoreCount": n}
    if not count or count != n or not all(isinstance(t, str) and t and t.lower() not in ("[unk]", "<unk>") for t in tokens):
        return base
    if not all(type(s) in (float, int) and math.isfinite(s) and s <= 0 for s in scores):
        return {**base, "confidenceState": "invalid"}
    return {**base, "confidence": math.exp(min(scores)), "confidenceState": "token-log-probability"}

def handle(req, recognizer):
    pcm, rate = decode(req)
    if req.get("context") not in ELIGIBLE:
        return empty("restricted")
    if req.get("conditioning", "raw") != "raw" or req.get("decoding", "guided") != "guided":
        raise ValueError("Unsupported experimental mode")
    if audioop.rms(pcm, 2) < 120:
        return empty("silence")
    if rate == 8000:
        pcm, _ = audioop.ratecv(pcm, 2, 1, 8000, 16000, None)
    import numpy as np
    audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    stream = recognizer.create_stream()
    stream.accept_waveform(16000, audio)
    recognizer.decode_stream(stream)
    return inspect_result(stream.result)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic", action="store_true", required=True)
    p.add_argument("--en-model", required=True)
    p.add_argument("--es-model", required=True)
    args = p.parse_args()
    root = Path(args.en_model).resolve()
    if root != Path(args.es_model).resolve() or not all((root / f).is_file() for f in ASSETS):
        p.error("Explicit identical local multilingual model directories required")
    import sherpa_onnx
    recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=str(root / ASSETS[0]), decoder=str(root / ASSETS[1]),
        joiner=str(root / ASSETS[2]), tokens=str(root / ASSETS[3]),
        model_type="nemo_transducer", feature_dim=128, sample_rate=16000,
        num_threads=2, provider="cpu", decoding_method="greedy_search")
    emit({"ready": True, "synthetic": True, "missing": {}, "model": "parakeet-tdt-v3-int8-diagnostic"})
    while True:
        line = sys.stdin.buffer.readline(MAX_LINE + 1)
        if not line or len(line) > MAX_LINE or not line.endswith(b"\n"):
            return
        req = None
        try:
            req = json.loads(line)
            result = handle(req, recognizer)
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
