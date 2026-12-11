"""Compare actual synthesized speech using a fixed own listener.
Diagnostic phonetic proxy only: listener shares training lineage and is not
a human rating or independent clinical speech evaluator."""
import argparse,json,audioop
from pathlib import Path
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_v12_phase_runtime import SpanishPhaseVoice
from oa_voice_math import np,write_wave,sha,spec,RATE
from oa_sequence import features,UNKNOWN
from oa_full_hybrid_model import FullListener,attach_full_ctc,full_logp,prefix_decode,torch
from oa_segment_model import pack
from oa_phone_metrics import edit_distance
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("listener","prior","candidate","en","es","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2)
    m=json.loads((a.listener/"manifest.json").read_text(encoding="utf8"));pin="31cd2f40551461c9329ff965530c66d18f8ae9eec6b4989bffd2efaec4d85166"
    if m["weightsSha256"]!=pin or sha(a.listener/"weights.pt")!=pin or m.get("diagnosticOnly") is not True:raise ValueError("Changed frozen listener")
    listener=FullListener(m["tokens"]);opt=torch.optim.AdamW(listener.parameters());attach_full_ctc(listener,opt);listener.load_state_dict(torch.load(a.listener/"weights.pt",map_location="cpu",weights_only=True),strict=True);listener.eval()
    models={"prior":ContinuedVoice(a.prior),"candidate":SpanishPhaseVoice(a.prior,a.candidate)}
    if any(v.m["tokens"]!=m["tokens"] for v in models.values()):raise ValueError("Changed voice inventory")
    a.out.mkdir(parents=True,exist_ok=False);groups={};rows=[]
    for lang,root in (("en",a.en),("es",a.es)):
        plan=json.loads((root/"plan.json").read_text(encoding="utf8"));report=json.loads((root/"results.json").read_text(encoding="utf8"))
        ref={r["text"]:r for r in report["rows"] if r["model"]=="current" and r["decoder"]=="AR" and r["condition"]=="clean"}
        if len(plan)!=33 or len(ref)!=33 or report["failures"]:raise ValueError("Changed fresh evaluation")
        for i,r in enumerate(plan):
            native=root/f"{i}-clean.pcm"
            if sha(native)!=ref[r["text"]]["pcmSha256"]:raise ValueError("Changed held PCM")
            inputs=[("native",native.read_bytes(),None,None)]
            for version,v in models.items():
                wav,mel,linear=v.speak(r["phones"],lang)
                file=a.out/f"{lang}-{i}-{version}.wav";write_wave(file,wav)
                actual,actual_lin=spec(wav)
                consistency=float(np.abs(actual_lin-linear).mean()) if actual_lin.shape==linear.shape else None
                pcm=audioop.ratecv(np.clip(wav*32767,-32768,32767).astype("<i2").tobytes(),2,1,RATE,8000,None)[0]
                inputs.append((version,pcm,sha(file),consistency))
            for version,pcm,wavhash,consistency in inputs:
                f=features(pcm);g=groups.setdefault(lang+":"+version,{"rows":0,"symbols":0,"arEdits":0,"ctcEdits":0,"arExact":0,"ctcExact":0,"unusable":0,"unfinished":0,"phaseConsistencySum":0.,"phaseCount":0})
                g["rows"]+=1;g["symbols"]+=len(r["phones"])
                if f is None:
                    g["unusable"]+=1;hyp=[];ctc=[];done=False
                else:
                    batch=pack([(f,{**r,"label":UNKNOWN})],m["tokens"])
                    with torch.no_grad():
                        h,_,ds=listener.decode(*batch[:3]);x,_,n,*_=listener.encode(*batch[:3]);ctc=prefix_decode(full_logp(listener,x)[0,:int(n[0])])
                    hyp=h[0];done=bool(ds[0])
                ae=edit_distance(r["phones"],hyp);ce=edit_distance(r["phones"],ctc)
                g["arEdits"]+=ae;g["ctcEdits"]+=ce;g["arExact"]+=hyp==r["phones"] and done;g["ctcExact"]+=ctc==r["phones"];g["unfinished"]+=not done
                if consistency is not None:g["phaseConsistencySum"]+=consistency;g["phaseCount"]+=1
                rows.append({"lang":lang,"version":version,"text":r["text"],"arEdits":ae,"ctcEdits":ce,"ar":hyp,"ctc":ctc,"terminated":done,"wavSha256":wavhash,"phaseConsistency":consistency})
    old=[r for r in rows if r["lang"]=="en" and r["version"]=="prior"];new=[r for r in rows if r["lang"]=="en" and r["version"]=="candidate"]
    if len(old)!=33 or len(new)!=33 or any(a["wavSha256"]!=b["wavSha256"] for a,b in zip(old,new)):raise ValueError("English waveform not exactly retained")
    for g in groups.values():
        g["arPER"]=g["arEdits"]/g["symbols"];g["ctcPER"]=g["ctcEdits"]/g["symbols"]
        if g["phaseCount"]:g["meanPhaseConsistency"]=g["phaseConsistencySum"]/g["phaseCount"]
    (a.out/"results.json").write_text(json.dumps({"synthetic":True,"groups":groups,"rows":rows,"limitation":"Frozen own-listener proxy, not independent human intelligibility; no held training."},ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_V12_PHASE_FROZEN_PROXY "+json.dumps(groups),flush=True)
if __name__=="__main__":main()
