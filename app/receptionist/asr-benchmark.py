"""Exploratory offline model benchmark using synthetic eSpeak audio; never use patient recordings."""
import argparse
import json
import shutil
import subprocess
import tempfile
import time
import wave
from pathlib import Path
from vosk_adapter import recognize_wav

CASES = {
    "en": [("office hours","hours"),("call me back","callback"),("how much is botox","price"),("request an appointment","service"),("speak to staff","handoff"),("chest pain","emergency"),("the sky is blue","unknown"),("price of dysport","price"),("microneedling","service")],
    "es": [("horario","hours"),("devolución de llamada","callback"),("cuánto cuesta botox","price"),("solicitud de cita","service"),("personal","handoff"),("dolor de pecho","emergency"),("el cielo es azul","unknown"),("precio de dysport","price"),("microagujas","service")]
}
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--en-model",required=True)
    parser.add_argument("--es-model",required=True)
    args=parser.parse_args()
    from vosk import Model, KaldiRecognizer, SetLogLevel
    SetLogLevel(-1)
    if not shutil.which("espeak-ng") or not shutil.which("ffmpeg"):
        raise SystemExit("espeak-ng and ffmpeg required")
    results=[]
    with tempfile.TemporaryDirectory() as d:
        for lang,path in (("en",args.en_model),("es",args.es_model)):
            model=Model(path)
            for phrase,expected in CASES[lang]:
                original=Path(d)/"source.wav"
                narrow=Path(d)/"phone.wav"
                subprocess.run(["espeak-ng","-v","en-us" if lang=="en" else "es","-s","145","-w",str(original),phrase],check=True,capture_output=True)
                subprocess.run(["ffmpeg","-v","error","-y","-i",str(original),"-ac","1","-ar","8000","-c:a","pcm_s16le",str(narrow)],check=True,capture_output=True)
                start=time.perf_counter()
                # The small models are wideband. Upsample narrowband fixture to their expected rate without adding information.
                converted=Path(d)/"model.wav"
                subprocess.run(["ffmpeg","-v","error","-y","-i",str(narrow),"-ac","1","-ar","16000","-c:a","pcm_s16le",str(converted)],check=True,capture_output=True)
                result=recognize_wav(converted,lambda rate:KaldiRecognizer(model,rate),synthetic=True)
                results.append({"lang":lang,"phrase":phrase,"expected":expected,"result":result,"elapsed_ms":round((time.perf_counter()-start)*1000)})
    print(json.dumps(results,ensure_ascii=False))
if __name__=="__main__":
    main()
