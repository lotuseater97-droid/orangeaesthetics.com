"""Own bounded spectral analysis and waveform reconstruction, no pretrained TTS."""
import audioop
import hashlib
import math
import wave
from pathlib import Path
from custom_speech import np
RATE=16000
FFT=512
HOP=160
MELS=64
BINS=FFT//2+1
MAX_FRAMES=805
FLOOR=1e-5
LOG_RANGE=-math.log(FLOOR)
WIN=np.hanning(FFT).astype(np.float32)
SCALE=float(WIN.sum())
def sha(path):
    with Path(path).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def mel(hz):return 2595*np.log10(1+hz/700)
hz=700*(10**(np.linspace(mel(60),mel(7900),MELS+2)/2595)-1)
f=np.fft.rfftfreq(FFT,1/RATE)
BANK=np.stack([np.maximum(0,np.minimum((f-a)/(b-a),(c-f)/(c-b))) for a,b,c in zip(hz,hz[1:],hz[2:])]).astype(np.float32)
BANK/=np.maximum(BANK.sum(1,keepdims=True),1e-8)
def stft(x):
    if x.ndim!=1 or not 0<len(x)<=RATE*8+FFT:raise ValueError("Invalid bounded waveform")
    count=max(1,math.ceil(len(x)/HOP)+1)
    if count>MAX_FRAMES:raise ValueError("Too many acoustic frames")
    pad=np.pad(x,(FFT//2,max(FFT//2,(count-1)*HOP+FFT-FFT//2-len(x))))
    frames=np.lib.stride_tricks.sliding_window_view(pad,FFT)[::HOP][:count]
    return np.fft.rfft(frames*WIN,axis=1)/SCALE
def spec(x):
    mag=np.abs(stft(x)).astype(np.float32)
    def log(a):return np.clip(np.log(np.maximum(a,FLOOR))/LOG_RANGE+1,0,1).astype(np.float32)
    return log(mag@BANK.T),log(mag)
def waveform(pcm,rate):
    if type(pcm) is not bytes or not 8000<=rate<=48000 or not 0<len(pcm)<=rate*16 or len(pcm)%2:raise ValueError("Invalid native PCM")
    if rate!=RATE:pcm=audioop.ratecv(pcm,2,1,rate,RATE,None)[0]
    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768
    if not np.isfinite(x).all() or np.sqrt(np.mean(x*x))<.001:raise ValueError("Unusable native audio")
    return x
def inverse(complex_frames):
    out=np.zeros((len(complex_frames)-1)*HOP+FFT,dtype=np.float64);den=np.zeros_like(out)
    frames=np.fft.irfft(complex_frames,n=FFT,axis=1)*SCALE
    for i,row in enumerate(frames):
        a=i*HOP;out[a:a+FFT]+=row*WIN;den[a:a+FFT]+=WIN*WIN
    out/=np.maximum(den,1e-8)
    return out[FFT//2:FFT//2+(len(frames)-1)*HOP].astype(np.float32)
def reconstruct(logspec,seed=23,iterations=16):
    a=np.asarray(logspec,dtype=np.float32)
    if a.ndim!=2 or a.shape[1]!=BINS or not 2<=len(a)<=MAX_FRAMES or not np.isfinite(a).all() or not 1<=iterations<=32:raise ValueError("Invalid spectral output")
    mag=np.exp((np.clip(a,0,1)-1)*LOG_RANGE)
    rng=np.random.default_rng(seed)
    phase=np.exp(1j*rng.uniform(-np.pi,np.pi,mag.shape))
    for _ in range(iterations):
        x=inverse(mag*phase)
        s=stft(x)
        if s.shape!=mag.shape:raise ValueError("Changed reconstruction dimensions")
        phase=s/np.maximum(np.abs(s),1e-10)
    x=inverse(mag*phase)
    if not np.isfinite(x).all():raise ValueError("Nonfinite synthesized waveform")
    return np.clip(x,-.98,.98)
def write_wave(path,x):
    with wave.open(str(path),"wb") as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(RATE)
        w.writeframes(np.round(np.clip(x,-.98,.98)*32767).astype("<i2").tobytes())
