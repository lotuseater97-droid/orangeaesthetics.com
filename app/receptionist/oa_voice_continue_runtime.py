"""Own CPU numeric voice runtime with optional learned phase. No teacher imports."""
import json
from pathlib import Path
import onnxruntime as ort
from oa_voice_runtime import Voice
from oa_voice_math import np,sha,MELS,BINS,MAX_FRAMES,LOG_RANGE,inverse,stft
class ContinuedVoice(Voice):
    def __init__(self,root):
        super().__init__(root)
        if self.m.get("architecture")!="own-learned-duration-neural-phase-v2":raise ValueError("Wrong learned voice architecture")
        p=Path(root)/"phase.onnx"
        if not 0<p.stat().st_size<=25*1024*1024 or sha(p)!=self.m["phaseOnnxSha256"]:raise ValueError("Changed learned phase model")
        opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1;opts.enable_cpu_mem_arena=False;opts.enable_mem_pattern=False
        self.phase=ort.InferenceSession(str(p),sess_options=opts,providers=["CPUExecutionProvider"])
    def predict(self,phones,lang):
        if lang not in ("en","es") or not 1<=len(phones)<=180 or any(type(t) is not int or not 2<=t<len(self.m["tokens"]) for t in phones):raise ValueError("Invalid complete phone sequence")
        inp={"phones":np.array([phones],dtype=np.int64),"lengths":np.array([len(phones)],dtype=np.int64),"language":np.array([0 if lang=="en" else 1],dtype=np.int64),"positions":np.zeros((1,1),dtype=np.float32)}
        _,d=self.acoustic.run(None,inp)
        if not np.isfinite(d).all():raise ValueError("Nonfinite learned duration")
        n=int(np.clip(round(np.exp(np.clip(float(d[0]),0,8))),16,MAX_FRAMES));inp["positions"]=np.linspace(0,1,n,dtype=np.float32)[None,:]
        mel,_=self.acoustic.run(None,inp);linear,=self.vocoder.run(None,{"mel":mel})
        if mel.shape!=(1,n,MELS) or linear.shape!=(1,n,BINS) or not np.isfinite(mel).all() or not np.isfinite(linear).all():raise ValueError("Invalid learned voice spectra")
        return mel[0],linear[0]
    def waveform(self,mel,linear,iterations=4):
        if mel.shape!=(len(linear),MELS) or linear.shape!=(len(mel),BINS) or not 2<=len(mel)<=MAX_FRAMES or not np.isfinite(mel).all() or not np.isfinite(linear).all() or type(iterations) is not int or not 0<=iterations<=16:raise ValueError("Invalid neural waveform input")
        p,=self.phase.run(None,{"mel":mel[None].astype(np.float32),"linear":linear[None].astype(np.float32)})
        if p.shape!=(1,len(mel),BINS,2) or not np.isfinite(p).all():raise ValueError("Invalid learned phase")
        z=p[0,:,:,0]+1j*p[0,:,:,1];z=z/np.maximum(np.abs(z),1e-8);mag=np.exp((np.clip(linear,0,1)-1)*LOG_RANGE)
        for _ in range(iterations):
            x=inverse(mag*z);s=stft(x);z=s/np.maximum(np.abs(s),1e-10)
        x=inverse(mag*z)
        if not np.isfinite(x).all():raise ValueError("Invalid learned waveform")
        return np.clip(x,-.98,.98)
    def speak(self,phones,lang):
        m,l=self.predict(phones,lang);return self.waveform(m,l),m,l
