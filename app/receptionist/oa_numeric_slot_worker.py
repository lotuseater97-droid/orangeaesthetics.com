"""Synthetic local worker reusing exact own voice and frontend, no torch."""
import argparse,base64,json,sys,resource
from pathlib import Path
from oa_sequence import LANGS,features
from oa_three_model_worker import Worker,imports,FRONT_SHA,VOICE_SHA
from oa_phrase_frontend import Frontend
from oa_voice_continue_runtime import ContinuedVoice
from oa_numeric_slot_runtime import NumericSlot
class SlotWorker(Worker):
    def __init__(self,asr,voice,plan):
        imports();self.slot=NumericSlot(asr);self.m=self.slot.m
        self.front=Frontend(plan/"frontend.json",FRONT_SHA);self.voice=ContinuedVoice(voice)
        if self.front.tokens!=self.m["tokens"] or self.voice.m["tokens"]!=self.m["tokens"] or any(self.voice.m[k+"OnnxSha256"]!=v for k,v in VOICE_SHA.items()):raise ValueError("Changed model inventory or voice")
    def listen(self,r):
        lang=r["lang"];context=r["context"]
        if lang not in LANGS or context not in ("menu","price","service","restricted") or r.get("rate")!=8000:raise ValueError("Invalid input")
        pcm=base64.b64decode(r["pcm"],validate=True)
        if not 0<len(pcm)<=128000 or len(pcm)%2:raise ValueError("Invalid bounded PCM")
        f=features(pcm);base={"phones":[],"decodedText":"","lexicalText":"","strictText":"","strictAccepted":False,"strictConfidence":0.}
        if f is None:return base
        d=self.slot.predict(f,lang,context);full=self.front.question(lang,d["phones"],True)
        return {**base,"phones":d["phones"],"decodedText":full["text"],"lexicalText":d["lexicalText"],"strictText":d["canonical"],"strictAccepted":d["accepted"],"strictConfidence":d["confidence"],"globalIntent":d["guess"],"score":d["score"],"margin":d["margin"]}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("asr","voice","plan"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();w=SlotWorker(a.asr,a.voice,a.plan)
    print(json.dumps({"synthetic":True,"ready":True,"asrSha256":w.m["numericSha256"],"voiceSha256":VOICE_SHA}),flush=True)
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
