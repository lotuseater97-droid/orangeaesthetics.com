"""Explicit local CPU-only synthetic response generation. No network or audio capture."""
import argparse
import io
import sys
import subprocess
import wave
from pathlib import Path

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--model",required=True)
    args=p.parse_args()
    path=Path(args.model)
    if not path.is_file() or not Path(str(path)+".json").is_file():
        p.error("Local voice model required")
    raw=sys.stdin.buffer.read(4801)
    if not raw or len(raw)>4800:
        p.error("Bounded synthetic text required")
    text=raw.decode("utf-8")
    if not 1<=len(text)<=1200:
        p.error("Invalid synthetic text")
    from piper_tts import PiperVoice
    voice=PiperVoice.load(str(path),use_cuda=False)
    wav=io.BytesIO()
    with wave.open(wav,"wb") as output:
        voice.synthesize_wav(text,output)
    pcm=subprocess.run(["ffmpeg","-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],input=wav.getvalue(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=15).stdout
    if not pcm or len(pcm)%2 or len(pcm)>75*16000:
        raise ValueError("Invalid bounded telephone PCM")
    sys.stdout.buffer.write(pcm)

if __name__=="__main__":
    main()
