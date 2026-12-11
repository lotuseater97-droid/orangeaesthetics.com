"""Separate experimental private lab; train-only lookup, no operational authority."""
import argparse,base64,copy,io,json,sys,wave
from pathlib import Path
from oa_full_question_model import FullListener,torch
from oa_full_hybrid_model import ARCH as HYBRID,full_logp,prefix_decode
from oa_context_listener_eval import load
from oa_phone_prior_model import PhonePrior,fused_decode,ALPHA,WIDTH,TOP
from collections import defaultdict
from oa_sequence import features,np
from oa_phrase_frontend import Frontend,digest
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_math import reconstruct,RATE
FRONT_SHA="012ad00df83d29fe7e73088f26cf67e5bb3593ceae4c30d8163139594c12dcbb"
ASR_ARCH="oa-own-full-question-ar-v1"
EXPANSIONS={"f07900f46d4df2752907115e1710c44ef970c130f8cf97f7c09a9c39d25fb429","abeb1a2b4ccaa22ef7a662d12d66373bd6ff97e2a064af529ad961ac720256a9","f2a75cca5e8bd86db360f3f0d6e3fd65c2411e375499ab2089aa667d2a35f59a","c34b282137f664c1dd74b74fcb5d9e249562f0976d648857adb6bc86dacf70d7"}
def load_asr(root,tokens):
    net,m=load(root)
    if m["tokens"]!=tokens or m["weightsSha256"] not in {"e855d0f1f90b5459767203cedefaf9f26b2b35c1346cd4afdb5b7bd59687aaee","1faed28198cd55f1aaf76e65527e3eac03ab5a8958e591f242481079774a18e4"}:raise ValueError("Unpinned experimental ASR")
    return m,net
def wav_bytes(x):
    if not len(x) or len(x)>RATE*75 or not np.isfinite(x).all():raise ValueError("Invalid synthesized audio")
    b=io.BytesIO()
    with wave.open(b,"wb") as w:w.setnchannels(1);w.setsampwidth(2);w.setframerate(RATE);w.writeframes(np.clip(x*32767,-32768,32767).astype("<i2").tobytes())
    return base64.b64encode(b.getvalue()).decode("ascii")
class Lab:
    def __init__(self,a):
        if not 1<=len(a.asr)<=2 or not 1<=len(a.voice)<=2 :raise ValueError("Bounded local model comparison")
        torch.set_num_threads(2);torch.set_num_interop_threads(1)
        self.front=Frontend(a.plan/"frontend.json",FRONT_SHA)
        root=a.phone_prior
        if digest(root/"partition-plan.json")!="44c1ef27e83f1c56649c045fb77241927a9628ad6a048a954025e925357d458f" or digest(root/"phone-prior.json")!="be8a6a1da067186262d8ef0298b804582e3b47aaa81cf7b41c8571f6ecfb24fc":raise ValueError("Changed exact frozen training-only prior")
        p=json.loads((root/"partition-plan.json").read_text(encoding="utf8"));prior=json.loads((root/"phone-prior.json").read_text(encoding="utf8"))
        if prior["tokens"]!=self.front.tokens or (prior["alpha"],prior["beam"],prior["top"])!=(ALPHA,WIDTH,TOP):raise ValueError("Changed decoder")
        self.front.questions=defaultdict(set);refs={l:set() for l in ("en","es")}
        held={(r["lang"],tuple(r["phones"])) for pool in p["held"].values() for r in pool}
        for pool in p["train"].values():
            for r in pool:
                seq=self.front.sequence(r["phones"],self.front.listener_tokens);key=(r["lang"],seq)
                if key in held:raise ValueError("Held phrase in diagnostic train text bridge")
                self.front.questions[key].add((r["text"],tuple(r["labels"])));refs[r["lang"]].add(seq)
        self.priors={l:PhonePrior(len(self.front.tokens),seqs) for l,seqs in refs.items()}
        if any(self.priors[l].export()!=prior["models"][l] for l in refs):raise ValueError("Changed reconstructed phone statistics")
        self.asr=[load_asr(p,self.front.tokens) for p in a.asr]
        self.voice=[ContinuedVoice(p) for p in a.voice]
        if any(v.m["tokens"]!=self.front.tokens or v.m["acousticSha256"] not in {"d4323658b5ae5f8586696b5831450543849b5913c3f325c12d912988ea01b9dd","1a8e926ac7cea61907b473b71b22271ab4d66bc323052a2dbc049af826b18c6c"} for v in self.voice):raise ValueError("Changed voice inventory")
        self.approved=list(self.front.responses)
    def info(self):
        return {"synthetic":True,"ready":True,"asr":[{"id":i,"sha":m["weightsSha256"],"architecture":m["architecture"]} for i,(m,_) in enumerate(self.asr)],"voice":[{"id":i,"sha":v.m["acousticSha256"],"architecture":v.m.get("durationArchitecture",v.m["architecture"])} for i,v in enumerate(self.voice)],"approved":[{"id":i,"lang":l,"text":t} for i,(l,t) in enumerate(self.approved)],"canExecute":False}
    def listen(self,r):
        lang=r["lang"];pcm=base64.b64decode(r["pcm"],validate=True)
        if lang not in ("en","es") or not 0<len(pcm)<=128000 or len(pcm)%2:raise ValueError("Invalid bounded local PCM")
        f=features(pcm)
        if f is None:return {"rows":[],"reason":"unusable_audio","canExecute":False}
        a=torch.from_numpy(f[None]);n=torch.tensor([len(f)]);l=torch.tensor([0 if lang=="en" else 1])
        rows=[]
        def record(i,decoder,h,done):
            q=self.front.question(lang,h,True) if done else {"text":"","decision":"unfinished"}
            rows.append({"model":i,"decoder":decoder,"phones":"".join(self.front.tokens[t] for t in h),"terminated":bool(done),"text":q["text"],"decision":q["decision"],"canExecute":False,"requiresPhysicalKeypad":True})
        with torch.no_grad():
            for i,(m,net) in enumerate(self.asr):
                h,_,done=net.decode(a,n,l);record(i,"AR",h[0],done[0])
                if hasattr(net,"full_ctc"):
                    x,_,lengths,*_=net.encode(a,n,l)
                    q=full_logp(net,x)[0,:int(lengths[0])]
                    record(i,"CTC beam",prefix_decode(q),True);record(i,"CTC + frozen prior",fused_decode(q,self.priors[lang]),True)
        return {"rows":rows,"canExecute":False}
    def speak(self,r):
        i=r["voice"];j=r["response"]
        if type(i) is not int or not 0<=i<len(self.voice) or type(j) is not int or not 0<=j<len(self.approved):raise ValueError("Invalid approved voice selection")
        lang,text=self.approved[j];parts=[]
        for seq in self.front.response(lang,text,True):
            m,l=self.voice[i].predict(list(seq),lang);parts.append(np.concatenate((reconstruct(l),np.zeros(960,dtype=np.float32))))
        x=np.concatenate(parts)
        return {"wav":wav_bytes(x),"text":text,"rate":RATE,"canExecute":False}
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--plan",type=Path,required=True);p.add_argument("--asr",type=Path,action="append",required=True);p.add_argument("--voice",type=Path,action="append",required=True);p.add_argument("--phone_prior",type=Path,required=True);a=p.parse_args()
    lab=Lab(a);print(json.dumps(lab.info()),flush=True)
    for line in sys.stdin:
        r=None
        try:
            if len(line)>190000:raise ValueError("Oversized request")
            r=json.loads(line)
            if r.get("synthetic") is not True or type(r.get("id")) is not int or r.get("op") not in ("listen","speak"):raise ValueError("Synthetic diagnostic only")
            result=getattr(lab,r["op"])(r)
            print(json.dumps({"synthetic":True,"id":r["id"],"ok":True,**result}),flush=True)
        except Exception:
            print(json.dumps({"synthetic":True,"id":r.get("id") if isinstance(r,dict) else None,"ok":False,"error":"Diagnostic failed; check bounded model inputs."}),flush=True)
if __name__=="__main__":main()
