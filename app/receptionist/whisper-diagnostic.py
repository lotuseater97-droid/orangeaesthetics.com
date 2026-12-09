"""Raw diagnostic on synthetic development utterances. Never used by the receptionist router."""
import argparse
import audioop
import json
import os
import subprocess
from pathlib import Path
from whisper_worker import inspect_segments

DEV=[("en","call me back"),("en","office hours"),("en","request an appointment"),("en","speak to staff"),("es","solicitud de cita"),("es","devolución de llamada"),("es","horario de atención"),("es","hablar con personal")]

def cmd(args,data):
    return subprocess.run(args,input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15,check=True).stdout
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--model",required=True)
    p.add_argument("--synthetic",action="store_true",required=True)
    args=p.parse_args()
    root=Path(args.model).resolve()
    if not (root/"model.bin").is_file():
        p.error("Local model required")
    os.environ["HF_HUB_OFFLINE"]="1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"]="1"
    import numpy as np
    from faster_whisper import WhisperModel
    model=WhisperModel(str(root),device="cpu",compute_type="int8",cpu_threads=2,local_files_only=True)
    for lang,phrase in DEV:
        wav=cmd(["espeak-ng","-v","en-us" if lang=="en" else "es","-s","145","--stdout","--stdin"],phrase.encode())
        pcm=cmd(["ffmpeg","-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],wav)
        pcm,_=audioop.ratecv(pcm,2,1,8000,16000,None)
        audio=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768.0
        common=dict(language=lang,task="transcribe",beam_size=1,temperature=0.0,condition_on_previous_text=False,word_timestamps=True,vad_filter=False)
        raw,_=model.transcribe(audio,**common,log_prob_threshold=None,no_speech_threshold=None,compression_ratio_threshold=None)
        raw=list(raw)
        # The existing acceptance gate is unchanged; raw diagnostics are never routed.
        strict=inspect_segments(raw)
        values=[{"text":s.text.strip(),"avgLogProb":round(s.avg_logprob,3),"noSpeech":round(s.no_speech_prob,3),"minWord":round(min((w.probability for w in (s.words or [])),default=0),3)} for s in raw]
        print("WHISPER_RAW_DIAGNOSTIC "+json.dumps({"lang":lang,"phrase":phrase,"raw":values,"strictAccepted":strict["text"]},ensure_ascii=False))
if __name__=="__main__":
    main()
