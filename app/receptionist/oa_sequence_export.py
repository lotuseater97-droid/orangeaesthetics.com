"""Export and compare own trained sequence model on immutable development PCM.
Diagnostic only. ONNX Runtime is a general-purpose numeric library, not a
pretrained speech model. No external recognition model or live controller.
"""
import argparse
import json
import time
import audioop
import math
from collections import defaultdict
from pathlib import Path
from oa_sequence import (np,ARCH,DIMS,LABELS,LANGS,SCHEMA,MIN_SCORE,MIN_MARGIN,BANDS,MAX_FRAMES,
                         digest,features,collapse_ctc,decide,softmax)

def load_training(root):
    from oa_sequence_train import SequenceModel,parameters,torch
    mf=root/"manifest.json";p=root/"weights.pt"
    m=json.loads(mf.read_text(encoding="utf8"))
    if m.get("synthetic") is not True or m.get("architecture")!=ARCH or m["dimensions"]!=DIMS or m["labels"]!=[list(x) for x in LABELS] or p.stat().st_size>260*1024*1024 or digest(p)!=m["weightsSha256"]:
        raise ValueError("Invalid exact sequence weights")
    model=SequenceModel(len(m["tokens"]),**DIMS).cpu().eval()
    model.load_state_dict(torch.load(p,map_location="cpu",weights_only=True),strict=True)
    if parameters(model)!=m["parameters"] or any(not bool(torch.isfinite(x).all()) for x in model.parameters()):raise ValueError("Invalid sequence weights")
    return model,m

def export(root,out):
    from onnxruntime.quantization import quantize_dynamic,QuantType
    import torch
    torch.set_num_threads(2);torch.set_num_interop_threads(1)
    model,manifest=load_training(root)
    out.mkdir(parents=True,exist_ok=False)
    fp=out/"sequence-fp32.onnx";qp=out/"sequence-int8.onnx"
    example=(torch.randn(1,110,BANDS),torch.tensor([110]),torch.tensor([0]))
    with torch.no_grad():
        torch.onnx.export(model,example,str(fp),input_names=["frames","lengths","language"],
            output_names=["phones","intent","output_lengths"],opset_version=17,
            dynamic_axes={"frames":{0:"batch",1:"frames"},"lengths":{0:"batch"},"language":{0:"batch"},
                          "phones":{0:"batch",1:"time"},"intent":{0:"batch"},"output_lengths":{0:"batch"}},
            do_constant_folding=True,dynamo=False)
    # Quantize affine matrix weights, not attention's two dynamic activations.
    # Keep convolution and other unsupported operators in FP32.
    quantize_dynamic(str(fp),str(qp),weight_type=QuantType.QInt8,
                     op_types_to_quantize=["MatMul","Gemm"],extra_options={"MatMulConstBOnly":True})
    manifest={**manifest,"format":"onnx-fp32/int8-matmul","fp32Sha256":digest(fp),"int8Sha256":digest(qp),
              "fp32Bytes":fp.stat().st_size,"int8Bytes":qp.stat().st_size}
    (out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_SEQUENCE_EXPORT "+json.dumps({k:manifest[k] for k in ("parameters","fp32Bytes","int8Bytes","fp32Sha256","int8Sha256")}),flush=True)

def rss():
    import resource
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss

def evaluate(bundle,pcm_root,cases_path,profile,format,outfile):
    import onnxruntime as ort
    import hashlib
    # Each format is measured in its own process. No model or optimizer loaded.
    m=json.loads((bundle/"manifest.json").read_text(encoding="utf8"))
    path=bundle/("sequence-"+format+".onnx")
    if m.get("synthetic") is not True or m.get("architecture")!=ARCH or m["labels"]!=[list(x) for x in LABELS] or path.stat().st_size>260*1024*1024 or digest(path)!=m[format+"Sha256"]:
        raise ValueError("Changed bounded model export")
    opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1
    opts.enable_cpu_mem_arena=False;opts.enable_mem_pattern=False
    t=time.perf_counter()
    model=ort.InferenceSession(str(path),sess_options=opts,providers=["CPUExecutionProvider"])
    startup=(time.perf_counter()-t)*1000
    manifest=json.loads((pcm_root/"manifest.json").read_text(encoding="utf8"))
    cases=json.loads(cases_path.read_text(encoding="utf8"))
    if not manifest.get("synthetic") or manifest["mode"]!="recognition" or len(cases)!=len(manifest["records"]):raise ValueError("Wrong synthetic development PCM")
    lex=defaultdict(set)
    for lang,rows in m["lexicon"].items():
        for r in rows:lex[(lang,tuple(r["phones"]))].add(r["label"])
    # This is sample-level diagnostic, not controller task completion. No new
    # generated development audio; known saved V8 PCM, no V9 access.
    rows=[];times=[];all_pcm=[]
    for i,c in enumerate(cases):
        raw=(pcm_root/(str(i)+".pcm")).read_bytes();r=manifest["records"][i]
        if r["index"]!=i or r["lang"]!=c["lang"] or hashlib.sha256(raw).hexdigest()!=r["sha256"]:raise ValueError("Changed fixture")
        all_pcm.append(raw)
        for cond in ("clean","phone12db"):
            audio=raw
            if cond=="phone12db":
                x=np.frombuffer(raw,dtype="<i2").astype(np.float32)
                rng=np.random.default_rng(24117+i);noise=rng.uniform(-1,1,len(x))
                noise=noise/max(float(np.sqrt(np.mean(noise*noise))),1e-9)
                audio=np.clip(x+noise*max(1,float(np.sqrt(np.mean(x*x)))/10**(.6)),-32768,32767).astype("<i2").tobytes()
                audio=audioop.ulaw2lin(audioop.lin2ulaw(audio,2),2)
            f=features(audio);ctx=c["context"];expected=c["expected"]
            if f is None:
                result={"decision":"rejected","text":"","confidence":0.};guess=None;phones=[];ms=0
            else:
                t=time.perf_counter()
                ph,logits,length=model.run(None,{"frames":f[None,:,:],"lengths":np.array([len(f)],dtype=np.int64),
                                     "language":np.array([LANGS.index(c["lang"])],dtype=np.int64)})
                if not np.isfinite(ph).all() or not np.isfinite(logits).all() or not 0<int(length[0])<=ph.shape[1]:raise ValueError("Invalid model output")
                phones=list(collapse_ctc(ph[0,:int(length[0])].argmax(axis=-1)))
                p=softmax(logits[0]);guess=list(LABELS[int(p.argmax())])
                result=decide(logits[0],phones,c["lang"],ctx,lex)
                ms=(time.perf_counter()-t)*1000;times.append(ms)
            accepted=result["decision"]=="accepted"
            correct=accepted and not c["negative"] and result.get("classId")==expected
            rows.append({"index":i,"lang":c["lang"],"condition":cond,"context":ctx,"negative":c["negative"],
                         "expected":expected,"accepted":accepted,"correct":bool(correct),"guess":guess,"phones":phones,
                         "classId":result.get("classId"),"score":result.get("modelScore"),"margin":result.get("margin"),"inferenceMs":round(ms,4)})
    stats={}
    for lang in LANGS:
        for cond in ("clean","phone12db"):
            group=[r for r in rows if r["lang"]==lang and r["condition"]==cond]
            stats[lang+":"+cond]={"supported":sum(not r["negative"] for r in group),"correct":sum(r["correct"] for r in group),
                "wrongAccepted":sum(r["accepted"] and not r["negative"] and not r["correct"] for r in group),
                "negative":sum(r["negative"] for r in group),"falseAccept":sum(r["accepted"] and r["negative"] for r in group),
                "intentTopCorrect":sum(not r["negative"] and r["guess"]==[lang,r["expected"]] for r in group)}
    result={"synthetic":True,"profile":profile,"format":format,"pcmSha256":hashlib.sha256(b"".join(all_pcm)).hexdigest(),
            "stats":stats,"startupMs":round(startup,3),"inferenceP95Ms":round(float(np.percentile(times,95)),3) if times else None,
            "peakProcessRssKiB":rss(),"modelBytes":path.stat().st_size,"rows":rows,
            "limitation":"Raw PCM sample-level pilot; noise is paired within this run, not identical to prior Node controller simulation."}
    outfile.write_text(json.dumps(result,ensure_ascii=False),encoding="utf8")
    print("OA_SEQUENCE_EVAL "+json.dumps({k:v for k,v in result.items() if k!="rows"}),flush=True)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    sub=p.add_subparsers(dest="action",required=True)
    a=sub.add_parser("export");a.add_argument("--training",type=Path,required=True);a.add_argument("--out",type=Path,required=True)
    a=sub.add_parser("evaluate")
    for arg in ("bundle","pcm-root","cases","out"):a.add_argument("--"+arg,type=Path,required=True)
    a.add_argument("--profile",choices=("regression","development"),required=True);a.add_argument("--format",choices=("fp32","int8"),required=True)
    a=p.parse_args()
    if a.action=="export":export(a.training,a.out)
    else:evaluate(a.bundle,a.pcm_root,a.cases,a.profile,a.format,a.out)
