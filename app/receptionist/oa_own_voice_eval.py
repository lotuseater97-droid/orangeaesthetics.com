"""Actual own-model speech generation using numeric runtime only.
No training framework, prerecorded response playback or pretrained TTS model.
Evaluate held-out phonetic text and source conditions, not human naturalness.
"""
import argparse
import json
import time
import resource
from pathlib import Path
import onnxruntime as ort
from oa_voice_math import np,sha,MELS,BINS,MAX_FRAMES,RATE,reconstruct,write_wave,spec
from oa_own_voice_data import Corpus,SCHEMA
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
        n=int(np.clip(round(np.exp(np.clip(float(dur[0]),0,8))),16,MAX_FRAMES))
        inputs["positions"]=np.linspace(0,1,n,dtype=np.float32)[None,:]
        mel,_=self.acoustic.run(None,inputs);linear,=self.vocoder.run(None,{"mel":mel})
        if mel.shape!=(1,n,MELS) or linear.shape!=(1,n,BINS) or not np.isfinite(mel).all() or not np.isfinite(linear).all():raise ValueError("Invalid learned speech output")
        x=reconstruct(linear[0])
        return x,mel[0],linear[0]
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for name in ("bundle","corpus","out"):p.add_argument("--"+name,type=Path,required=True)
    a=p.parse_args();t=time.perf_counter();voice=Voice(a.bundle);startup=(time.perf_counter()-t)*1000
    # Load corpus only after model startup; process RSS below includes diagnostic
    # corpus validation, not a pure deployed voice process.
    c=Corpus(a.corpus)
    if c.sha!=voice.m["corpusSha256"]:raise ValueError("Changed voice development features")
    a.out.mkdir(parents=True,exist_ok=False);rows=[];times=[]
    for lang in ("en","es"):
        for split in ("dev_phrase","new_source"):
            locs=c.groups[(lang,split)];ids=np.linspace(0,len(locs)-1,min(8,len(locs)),dtype=int)
            for i,idx in enumerate(ids):
                r,target,lin=c.example(locs[int(idx)])
                t=time.perf_counter();x,mel,pred=voice.speak(r["phones"],lang);ms=(time.perf_counter()-t)*1000;times.append(ms)
                # Compare time-normalized spectral targets and predicted duration.
                dst=np.linspace(0,len(mel)-1,len(target));src=np.arange(len(mel))
                aligned=np.stack([np.interp(dst,src,mel[:,j]) for j in range(MELS)],axis=1)
                actual_spec,_=spec(x)
                if len(actual_spec)!=len(mel):raise ValueError("Unexpected reconstructed frame count")
                name=f"{lang}-{split}-{i}.wav"
                write_wave(a.out/name,x)
                rows.append({"lang":lang,"split":split,"text":r["phrase"],"source":r["voice"],"wav":name,
                    "sha256":sha(a.out/name),"predictedFrames":len(mel),"targetFrames":len(target),
                    "melMAE":float(np.mean(np.abs(aligned-target))),"durationAbsErrorSec":abs(len(mel)-len(target))*.01,
                    "waveRms":float(np.sqrt(np.mean(x*x))),"phaseMelMAE":float(np.mean(np.abs(actual_spec-mel))),
                    "synthesisMs":round(ms,3),"realTimeFactor":round(ms/1000/(len(x)/RATE),5)})
    stats={lang+":"+s:{"samples":len(g),"melMAE":round(float(np.mean([q["melMAE"] for q in g])),5),
        "durationAbsErrorSec":round(float(np.mean([q["durationAbsErrorSec"] for q in g])),5),
        "meanRealTimeFactor":round(float(np.mean([q["realTimeFactor"] for q in g])),5),
        "silent":sum(q["waveRms"]<.001 for q in g)}
        for lang in ("en","es") for s in ("dev_phrase","new_source") for g in [[q for q in rows if q["lang"]==lang and q["split"]==s]]}
    summary={"synthetic":True,"samples":len(rows),"groups":stats,"startupMs":round(startup,3),
        "synthesisP95Ms":round(float(np.percentile(times,95)),3),"peakDiagnosticRssKiB":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
        "modelBytes":sum(voice.m[n+"OnnxBytes"] for n in ("acoustic","vocoder")),
        "limitation":"Generated new waveforms from held-out phone sequences, no copied response clips. Spectral/duration diagnostics do not establish intelligibility or naturalness; process RSS includes corpus validation."}
    (a.out/"results.json").write_text(json.dumps({**summary,"rows":rows},indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_VOICE_EVAL "+json.dumps(summary),flush=True)
if __name__=="__main__":main()
