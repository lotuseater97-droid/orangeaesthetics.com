"""Preserve a selected known-success mixed-condition V8 pricing pair.

This is a targeted DEVELOPMENT demonstration selected after observing the
fixed evaluation; it is not independent, random, or a success rate.
"""
import argparse,audioop,hashlib,json
from pathlib import Path
from oa_sequence import np
from oa_phone_metrics import PCM_SHA
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("pcm","cases","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();root=a.pcm/"regression";m=json.loads((root/"manifest.json").read_text(encoding="utf8"));cases=json.loads(a.cases.read_text(encoding="utf8"));raw=[]
    if m.get("synthetic") is not True or len(cases)!=len(m["records"]):raise ValueError("Changed fixed fixture")
    for i,c in enumerate(cases):
        b=(root/(str(i)+".pcm")).read_bytes();r=m["records"][i]
        if r["index"]!=i or r["lang"]!=c["lang"] or hashlib.sha256(b).hexdigest()!=r["sha256"]:raise ValueError("Changed fixed PCM row")
        raw.append(b)
    if hashlib.sha256(b"".join(raw)).hexdigest()!=PCM_SHA["regression"]:raise ValueError("Changed fixed PCM corpus")
    a.out.mkdir(parents=True,exist_ok=False);rows=[]
    for i,condition,expected,context in ((8,"phone12db","pricing","menu"),(9,"clean","botox","price")):
        c=cases[i]
        if c["lang"]!="en" or c["negative"] or c["expected"]!=expected or c["context"]!=context:raise ValueError("Changed selected case")
        b=raw[i]
        if condition=="phone12db":
            x=np.frombuffer(b,dtype="<i2").astype(np.float32);rng=np.random.default_rng(24117+i);noise=rng.uniform(-1,1,len(x))
            noise=noise/max(float(np.sqrt(np.mean(noise*noise))),1e-9)
            b=np.clip(x+noise*max(1,float(np.sqrt(np.mean(x*x)))/10**(.6)),-32768,32767).astype("<i2").tobytes()
            b=audioop.ulaw2lin(audioop.lin2ulaw(b,2),2)
        name=str(i)+".pcm";(a.out/name).write_bytes(b);rows.append({"file":name,"sha256":hashlib.sha256(b).hexdigest(),"index":i,"lang":"en","condition":condition,"context":context,"expected":expected})
    (a.out/"manifest.json").write_text(json.dumps({"synthetic":True,"selectedAfterDevelopment":True,"pcmSha256":PCM_SHA["regression"],"rows":rows},indent=2),encoding="utf8")
if __name__=="__main__":main()
