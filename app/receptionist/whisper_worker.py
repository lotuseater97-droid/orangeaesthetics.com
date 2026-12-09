"""Experimental local Faster-Whisper CPU multilingual candidate adapter. Synthetic fixtures ONLY."""
import argparse
import audioop
import base64
import json
import math
import os
import sys
from pathlib import Path

MAX_LINE = 350000
MIN_WORD = 0.65
# Not calibrated to Vosk probabilities; use unchanged numerical floor plus extra rejection.
MIN_SEGMENT_LOGPROB = -1.0
MAX_NO_SPEECH = 0.5

def rejected():
    return {"synthetic": True, "text": "", "confidence": 0.0}

def inspect_segments(segments):
    texts, probabilities = [], []
    for segment in segments:
        logprob, no_speech = segment.avg_logprob, segment.no_speech_prob
        if not math.isfinite(logprob) or not math.isfinite(no_speech) or logprob < MIN_SEGMENT_LOGPROB or no_speech > MAX_NO_SPEECH:
            return rejected()
        text = segment.text.strip()
        if not text:
            continue
        if not segment.words:
            return rejected()
        texts.append(text)
        for word in segment.words:
            value = word.probability
            if not isinstance(value, (float, int)) or not math.isfinite(value) or not 0 <= value <= 1:
                return rejected()
            probabilities.append(value)
    text = " ".join(texts)
    confidence = min(probabilities) if probabilities else 0.0
    if len(text) > 256 or confidence < MIN_WORD or not text or "[unk]" in text.lower():
        return rejected()
    return {"synthetic": True, "text": text, "confidence": confidence}

def decode(req):
    if not isinstance(req, dict) or req.get("synthetic") is not True or type(req.get("id")) is not int or req["id"] < 1:
        raise ValueError("Explicit synthetic fixture required")
    if req.get("lang") not in ("en", "es") or req.get("context", "legacy") not in ("legacy","menu","price","service","restricted"):
        raise ValueError("Invalid language/context")
    rate = req.get("rate")
    if type(rate) is not int or rate not in (8000,16000) or not isinstance(req.get("pcm"),str):
        raise ValueError("Invalid PCM")
    pcm = base64.b64decode(req["pcm"],validate=True)
    if not 0 < len(pcm) <= rate*2*8 or len(pcm)%2:
        raise ValueError("Invalid bounded audio")
    return pcm,rate

# Hints are fixed context vocabulary, not caller data or forced output.
# Separate experimental profile; the original greedy adapter is unchanged by default.
HINTS = {
    "en": {
        "menu": "services, prices, hours, appointment, request a visit, callback, memberships, staff, zero, one, two, three, four, five, six",
        "price": "Botox, Dysport, Xeomin, fillers, microneedling, PRP, laser hair removal, IV therapy, NAD plus, staff, repeat, menu, zero, one, two, three, four, five, six, seven, eight, nine",
        "service": "Botox, Dysport, Xeomin, fillers, microneedling, PRP, laser hair removal, IV therapy, NAD plus, general callback, staff, repeat, menu, zero, one, two, three, four, five, six, seven, eight, nine",
    },
    "es": {
        "menu": "servicios, precios, horario, cita, solicitar cita, solicitud de cita, devolución de llamada, membresías, personal, cero, uno, dos, tres, cuatro, cinco, seis",
        "price": "Botox, Dysport, Xeomin, rellenos, microagujas, PRP, depilación láser, terapia intravenosa, NAD plus, personal, repetir, menú, cero, uno, dos, tres, cuatro, cinco, seis, siete, ocho, nueve",
        "service": "Botox, Dysport, Xeomin, rellenos, microagujas, PRP, depilación láser, terapia intravenosa, NAD plus, llamada, personal, repetir, menú, cero, uno, dos, tres, cuatro, cinco, seis, siete, ocho, nueve",
    }
}

def transcribe_options(lang,context,profile="plain"):
    if profile not in ("plain","contextual"):
        raise ValueError("Unknown local decoder profile")
    options=dict(language=lang,task="transcribe",beam_size=1,temperature=0.0,
                 condition_on_previous_text=False,word_timestamps=True,vad_filter=False,
                 log_prob_threshold=MIN_SEGMENT_LOGPROB,no_speech_threshold=MAX_NO_SPEECH,
                 compression_ratio_threshold=2.4)
    if profile=="contextual" and context in HINTS[lang]:
        options.update(beam_size=3,hotwords=HINTS[lang][context])
    return options

def handle(req,model,profile="plain"):
    pcm,rate=decode(req)
    if audioop.rms(pcm,2)<120:
        return rejected()
    if rate==8000:
        pcm,_=audioop.ratecv(pcm,2,1,8000,16000,None)
    import numpy as np
    audio=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768.0
    segments,_=model.transcribe(audio,**transcribe_options(req["lang"],req.get("context","legacy"),profile))
    return inspect_segments(segments)

def emit(value):
    print(json.dumps(value,ensure_ascii=True,separators=(",",":")),flush=True)

def main(profile="plain"):
    p=argparse.ArgumentParser()
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--en-model",required=True)
    p.add_argument("--es-model",required=True)
    args=p.parse_args()
    path=Path(args.en_model).resolve()
    if path!=Path(args.es_model).resolve() or not all((path/f).is_file() for f in ("model.bin","config.json","tokenizer.json","vocabulary.txt")):
        p.error("Provide the same existing multilingual local model for both languages")
    os.environ["HF_HUB_OFFLINE"]="1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"]="1"
    from faster_whisper import WhisperModel
    model=WhisperModel(str(path),device="cpu",compute_type="int8",cpu_threads=2,num_workers=1,local_files_only=True)
    emit({"ready":True,"synthetic":True,"missing":{},"model":"multilingual-local-int8-cpu"})
    while True:
        line=sys.stdin.buffer.readline(MAX_LINE+1)
        if not line or len(line)>MAX_LINE or not line.endswith(b"\n"):
            return
        req=None
        try:
            req=json.loads(line)
            result=handle(req,model,profile)
            if sys.platform.startswith("linux"):
                import resource
                result["peakRssKiB"]=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
                result["cpuSeconds"]=round(sum((resource.getrusage(resource.RUSAGE_SELF).ru_utime,resource.getrusage(resource.RUSAGE_SELF).ru_stime)),3)
            emit({"id":req["id"],"ok":True,"result":result})
        except Exception:
            emit({"id":req.get("id") if isinstance(req,dict) else None,"ok":False})
if __name__=="__main__":
    main()
