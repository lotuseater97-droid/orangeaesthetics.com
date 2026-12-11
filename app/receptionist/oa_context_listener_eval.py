"""Read frozen challenge PCM after learning. No text lookup or held tuning."""
import argparse,json
from pathlib import Path
from oa_sequence import np,digest,features,UNKNOWN
from oa_phone_metrics import edit_distance
from oa_full_hybrid_model import FullListener,attach_full_ctc,full_logp,prefix_decode,torch
from oa_segment_model import pack
from oa_context_listener_model import ContextListener,ARCH as CONTEXT_ARCH
def load(root):
    m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if m.get("synthetic") is not True or m.get("diagnosticOnly") is not True or digest(root/"weights.pt")!=m["weightsSha256"]:raise ValueError("Changed model identity")
    net=(ContextListener if m["architecture"]==CONTEXT_ARCH else FullListener)(m["tokens"]);opt=torch.optim.AdamW(net.parameters());attach_full_ctc(net,opt)
    net.load_state_dict(torch.load(root/"weights.pt",map_location="cpu",weights_only=True),strict=True)
    return net.eval(),m
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("prior","candidate","en","es","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);models={k:load(getattr(a,k)) for k in ("prior","candidate")}
    if models["candidate"][1]["initialWeightsSha256"]!=models["prior"][1]["weightsSha256"]:raise ValueError("Unexpected model lineage")
    tokens=models["prior"][1]["tokens"];groups={};rows=[]
    for lang,root in (("en",a.en),("es",a.es)):
        plan=json.loads((root/"plan.json").read_text(encoding="utf8"));report=json.loads((root/"results.json").read_text(encoding="utf8"))
        if len(plan)!=33 or report["failures"] or digest(root/"plan.json")!=models["candidate"][1]["freshChallengePlanSha256"][lang]:raise ValueError("Changed held challenge")
        frozen={(r["text"],r["condition"]):r for r in report["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
        if len(frozen)!=66:raise ValueError("Missing frozen PCM")
        for i,r in enumerate(plan):
            for cond in ("clean","phone12db"):
                fp=root/f"{i}-{cond}.pcm";old=frozen[(r["text"],cond)]
                if digest(fp)!=old["pcmSha256"] or old["phones"]!=r["phones"]:raise ValueError("Changed held recording")
                f=features(fp.read_bytes());stored=np.load(root/f"{i}-{cond}.npy",allow_pickle=False)
                if f is None or f.shape!=stored.shape or not np.allclose(f,stored,atol=1e-6):raise ValueError("Changed feature extraction")
                b=pack([(f,{**r,"label":UNKNOWN})],tokens)
                with torch.no_grad():
                    for version,(m,manifest) in models.items():
                        h,_,done=m.decode(*b[:3]);x,_,n,*_=m.encode(*b[:3]);ctc=prefix_decode(full_logp(m,x)[0,:int(n[0])])
                        for decoder,seq,end in (("AR",h[0],done[0]),("CTC",ctc,None)):
                            g=groups.setdefault(":".join((lang,cond,version,decoder)),{"rows":0,"symbols":0,"edits":0,"exact":0,"unfinished":0})
                            errors=edit_distance(r["phones"],seq);exact=seq==r["phones"] and end is not False
                            g["rows"]+=1;g["symbols"]+=len(r["phones"]);g["edits"]+=errors;g["exact"]+=exact;g["unfinished"]+=end is False
                            rows.append({"lang":lang,"text":r["text"],"category":r["category"],"condition":cond,"version":version,"decoder":decoder,"hypothesis":seq,"edits":errors,"exact":exact,"terminated":end,"pcmSha256":old["pcmSha256"]})
    for g in groups.values():g["PER"]=g["edits"]/g["symbols"]
    a.out.write_text(json.dumps({"synthetic":True,"diagnosticOnly":True,"groups":groups,"rows":rows},ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_CONTEXT_LISTENER_FROZEN_CHALLENGE "+json.dumps(groups),flush=True)
if __name__=="__main__":main()
