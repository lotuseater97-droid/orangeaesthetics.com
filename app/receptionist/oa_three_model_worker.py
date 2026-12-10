"""Local numeric inference worker; synthetic-only stdin/stdout, no network."""
import argparse,audioop,base64,json,sys,resource
from collections import defaultdict
from pathlib import Path
import onnxruntime as ort
from oa_sequence import np,ARCH,LABELS,LANGS,digest,features,collapse_ctc,decide
from oa_phrase_frontend import Frontend
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_math import reconstruct,RATE
FRONT_SHA="012ad00df83d29fe7e73088f26cf67e5bb3593ceae4c30d8163139594c12dcbb"
VOICE_SHA={"acoustic":"b75398b657c76ba0584ccf33aca2a9d5b940a71d67a4eacac0a2c788c63f61f2","vocoder":"fe40bdc0868e6dd0321ff5a4a7a74baac1b4d79be57427f9c3f359b331a4ed37","phase":"8f976ac2a2c46a796c695d788a7984396b85504318999a8672accf406c37005d"}
def imports():
    if any(k.split(".")[0] in ("torch","piper_tts","kokoro","transformers","vosk","whisper") for k in sys.modules):raise ValueError("Unexpected training or pretrained dependency")
class Worker:
    def __init__(self,asr,voice,plan):
        imports();m=json.loads((asr/"manifest.json").read_text(encoding="utf8"));p=asr/"sequence-int8.onnx"
        if m.get("synthetic") is not True or m.get("architecture")!=ARCH or m["labels"]!=[list(x) for x in LABELS] or not 0<p.stat().st_size<=70*1024*1024 or digest(p)!=m["int8Sha256"]:raise ValueError("Changed bounded own ASR")
        self.front=Frontend(plan/"frontend.json",FRONT_SHA)
        self.voice=ContinuedVoice(voice)
        if self.front.tokens!=m["tokens"] or self.voice.m["tokens"]!=m["tokens"] or any(self.voice.m[k+"OnnxSha256"]!=v for k,v in VOICE_SHA.items()):raise ValueError("Changed exact model inventory or voice")
        self.m=m;self.lex=defaultdict(set)
        for lang,rows in m["lexicon"].items():
            for r in rows:self.lex[(lang,tuple(r["phones"]))].add(r["label"])
        opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1;opts.enable_cpu_mem_arena=False;opts.enable_mem_pattern=False
        self.asr=ort.InferenceSession(str(p),sess_options=opts,providers=["CPUExecutionProvider"])
    def listen(self,r):
        lang=r["lang"];context=r["context"]
        if lang not in LANGS or context not in ("menu","price","service","restricted") or r.get("rate")!=8000:raise ValueError("Invalid question input")
        pcm=base64.b64decode(r["pcm"],validate=True)
        if not 0<len(pcm)<=128000 or len(pcm)%2:raise ValueError("Invalid bounded PCM")
        f=features(pcm)
        result={"decodedText":"","decodedDecision":"clarify","phones":[],"strictText":"","strictAccepted":False,"strictConfidence":0.,"fullQualified":False}
        if f is None:return result
        ph,logits,n=self.asr.run(None,{"frames":f[None],"lengths":np.array([len(f)],dtype=np.int64),"language":np.array([LANGS.index(lang)],dtype=np.int64)})
        if not np.isfinite(ph).all() or not np.isfinite(logits).all() or not 0<int(n[0])<=ph.shape[1]:raise ValueError("Invalid numeric acoustic output")
        phones=list(collapse_ctc(ph[0,:int(n[0])].argmax(-1)))
        full=self.front.question(lang,phones,True);short=decide(logits[0],phones,lang,context,self.lex)
        # Full utterance exact matching remains diagnostic: its new semantic
        # head has not yet been exported/calibrated. No invented acceptance.
        return {**result,"decodedText":full["text"],"decodedDecision":full["decision"],"phones":phones,"strictText":short["text"],"strictAccepted":short["decision"]=="accepted","strictConfidence":short["confidence"],"globalIntent":short.get("classId"),"globalScore":short.get("modelScore"),"globalMargin":short.get("margin")}
    def speak(self,r):
        seqs=self.front.response(r["lang"],r["text"],True);parts=[]
        # Numeric reconstruction was the more faithful candidate in the
        # verified heldout comparison; neural phase remains experimental.
        for phones in seqs:
            m,l=self.voice.predict(list(phones),r["lang"]);parts.append(reconstruct(l))
        x=np.concatenate([np.concatenate((q,np.zeros(960,dtype=np.float32))) for q in parts])
        if not np.isfinite(x).all() or not 0<len(x)<=RATE*75 or float(np.sqrt(np.mean(x*x)))<.001:raise ValueError("Unusable complete response")
        pcm=np.round(np.clip(x,-.98,.98)*32767).astype("<i2").tobytes()
        return {"pcm":base64.b64encode(pcm).decode(),"rate":RATE,"samples":len(x),"chunks":len(seqs),"rms":float(np.sqrt(np.mean(x*x)))}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("asr","voice","plan"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();w=Worker(a.asr,a.voice,a.plan)
    print(json.dumps({"synthetic":True,"ready":True,"asrSha256":w.m["int8Sha256"],"voiceSha256":VOICE_SHA}),flush=True)
    for line in sys.stdin:
        if len(line)>300000:raise ValueError("Oversized local request")
        r=json.loads(line)
        if r.get("synthetic") is not True or type(r.get("id")) is not int:raise ValueError("Explicit synthetic request required")
        try:
            out=w.listen(r) if r["op"]=="listen" else w.speak(r) if r["op"]=="speak" else None
            if out is None:raise ValueError("Unsupported operation")
            imports();print(json.dumps({"synthetic":True,"id":r["id"],"ok":True,**out,"peakRssBytes":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*1024},ensure_ascii=False),flush=True)
        except Exception as e:print(json.dumps({"synthetic":True,"id":r["id"],"ok":False,"error":str(e)[:200]}),flush=True)
if __name__=="__main__":main()
