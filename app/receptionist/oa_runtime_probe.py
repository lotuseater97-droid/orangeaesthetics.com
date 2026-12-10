"""Synthetic resource/latency probe of both own trained model families in one process.
Not a receptionist, clinical acceptance, controller, or actual call.
"""
import argparse
import hashlib
import json
import sys
import time
from collections import defaultdict
from pathlib import Path
import psutil
from oa_sequence import np,ARCH,LABELS,LANGS,digest,features,collapse_ctc,decide
from oa_voice_runtime import Voice,ort
ASR_SHA="bedd53b150d6f49838121d188c73646d54ccab82fbfc6c9e60a1292279c93984"
VOICE_SHA={"acoustic":"9268e43b3c17cef83a93f8a2ead62e6bc8caf731189bb4d8309fc60f1db45eb6","vocoder":"7a18d4110884f345413174a0f500d4f60b504d20edd230c69ab5fd70ffde8a36"}
PCM_SHA={"regression":"8d1f86f1c22de9afb67e8f4c4aecf7a602e87a2a848a1140fde2725037c64099","development":"5635afd4022535ddae2a766ea5fa8e8575980e68516ce0925ceb079d28f684d2"}
def check_imports():
    forbidden=[k for k in sys.modules if k.split(".")[0] in ("torch","piper_tts","kokoro","transformers","vosk","whisper")]
    if forbidden:raise ValueError("Unexpected external pretrained/training runtime imports")
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for name in ("asr","voice","pcm-root","cases","out"):p.add_argument("--"+name,type=Path,required=True)
    a=p.parse_args();check_imports();proc=psutil.Process()
    def mem():return proc.memory_info().rss
    baseline=mem();t=time.perf_counter()
    am=json.loads((a.asr/"manifest.json").read_text(encoding="utf8"));ap=a.asr/"sequence-int8.onnx"
    if am.get("synthetic") is not True or am["architecture"]!=ARCH or am["labels"]!=[list(x) for x in LABELS] or ap.stat().st_size>70*1024*1024 or am["int8Sha256"]!=ASR_SHA or digest(ap)!=ASR_SHA:raise ValueError("Changed exact ASR export")
    opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1;opts.enable_cpu_mem_arena=False;opts.enable_mem_pattern=False
    asr=ort.InferenceSession(str(ap),sess_options=opts,providers=["CPUExecutionProvider"]);asr_loaded=mem()
    voice=Voice(a.voice)
    if voice.m["tokens"]!=am["tokens"] or any(voice.m[k+"OnnxSha256"]!=v for k,v in VOICE_SHA.items()):raise ValueError("Changed exact voice export")
    both_loaded=mem();startup=(time.perf_counter()-t)*1000
    lex=defaultdict(set);samples={}
    for lang,rows in am["lexicon"].items():
        for r in rows:lex[(lang,tuple(r["phones"]))].add(r["label"])
        # Fixed diagnostic text lengths; not responses to recognized intent.
        choices=sorted(rows,key=lambda x:len(x["phones"]))
        samples[lang]=[choices[len(choices)//4]["phones"],choices[len(choices)*3//4]["phones"]]
    cases=json.loads(a.cases.read_text(encoding="utf8"));rows=[];rss=[baseline,asr_loaded,both_loaded]
    cpu=time.process_time()
    for profile,want in PCM_SHA.items():
        root=a.pcm_root/profile;m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
        if m.get("synthetic") is not True or m["mode"]!="recognition" or len(cases)!=len(m["records"]):raise ValueError("Changed fixture profile")
        audio=[]
        for i,c in enumerate(cases):
            raw=(root/(str(i)+".pcm")).read_bytes();r=m["records"][i]
            if r["index"]!=i or r["lang"]!=c["lang"] or hashlib.sha256(raw).hexdigest()!=r["sha256"]:raise ValueError("Changed fixture row")
            audio.append(raw)
        if hashlib.sha256(b"".join(audio)).hexdigest()!=want:raise ValueError("Changed fixture bundle")
        for i,(c,raw) in enumerate(zip(cases,audio)):
            t=time.perf_counter();f=features(raw)
            if f is None:accepted=False
            else:
                ph,logits,l=asr.run(None,{"frames":f[None,:,:],"lengths":np.array([len(f)],dtype=np.int64),"language":np.array([LANGS.index(c["lang"])],dtype=np.int64)})
                if not np.isfinite(ph).all() or not np.isfinite(logits).all():raise ValueError("Nonfinite ASR output")
                phones=collapse_ctc(ph[0,:int(l[0])].argmax(axis=-1))
                accepted=decide(logits[0],phones,c["lang"],c["context"],lex)["decision"]=="accepted"
            recognize_ms=(time.perf_counter()-t)*1000
            x,_,_=voice.speak(samples[c["lang"]][i%2],c["lang"])
            total_ms=(time.perf_counter()-t)*1000;rss.append(mem())
            rows.append({"profile":profile,"index":i,"lang":c["lang"],"recognized":accepted,"asrMs":recognize_ms,"totalMs":total_ms,"waveSamples":len(x),"waveRms":float(np.sqrt(np.mean(x*x)))})
    check_imports()
    if sys.platform.startswith("linux"):
        import resource
        os_peak=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*1024
    else:os_peak=getattr(proc.memory_info(),"peak_wset",max(rss))
    result={"synthetic":True,"platform":sys.platform,"turns":len(rows),"recognized":sum(r["recognized"] for r in rows),
            "baselineRssBytes":baseline,"asrLoadedRssBytes":asr_loaded,"bothLoadedRssBytes":both_loaded,
            "sampledPeakRssBytes":max(rss),"osPeakRssBytes":max(os_peak,max(rss)),"startupMs":round(startup,3),
            "recognitionP95Ms":round(float(np.percentile([r["asrMs"] for r in rows],95)),3),
            "listenAndSynthesizeP95Ms":round(float(np.percentile([r["totalMs"] for r in rows],95)),3),
            "cpuSeconds":round(time.process_time()-cpu,3),"silent":sum(r["waveRms"]<.001 for r in rows),
            "loadedTrainingFramework":False,
            "limitation":"Two own model families, single CPU process, sequential saved PCM and fixed phonetic synthesis; no conversation controller, TTS intelligibility, natural response, full process-tree or office acceptance."}
    a.out.write_text(json.dumps({**result,"rows":rows},indent=2),encoding="utf8")
    print("OA_OWN_RUNTIME "+json.dumps(result),flush=True)
if __name__=="__main__":main()
