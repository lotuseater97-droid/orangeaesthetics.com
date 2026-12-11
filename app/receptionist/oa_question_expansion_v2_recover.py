"""Recover the three missing authorized Spanish voices only, preserving
the verified original plan and four completed shards byte-for-byte."""
import argparse,json,shutil
from pathlib import Path
from oa_question_expansion_v2 import generate,verify,write,digest,PROFILES
PRIOR="d74b9a03af71c8c8dda82046f5c0c7206b6ae77c6a982b8f2256836855cada1f"
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("partial","assets","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args()
    m=json.loads((a.partial/"manifest.json").read_text(encoding="utf8"))
    if digest(a.partial/"manifest.json")!=PRIOR or m["lang"]!="es" or m["nativeRows"]!=1022 or m["complete"] or len(m["shards"])!=4 or m["planSha256"]!="87fa8d5b28a180c19b9126927d61944566d30eddd94551d5dd99bee5f96b56f0":raise ValueError("Changed exact partial expansion")
    verify(a.partial,m)
    shutil.copytree(a.partial,a.out)
    plan=json.loads((a.out/"plan.json").read_text(encoding="utf8"));original=list(m["shards"])
    m["recoveredFromManifestSha256"]=PRIOR;m["originalProfileErrors"]=m["profileErrors"];m["profileErrors"]=[]
    write(a.out/"manifest.json",m)
    for name,sid,role in PROFILES["es"]:
        if name!="kokoro":continue
        try:m["shards"].append(generate(a.out,a.assets,"es",name,sid,role,plan))
        except Exception as e:m["profileErrors"].append({"voice":"kokoro:"+sid,"error":str(e)})
        write(a.out/"manifest.json",m)
    if m["shards"][:4]!=original:raise ValueError("Existing complete shards changed")
    verify(a.out,m)
    m["complete"]=not m["profileErrors"] and len(m["shards"])==len(PROFILES["es"]) and all(s["complete"] for s in m["shards"])
    m["nativeRows"]=sum(s["nativeRows"] for s in m["shards"]);m["conditionRows"]=sum(s["conditionRows"] for s in m["shards"])
    write(a.out/"manifest.json",m)
    print("OA_SPANISH_RECOVERY "+json.dumps({k:v for k,v in m.items() if k not in ("tokens","shards")}|{"profiles":len(m["shards"]),"nativeHours":sum(s["seconds"] for s in m["shards"])/3600,"manifestSha256":digest(a.out/"manifest.json")}),flush=True)
    if not m["complete"]:raise ValueError("Incomplete Spanish recovery; saved successful shards")
if __name__=="__main__":main()
