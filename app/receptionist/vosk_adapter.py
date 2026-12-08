"""Offline synthetic WAV recognizer adapter. No live audio, networking or model download."""
import argparse
import json
import math
import os
import sys
import wave

def recognize_wav(path, recognizer_factory, synthetic=False):
    if synthetic is not True:
        raise ValueError("Explicit synthetic audio flag required")
    with wave.open(str(path) if isinstance(path, (str, os.PathLike)) else path, "rb") as audio:
        rate = audio.getframerate()
        if audio.getnchannels() != 1 or audio.getsampwidth() != 2 or rate not in (8000, 16000) or audio.getcomptype() != "NONE":
            raise ValueError("Expected mono 16-bit PCM WAV at 8 or 16 kHz")
        if not 0 < audio.getnframes() <= rate * 20:
            raise ValueError("Expected 0-20 seconds of synthetic audio")
        recognizer = recognizer_factory(rate)
        recognizer.SetWords(True)
        segments = []
        remaining = audio.getnframes()
        while remaining:
            chunk = audio.readframes(min(2000, remaining))
            if not chunk or len(chunk) % 2:
                raise ValueError("Truncated WAV")
            remaining -= len(chunk) // 2
            if recognizer.AcceptWaveform(chunk):
                segments.append(json.loads(recognizer.Result()))
        segments.append(json.loads(recognizer.FinalResult()))
    words = []
    texts = []
    for segment in segments:
        text = segment.get("text", "")
        if not isinstance(text, str):
            raise ValueError("Invalid ASR text")
        if text.strip():
            texts.append(text.strip())
            detail = segment.get("result", [])
            if not detail or len(detail) != len(text.split()):
                return {"text": " ".join(texts)[:256], "confidence": 0.0, "synthetic": True}
            for item in detail:
                confidence = item.get("conf")
                if not isinstance(confidence, (int, float)) or isinstance(confidence, bool) or not math.isfinite(confidence) or not 0 <= confidence <= 1:
                    raise ValueError("Invalid ASR confidence")
                words.append(confidence)
    joined = " ".join(texts)
    if "[unk]" in joined.lower().split():
        return {"text": "", "confidence": 0.0, "synthetic": True}
    if len(joined) > 256:
        return {"text": "", "confidence": 0.0, "synthetic": True}
    return {"text": joined, "confidence": min(words) if words else 0.0, "synthetic": True}

def main():
    parser = argparse.ArgumentParser(description="Synthetic-only offline Vosk WAV evaluation")
    parser.add_argument("--synthetic", action="store_true", required=True)
    parser.add_argument("--model", required=True, help="Existing local model folder (no automatic downloads)")
    parser.add_argument("--wav", required=True)
    parser.add_argument("--grammar", choices=["en", "es"], help="Experimental constrained grammar")
    args = parser.parse_args()
    if not os.path.isdir(args.model):
        parser.error("Model folder must already exist locally")
    from vosk import Model, KaldiRecognizer, SetLogLevel
    SetLogLevel(-1)
    model = Model(args.model)
    if args.grammar:
        from speech_grammar import grammar_for
        grammar, missing = grammar_for(model, args.grammar)
        print("Missing vocabulary: " + ", ".join(missing), file=sys.stderr)
        factory = lambda rate: KaldiRecognizer(model, rate, grammar)
    else:
        factory = lambda rate: KaldiRecognizer(model, rate)
    result = recognize_wav(args.wav, factory, synthetic=args.synthetic)
    print(json.dumps(result, ensure_ascii=False))

if __name__ == "__main__":
    main()
