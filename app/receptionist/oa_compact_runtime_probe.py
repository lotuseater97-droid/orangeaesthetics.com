"""Offline three-component diagnostic; never connects to a call or authorizes an action.
Runs the selected immutable exports through independent synthetic inputs.
No full conversational or clinical acceptance is implied.
"""
import argparse,hashlib,json,os,re,sys,threading,time,unicodedata
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import psutil
import onnxruntime as ort
from oa_sequence import features
from oa_voice_continue_runtime import ContinuedVoice

def sha(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def key(s,n):return int.from_bytes(hashlib.sha256(s.encode()).digest()[:4],"little")%(n-1)+1
def intent(lang,text):
    if lang not in ("en","es") or len(text)>160:raise ValueError("Invalid diagnostic input")
    words=re.findall(r"[^\\W_]+",unicodedata.normalize("NFC",text).casefold(),re.UNICODE) or ["?"]
    if len(words)>40:raise ValueError("Overlong input")
    w=np.zeros((1,len(words)),dtype=np.int64);g=np.zeros((1,len(words),18),dtype=np.int64)
    for i,x in enumerate(words):
        w[0,i]=key(lang+":"+x,4096);z="^"+x+"$"
        a=sorted({key(z[j:j+k],1024) for k in (2,3,4) for j in range(max(0,len(z)-k+1))})[:18];g[0,i,:len(a)]=a
    return {"words":w,"subwords":g,"language":np.array([("en","es").index(lang)],dtype=np.int64)}
def forbidden():
    return sorted(set(k.split(".")[0] for k in sys.modules)&{"torch","torchvision","tensorflow","whisper","transformers","piper_tts","vosk","kokoro","pyarrow","scipy"})
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic-only",action="store_true",required=True);p.add_argument("--models",type=Path,required=True);p.add_argument("--out",type=Path,required=True);a=p.parse_args()
    proc=psutil.Process();samples=[];stop=threading.Event();phase=["idle"]
    def sample():
        while not stop.is_set():
            try:
                children=proc.children(recursive=True);rss=proc.memory_info().rss
                for child in children:
                    try:rss+=child.memory_info().rss
                    except (psutil.NoSuchProcess,psutil.AccessDenied):pass
                samples.append((phase[0],rss,len(children)))
            except (psutil.NoSuchProcess,psutil.AccessDenied):pass
            stop.wait(.01)
    th=threading.Thread(target=sample,daemon=True);th.start()
    def latency(rows):return float(np.percentile(rows,95))
    try:
        if forbidden():raise ValueError("Training runtime imported")
        m=json.loads((a.models/"manifest.json").read_text(encoding="utf8"))
        if m["schema"]!="oa-compact-offline-probe-v1" or m["canExecute"] is not False or m["promotionAllowed"] is not False:raise ValueError("Invalid diagnostic package")
        for name,meta in m["modelFiles"].items():
            f=a.models/name
            if f.stat().st_size!=meta["bytes"] or sha(f)!=meta["sha256"]:raise ValueError("Changed exported inference file")
        phase[0]="load";t=time.perf_counter()
        opt=ort.SessionOptions();opt.intra_op_num_threads=1;opt.inter_op_num_threads=1;opt.enable_cpu_mem_arena=False;opt.enable_mem_pattern=False
        hear=ort.InferenceSession(str(a.models/"hearing.onnx"),sess_options=opt,providers=["CPUExecutionProvider"])
        think=ort.InferenceSession(str(a.models/"thinking.onnx"),sess_options=opt,providers=["CPUExecutionProvider"])
        voice=ContinuedVoice(a.models/"voice");load=(time.perf_counter()-t)*1000
        phase[0]="loaded-idle";time.sleep(.25)
        texts={"en":"i would like to know the price","es":"quisiera saber el precio"}
        phone={"en":[9,17,2,12,6,18,2,14,15],"es":[10,6,2,17,6,18,2,18,15,12]}
        signals=[]
        for sec in (1,3,6):
            x=np.arange(sec*8000,dtype=np.float32)/8000
            raw=(7000*np.sin(2*np.pi*210*x)*(0.75+0.25*np.sin(2*np.pi*3*x))).astype("<i2").tobytes()
            f=features(raw,8000)
            if f is None:raise ValueError("Rejected synthetic numeric input")
            signals.append(f)
        def turn(k):
            l=("en","es")[k%2];t=time.perf_counter()
            h=hear.run(None,{"frames":signals[k%3][None]})[0];hms=(time.perf_counter()-t)*1000
            u=time.perf_counter();q=think.run(None,intent(l,texts[l]))[0];tms=(time.perf_counter()-u)*1000
            u=time.perf_counter();wave,_,_=voice.speak(phone[l],l);sms=(time.perf_counter()-u)*1000
            if not all(np.isfinite(x).all() for x in (h,q,wave)) or not len(wave) or float(np.sqrt(np.mean(wave*wave)))<.00001:raise ValueError("Invalid diagnostic numeric output")
            return {"hearingMs":hms,"thinkingMs":tms,"speakingMs":sms,"totalMs":(time.perf_counter()-t)*1000}
        phase[0]="sequential";cpu0=time.process_time();start=time.perf_counter();seq=[turn(i) for i in range(24)]
        wall=time.perf_counter()-start;cpu=time.process_time()-cpu0
        phase[0]="two-concurrent";start=time.perf_counter()
        with ThreadPoolExecutor(max_workers=2) as pool:con=list(pool.map(turn,range(16)))
        concurrentWall=time.perf_counter()-start
        if forbidden():raise ValueError("Unexpected training dependency")
        report={"schema":"oa-compact-offline-measurement-v1","syntheticOnly":True,"canExecute":False,"promotionAllowed":False,"platform":sys.platform,"parameters":m["parameters"],"totalParameters":m["totalParameters"],"modelBytes":m["modelBytes"],"startupMs":load,"sequentialTurns":len(seq),"concurrentTurns":len(con),"sequentialWallSeconds":wall,"processCpuSeconds":cpu,"cpuCoreEquivalent":cpu/wall,"concurrentWallSeconds":concurrentWall,"sequentialP95Ms":{k:latency([r[k] for r in seq]) for k in seq[0]},"concurrentP95Ms":{k:latency([r[k] for r in con]) for k in con[0]},"loadedTrainingFramework":False,"limitation":"Three selected inference components; synthetic tones, fixed diagnostic text and phonetic synthesis, not connected conversation, call, human listening, or receptionist acceptance."}
    finally:
        stop.set();th.join()
    for state in ("idle","load","loaded-idle","sequential","two-concurrent"):
        subset=[r[1] for r in samples if r[0]==state]
        report[state+"PeakTreeRssBytes"]=max(subset) if subset else None
    report["sampledPeakTreeRssBytes"]=max(r[1] for r in samples);report["maxObservedChildProcesses"]=max(r[2] for r in samples);report["samples"]=len(samples)
    a.out.write_text(json.dumps(report,indent=2),encoding="utf8");print("OA_COMPACT_RUNTIME",json.dumps(report),flush=True)
if __name__=="__main__":main()
