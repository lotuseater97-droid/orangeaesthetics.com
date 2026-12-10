"""Verify numeric inference against exact saved training-framework predictions."""
import argparse,audioop,json,hashlib,time
from pathlib import Path
from oa_numeric_slot_runtime import NumericSlot
from oa_sequence import np,features
from oa_phone_metrics import PCM_SHA
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("bundle","reference","pcm","cases","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();model=NumericSlot(a.bundle);cases=json.loads(a.cases.read_text(encoding="utf8"));rows=[]
    for profile,want in PCM_SHA.items():
        root=a.pcm/profile;expected=json.loads((a.reference/(profile+"-raw.json")).read_text(encoding="utf8"))
        if expected.get("synthetic") is not True or expected["pcmSha256"]!=want or len(expected["rows"])!=2*len(cases):raise ValueError("Changed fixed result")
        refs={(r["index"],r["condition"]):r for r in expected["rows"]}
        manifest=json.loads((root/"manifest.json").read_text(encoding="utf8"));audio=[]
        for i,c in enumerate(cases):
            pcm=(root/(str(i)+".pcm")).read_bytes();r=manifest["records"][i]
            if r["index"]!=i or r["lang"]!=c["lang"] or hashlib.sha256(pcm).hexdigest()!=r["sha256"]:raise ValueError("Changed fixed PCM")
            audio.append(pcm)
        if hashlib.sha256(b"".join(audio)).hexdigest()!=want:raise ValueError("Changed fixed PCM bundle")
        for i,(c,pcm) in enumerate(zip(cases,audio)):
            for cond in ("clean","phone12db"):
                raw=pcm
                if cond=="phone12db":
                    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32);rng=np.random.default_rng(24117+i);noise=rng.uniform(-1,1,len(x))
                    noise=noise/max(float(np.sqrt(np.mean(noise*noise))),1e-9)
                    raw=np.clip(x+noise*max(1,float(np.sqrt(np.mean(x*x)))/10**(.6)),-32768,32767).astype("<i2").tobytes()
                    raw=audioop.ulaw2lin(audioop.lin2ulaw(raw,2),2)
                f=features(raw);t=time.perf_counter()
                r=model.predict(f,c["lang"],c["context"]) if f is not None else {"phones":[],"guess":None,"accepted":False,"canonical":"","confidence":0.,"score":None,"margin":None,"lexicalText":""}
                ms=(time.perf_counter()-t)*1000;ref=refs[(i,cond)]
                if any(ref[k]!=c[k] for k in ("lang","negative","expected","context")):raise ValueError("Changed fixed case")
                rows.append({"profile":profile,"index":i,"condition":cond,"lang":c["lang"],"negative":c["negative"],"expected":c["expected"],"context":c["context"],**r,"inferenceMs":ms,"phonesEqual":r["phones"]==ref["phones"],"intentEqual":r["guess"]==ref["guess"],"acceptEqual":r["accepted"]==ref["accepted"]})
    result={"synthetic":True,"numericSha256":model.m["numericSha256"],"rows":len(rows),"phoneParity":sum(r["phonesEqual"] for r in rows),"intentParity":sum(r["intentEqual"] for r in rows),"acceptParity":sum(r["acceptEqual"] for r in rows),"inferenceP95Ms":float(np.percentile([r["inferenceMs"] for r in rows],95)),"details":rows}
    a.out.write_text(json.dumps(result,ensure_ascii=False),encoding="utf8");print("OA_SLOT_NUMERIC_PARITY "+json.dumps({k:v for k,v in result.items() if k!="details"}),flush=True)
    if not result["rows"]==result["phoneParity"]==result["intentParity"]==result["acceptParity"]:raise ValueError("Numeric export drift")
if __name__=="__main__":main()
