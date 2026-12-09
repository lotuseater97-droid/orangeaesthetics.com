"""Spanish-only streaming Zipformer diagnostic over bounded synthetic turns.
No runtime activation, automatic downloads, or calibrated-confidence claims.
"""
import argparse
import audioop
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from parakeet_worker import ASSETS, ELIGIBLE, empty, inspect_result
from whisper_worker import decode, emit, MAX_LINE

def inspect_online(result):
    # The upstream online greedy decoder computes log-softmax for each emitted token.
    # Never interpret absent scores or the name 'ys_probs' as certainty.
    return inspect_result(SimpleNamespace(text=getattr(result, "text", None),
        tokens=getattr(result, "tokens", None), ys_log_probs=getattr(result, "ys_probs", None)))

def handle(req, recognizer):
    pcm, rate = decode(req)
    if req["lang"] != "es" or req.get("context") not in ELIGIBLE:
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
    # Fixed trailing silence for online chunk flush, not an extra utterance.
    stream.accept_waveform(16000, np.zeros(6400, dtype=np.float32))
    stream.input_finished()
    steps = 0
    while recognizer.is_ready(stream):
        if steps >= 128:
            raise RuntimeError("Streaming chunk limit exceeded")
        recognizer.decode_stream(stream)
        steps += 1
    return inspect_online(recognizer.get_result_all(stream))

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic", action="store_true", required=True)
    p.add_argument("--en-model", required=True)
    p.add_argument("--es-model", required=True)
    args = p.parse_args()
    root = Path(args.es_model).resolve()
    if root != Path(args.en_model).resolve() or not all((root / f).is_file() for f in ASSETS):
        p.error("Explicit identical local diagnostic model directories required")
    import sherpa_onnx
    recognizer = sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=str(root / ASSETS[3]), encoder=str(root / ASSETS[0]),
        decoder=str(root / ASSETS[1]), joiner=str(root / ASSETS[2]),
        num_threads=2, sample_rate=16000, feature_dim=80,
        decoding_method="greedy_search", provider="cpu", enable_endpoint_detection=False)
    emit({"ready": True, "synthetic": True, "missing": {}, "model": "zipformer-es-int8-diagnostic"})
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
