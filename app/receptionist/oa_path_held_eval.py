"""Evaluate completed path-trained model on the exact untouched fresh PCM.
Use frozen previous comparison records, never train on the held challenge."""
import argparse,json
from pathlib import Path
from oa_sequence import np,digest,features
from oa_phone_metrics import edit_distance
from oa_full_hybrid_model import FullListener,attach_full_ctc,full_logp,prefix_decode,torch
PIN="e2ff61a9fe34d863882a1c574614c7a4bfa4f7512bb5f02cb6475d04611a6066"
PLANS={"en":("d039572d7a4ad08841807f386d076b9ed4b2bf152c5032770e91bd79aa5773c1","c51f0acd3378816008fed75c1b95d27e1656110557b377ecdfcafef9b11ee0ed"),"es":("6fbce25089c60eabae96f65a8e36ae38d3b5d69a4685637a091c125ab42ceeb5","1c735f4be718ac5b9e125c36e4e9f9ae4bf83e3e4c1e24f1611f96acc9077c05")}
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("model","en","es","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1)
    m=json.loads((a.model/"manifest.json").read_text(encoding="utf8"))
    if m.get("synthetic") is not True or m.get("diagnosticOnly") is not True or m["weightsSha256"]!=PIN or digest(a.model/"weights.pt")!=PIN:raise ValueError("Changed exact listener")
    net=FullListener(m["tokens"]);opt=torch.optim.AdamW(net.parameters());attach_full_ctc(net,opt);net.load_state_dict(torch.load(a.model/"weights.pt",map_location="cpu",weights_only=True),strict=True);net.eval()
    groups={};rows=[]
    for lang,root in (("en",a.en),("es",a.es)):
        if (digest(root/"plan.json"),digest(root/"results.json"))!=PLANS[lang]:raise ValueError("Changed exact held challenge")
        plan=json.loads((root/"plan.json").read_text(encoding="utf8"));report=json.loads((root/"results.json").read_text(encoding="utf8"))
        previous={(r["text"],r["condition"],r["decoder"]):r for r in report["rows"] if r["model"]=="current"}
        if len(plan)!=33 or len(previous)!=132 or report["failures"]:raise ValueError("Changed held coverage")
        for i,r in enumerate(plan):
            for cond in ("clean","phone12db"):
                old=previous[(r["text"],cond,"AR")];fp=root/f"{i}-{cond}.pcm"
                if digest(fp)!=old["pcmSha256"] or r["phones"]!=old["phones"]:raise ValueError("Changed exact PCM")
                f=features(fp.read_bytes());stored=np.load(root/f"{i}-{cond}.npy",allow_pickle=False)
                if f is None or f.shape!=stored.shape or not np.allclose(f,stored,atol=1e-6):raise ValueError("Changed feature extraction")
                frames=torch.from_numpy(f[None]);length=torch.tensor([len(f)]);language=torch.tensor([0 if lang=="en" else 1])
                with torch.no_grad():
                    h,_,d=net.decode(frames,length,language);x,_,n,*_=net.encode(frames,length,language);ctc=prefix_decode(full_logp(net,x)[0,:int(n[0])])
                for decoder,hyp,done in (("AR",h[0],bool(d[0])),("CTC",ctc,None)):
                    prev=previous[(r["text"],cond,decoder)]
                    for version,seq,end in (("previous",prev["hypothesis"],prev["terminated"]),("current",hyp,done)):
                        g=groups.setdefault(":".join((lang,cond,decoder,version)),{"rows":0,"symbols":0,"edits":0,"exact":0,"unfinished":0})
                        e=edit_distance(r["phones"],seq);exact=seq==r["phones"] and end is not False
                        g["rows"]+=1;g["symbols"]+=len(r["phones"]);g["edits"]+=e;g["exact"]+=exact;g["unfinished"]+=end is False
                        rows.append({"lang":lang,"text":r["text"],"category":r["category"],"condition":cond,"decoder":decoder,"version":version,"hypothesis":seq,"edits":e,"exact":exact,"terminated":end,"pcmSha256":old["pcmSha256"]})
    for g in groups.values():g["PER"]=g["edits"]/g["symbols"]
    a.out.mkdir(parents=True,exist_ok=False);(a.out/"results.json").write_text(json.dumps({"synthetic":True,"diagnosticOnly":True,"weightsSha256":PIN,"groups":groups,"rows":rows,"limitation":"Frozen novel synthetic challenge; no training, no independent human caller or V9 acceptance."},ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_PATH_FROZEN_CHALLENGE "+json.dumps(groups),flush=True)
if __name__=="__main__":main()
