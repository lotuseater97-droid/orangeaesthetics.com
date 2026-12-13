"""Local synthetic connected inference worker using unchanged compact ONNX exports."""
import argparse,audioop,base64,json,sys,time
from pathlib import Path
import numpy as np
import onnxruntime as ort
from oa_compact_runtime_probe import sha,intent,forbidden
from oa_sequence import features,collapse_ctc
from oa_phrase_frontend import Frontend
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_math import RATE
def deny(event,args):
    if event in ("socket.connect","socket.connect_ex","socket.getaddrinfo","socket.gethostbyname","socket.gethostbyaddr","socket.bind","socket.sendto","socket.sendmsg"):raise RuntimeError("Offline diagnostic network forbidden")
sys.addaudithook(deny)
class Worker:
    def __init__(self,models,front):
        if sha(models/"manifest.json")!="5537911c38ea8b79a63fba881df18685ced9fab36cb2fc2ddfa02e42918f2279":raise ValueError("Changed compact models")
        m=json.loads((models/"manifest.json").read_text());self.m=m;self.alphabet=m["alphabet"]
        if m["canExecute"] is not False or m["promotionAllowed"] is not False:raise ValueError("Changed authority")
        for n,v in m["modelFiles"].items():
            p=models/n
            if sha(p)!=v["sha256"] or p.stat().st_size!=v["bytes"]:raise ValueError("Changed inference payload")
        opt=ort.SessionOptions();opt.intra_op_num_threads=1;opt.inter_op_num_threads=1;opt.enable_cpu_mem_arena=False;opt.enable_mem_pattern=False
        self.h=ort.InferenceSession(str(models/"hearing.onnx"),sess_options=opt,providers=["CPUExecutionProvider"]);self.t=ort.InferenceSession(str(models/"thinking.onnx"),sess_options=opt,providers=["CPUExecutionProvider"])
        self.v=ContinuedVoice(models/"voice");self.front=Frontend(front)
        if self.front.tokens!=self.v.m["tokens"] or self.front.m["questions"]:raise ValueError("Changed response-only frontend")
        if forbidden():raise ValueError("Forbidden dependency")
    def listen(self,r):
        lang=r["lang"];pcm=base64.b64decode(r["pcm"],validate=True)
        if lang not in ("en","es") or r.get("rate")!=8000 or not 0<len(pcm)<=128000 or len(pcm)%2:raise ValueError("Invalid bounded speech")
        t=time.perf_counter();f=features(pcm,8000);text="";scores=None
        if f is not None:
            lp=self.h.run(None,{"frames":f[None]})[0]
            if not np.isfinite(lp).all() or lp.shape[0]!=1 or lp.shape[-1]!=len(self.alphabet):raise ValueError("Invalid hearing")
            text="".join(self.alphabet[i] for i in collapse_ctc(lp[0].argmax(-1)))
            if text.strip() and len(text)<=160 and len(text.split())<=40:
                q=self.t.run(None,intent(lang,text))[0]
                if not np.isfinite(q).all():raise ValueError("Invalid thinking")
                z=q[0].astype(np.float64);z=np.exp(z-z.max());scores=(z/z.sum()).tolist()
        return {"decodedText":text,"thinkingProbabilities":scores,"controllerText":"","confidence":0.,"canExecute":False,"ms":(time.perf_counter()-t)*1000}
    def speak(self,r):
        t=time.perf_counter();seq=self.front.response(r["lang"],r["text"],True)
        parts=[]
        for phones in seq:
            wave,_,_=self.v.speak(list(phones),r["lang"])
            parts.extend([wave,np.zeros(960,dtype=np.float32)])
        wave=np.concatenate(parts)
        if not 0<len(wave)<=RATE*75 or not np.isfinite(wave).all() or float(np.sqrt(np.mean(wave*wave)))<.00001:raise ValueError("Unusable approved audio")
        pcm=np.round(np.clip(wave,-.98,.98)*32767).astype("<i2").tobytes()
        pcm8,_=audioop.ratecv(pcm,2,1,RATE,8000,None)
        return {"pcm":base64.b64encode(pcm8).decode(),"rate":8000,"bytes":len(pcm8),"rms":float(np.sqrt(np.mean(wave*wave))),"ms":(time.perf_counter()-t)*1000}
def main():
    # Node writes UTF-8 over pipes, regardless of the Windows ANSI code page.
    sys.stdin.reconfigure(encoding="utf-8",errors="strict")
    sys.stdout.reconfigure(encoding="utf-8",errors="strict")
    p=argparse.ArgumentParser();p.add_argument("--synthetic-only",action="store_true",required=True);p.add_argument("--models",type=Path,required=True);p.add_argument("--frontend",type=Path,required=True);a=p.parse_args()
    w=Worker(a.models,a.frontend)
    print(json.dumps({"synthetic":True,"ready":True,"canExecute":False,"trainingDependencies":forbidden()}),flush=True)
    for line in sys.stdin:
        if len(line)>300000:raise ValueError("Oversized request")
        r=json.loads(line)
        if r.get("synthetic") is not True or type(r.get("id")) is not int:raise ValueError("Synthetic request required")
        try:
            out=w.listen(r) if r["op"]=="listen" else w.speak(r) if r["op"]=="speak" else None
            if out is None or forbidden():raise ValueError("Unexpected operation or dependency")
            print(json.dumps({"synthetic":True,"id":r["id"],"ok":True,**out}),flush=True)
        except Exception as e:print(json.dumps({"synthetic":True,"id":r["id"],"ok":False,"error":str(e)[:300]}),flush=True)
if __name__=="__main__":main()
