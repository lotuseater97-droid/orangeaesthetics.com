"""Own trained voice runtime, without corpus, synthesis teacher or training imports."""
import json
import onnxruntime as ort
from oa_voice_math import np,sha,MELS,BINS,MAX_FRAMES,RATE,FFT,HOP,reconstruct
# An inverse transform with n frames emits (n-1)*HOP samples. Cap the
# predicted frame count at the shared analysis bound, not the looser
# ceil-based input frame count. Regenerate positions for the entire text.
MAX_RUNTIME_FRAMES=min(MAX_FRAMES,1+(RATE*8+FFT)//HOP)
def bounded_frames(log_duration):
    if not np.isfinite(log_duration):raise ValueError("Invalid predicted duration")
    return int(np.clip(round(np.exp(np.clip(float(log_duration),0,8))),16,MAX_RUNTIME_FRAMES))
SCHEMA="oa-own-spectral-voice-v1"
class Voice:
    def __init__(self,root):
        m=json.loads((root/"manifest.json").read_text(encoding="utf8"));self.m=m
        if m.get("synthetic") is not True or m.get("schema")!=SCHEMA or not 3<=len(m["tokens"])<=512:raise ValueError("Invalid voice bundle")
        opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1;opts.enable_cpu_mem_arena=False;opts.enable_mem_pattern=False
        for name in ("acoustic","vocoder"):
            p=root/(name+".onnx")
            if p.stat().st_size>25*1024*1024 or sha(p)!=m[name+"OnnxSha256"]:raise ValueError("Changed bounded voice model")
            setattr(self,name,ort.InferenceSession(str(p),sess_options=opts,providers=["CPUExecutionProvider"]))
    def speak(self,phones,lang):
        if lang not in ("en","es") or not 1<=len(phones)<=180 or any(type(t) is not int or not 2<=t<len(self.m["tokens"]) for t in phones):raise ValueError("Invalid bounded phone sequence")
        inputs={"phones":np.array([phones],dtype=np.int64),"lengths":np.array([len(phones)],dtype=np.int64),
            "language":np.array([0 if lang=="en" else 1],dtype=np.int64),"positions":np.zeros((1,1),dtype=np.float32)}
        _,dur=self.acoustic.run(None,inputs)
        if not np.isfinite(dur).all():raise ValueError("Invalid predicted duration")
        n=bounded_frames(dur[0])
        inputs["positions"]=np.linspace(0,1,n,dtype=np.float32)[None,:]
        mel,_=self.acoustic.run(None,inputs);linear,=self.vocoder.run(None,{"mel":mel})
        if mel.shape!=(1,n,MELS) or linear.shape!=(1,n,BINS) or not np.isfinite(mel).all() or not np.isfinite(linear).all():raise ValueError("Invalid learned speech output")
        x=reconstruct(linear[0])
        return x,mel[0],linear[0]
