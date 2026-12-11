"""Actual free-running token decoding on unchanged saved V8 development PCM."""
import argparse,audioop,hashlib,json,time
from collections import defaultdict
from pathlib import Path
from oa_sequence import np,LANGS,LABELS,features,decide,softmax,digest
from oa_phone_metrics import PCM_SHA,score,BASE_SHA
from oa_margin_diversity_model import LengthARListener as Listener,ARCH,torch
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("training","base","pcm","cases","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1)
    m=json.loads((a.training/"manifest.json").read_text(encoding="utf8"));w=a.training/"weights.pt"
    if m.get("synthetic") is not True or m["architecture"]!=ARCH or m["labels"]!=[list(x) for x in LABELS] or digest(w)!=m["weightsSha256"] or w.stat().st_size>25*1024*1024:raise ValueError("Changed length-guided AR weights")
    if digest(a.base)!=BASE_SHA:raise ValueError("Changed reference corpus")
    reference=json.loads(a.base.read_text(encoding="utf8"));cases=json.loads(a.cases.read_text(encoding="utf8"))
    if reference["tokens"]!=m["tokens"] or reference["lexicon"]!=m["lexicon"]:raise ValueError("Changed phonetic contract")
    model=Listener(m["tokens"]);model.load_state_dict(torch.load(w,map_location="cpu",weights_only=True),strict=True);model.eval()
    lex=defaultdict(set)
    for lang,rs in m["lexicon"].items():
        for r in rs:lex[(lang,tuple(r["phones"]))].add(r["label"])
    a.out.mkdir(parents=True,exist_ok=False);totals={"supported":0,"correct":0,"wrong":0,"negative":0,"false":0,"intentTopCorrect":0,"blank":0,"edits":0,"symbols":0,"exact":0,"unterminated":0}
    for profile,want in PCM_SHA.items():
        root=a.pcm/profile;manifest=json.loads((root/"manifest.json").read_text(encoding="utf8"))
        if manifest.get("synthetic") is not True or manifest["mode"]!="recognition" or len(manifest["records"])!=len(cases):raise ValueError("Changed fixed PCM")
        raw=[]
        for i,c in enumerate(cases):
            pcm=(root/(str(i)+".pcm")).read_bytes();r=manifest["records"][i]
            if r["index"]!=i or r["lang"]!=c["lang"] or hashlib.sha256(pcm).hexdigest()!=r["sha256"]:raise ValueError("Changed PCM identity")
            raw.append(pcm)
        if hashlib.sha256(b"".join(raw)).hexdigest()!=want:raise ValueError("Changed immutable PCM bundle")
        rows=[]
        for i,(c,pcm) in enumerate(zip(cases,raw)):
            for cond in ("clean","phone12db"):
                audio=pcm
                if cond=="phone12db":
                    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32);rng=np.random.default_rng(24117+i);noise=rng.uniform(-1,1,len(x))
                    noise=noise/max(float(np.sqrt(np.mean(noise*noise))),1e-9)
                    audio=np.clip(x+noise*max(1,float(np.sqrt(np.mean(x*x)))/10**(.6)),-32768,32767).astype("<i2").tobytes()
                    audio=audioop.ulaw2lin(audioop.lin2ulaw(audio,2),2)
                f=features(audio);hyp=[];guess=None;finished=False;ms=0.;d={"decision":"rejected"}
                if f is not None:
                    t=time.perf_counter()
                    with torch.no_grad():seq,logits,done=model.decode(torch.from_numpy(f[None]),torch.tensor([len(f)]),torch.tensor([LANGS.index(c["lang"])]))
                    ms=(time.perf_counter()-t)*1000
                    hyp=seq[0];finished=bool(done[0]);z=logits[0].numpy();guess=list(LABELS[int(softmax(z).argmax())])
                    # No EOS => reject. Never truncate a request to turn it into
                    # an approved alias. All original intent/sequence gates unchanged.
                    d=decide(z,hyp if finished else [],c["lang"],c["context"],lex)
                ok=d["decision"]=="accepted";correct=bool(ok and not c["negative"] and d.get("classId")==c["expected"])
                rows.append({"index":i,"lang":c["lang"],"condition":cond,"context":c["context"],"negative":c["negative"],"expected":c["expected"],"accepted":ok,"correct":correct,"guess":guess,"phones":hyp,"terminated":finished,"classId":d.get("classId"),"score":d.get("modelScore"),"margin":d.get("margin"),"inferenceMs":ms})
                totals["supported"]+=not c["negative"];totals["negative"]+=c["negative"];totals["correct"]+=correct;totals["wrong"]+=bool(ok and not correct and not c["negative"]);totals["false"]+=bool(ok and c["negative"])
                totals["intentTopCorrect"]+=bool(not c["negative"] and guess==[c["lang"],c["expected"]]);totals["unterminated"]+=not finished
        r={"synthetic":True,"profile":profile,"format":"fp32","pcmSha256":want,"architecture":ARCH,"rows":rows}
        s=score(r,cases,reference)
        for g in s["groups"].values():
            for k,src in (("blank","blank"),("edits","edits"),("symbols","referenceSymbols"),("exact","exactPhones")):totals[k]+=g[src]
        (a.out/(profile+"-raw.json")).write_text(json.dumps(r,ensure_ascii=False),encoding="utf8")
        (a.out/(profile+"-metrics.json")).write_text(json.dumps(s,ensure_ascii=False),encoding="utf8")
        print("OA_MARGIN_DIVERSITY_FIXED "+json.dumps({"profile":profile,"groups":s["groups"]}),flush=True)
    totals["phoneSymbolErrorRate"]=totals["edits"]/totals["symbols"];totals["synthetic"]=True;totals["sentinelPassed"]=m["sentinelPassed"];totals["scaleSteps"]=m["scaleSteps"]
    # Development comparison only, no model promotion. Require actual sequence
    # improvement, some exact phones, correct intent ranking, and no wrong accepts.
    dev=json.loads((a.training/"internal-dev.json").read_text(encoding="utf8"))["groups"]
    g=list(dev.values())
    totals["heldRows"]=sum(x["rows"] for x in g)
    totals["heldExact"]=sum(x["exact"] for x in g)
    totals["heldPER"]=sum(x["edits"] for x in g)/sum(x["symbols"] for x in g)
    totals["heldUnterminated"]=sum(x["rows"]-x["terminated"] for x in g)
    totals["developmentImproved"]=bool(m["sentinelPassed"] and m["scaleSteps"] and totals["phoneSymbolErrorRate"]<789/1804 and totals["exact"]>=55 and totals["intentTopCorrect"]>=79 and totals["correct"]>=18 and totals["wrong"]==totals["false"]==totals["unterminated"]==0 and totals["heldRows"]==288 and totals["heldExact"]>=58 and totals["heldPER"]<=0.43044077134986225 and totals["heldUnterminated"]==0)
    (a.out/"summary.json").write_text(json.dumps(totals,indent=2),encoding="utf8");print("OA_MARGIN_DIVERSITY_FIXED_TOTAL "+json.dumps(totals),flush=True)
if __name__=="__main__":main()
