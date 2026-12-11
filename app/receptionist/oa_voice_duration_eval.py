"""Same reconstruction method across all three saved voice candidates."""
import argparse,json,time
from pathlib import Path
from oa_voice_quality_train import Mixed
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_quality_eval import measure
from oa_voice_math import np,sha,write_wave,reconstruct,RATE
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","prior","quality","candidate","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();c=Mixed(Corpus(a.old),CompleteCorpus(a.phrase,a.plan))
    models={k:ContinuedVoice(getattr(a,k)) for k in ("prior","quality","candidate")}
    if any(v.m["tokens"]!=c.tokens or v.m["phraseSha256"]!=c.new.sha for v in models.values()):raise ValueError("Changed voice lineage")
    a.out.mkdir(parents=True,exist_ok=False);rows=[]
    for lang in ("en","es"):
        for group,locs,reader in (("response_phrase",c.dev[(lang,"dev_phrase")],c.new.rexample),("response_task_source",c.dev[(lang,"dev_source")],c.new.rexample),("original_phrase",c.old.groups[(lang,"dev_phrase")],c.old.example),("original_source",c.old.groups[(lang,"new_source")],c.old.example)):
            for i,j in enumerate(np.linspace(0,len(locs)-1,min(6,len(locs)),dtype=int)):
                r,tgt,targetlin=reader(locs[int(j)])
                for version,v in models.items():
                    t=time.perf_counter();m,l=v.predict(r["phones"],lang)
                    # Identical numeric reconstruction for fair comparison.
                    x=reconstruct(l);ms=(time.perf_counter()-t)*1000
                    name=f"{lang}-{group}-{i}-{version}.wav";write_wave(a.out/name,x)
                    rows.append({"lang":lang,"group":group,"version":version,"text":r["phrase"],"wav":name,"sha256":sha(a.out/name),"durationSignedSec":(len(m)-len(tgt))*.01,"synthesisMs":ms,**measure(x,m,tgt,l,targetlin)})
    groups={}
    for r in rows:groups.setdefault(":".join(r[k] for k in ("lang","group","version")),[]).append(r)
    metrics=("melMAE","durationAbsErrorSec","durationSignedSec","phaseMelMAE","phaseLinearMAE","clippingFraction","synthesisMs")
    stats={k:{"rows":len(v),"silent":sum(r["waveRms"]<.001 for r in v),**{m:float(np.mean([r[m] for r in v])) for m in metrics}} for k,v in groups.items()}
    summaries={}
    for lang in ("en","es"):
        for version in models:
            rs=[r for r in rows if r["lang"]==lang and r["version"]==version]
            summaries[lang+":"+version]={"rows":len(rs),"silent":sum(r["waveRms"]<.001 for r in rs),**{m:float(np.mean([r[m] for r in rs])) for m in metrics}}
    full=[]
    for lang in ("en","es"):
        approved=[r for r in c.new.front.m["responses"] if r["lang"]==lang]
        for i in np.linspace(0,len(approved)-1,min(8,len(approved)),dtype=int):
            r=approved[int(i)];seqs=c.new.front.response(lang,r["text"],True);parts=[]
            for phones in seqs:
                m,l=models["candidate"].predict(list(phones),lang)
                parts.append(reconstruct(l))
            x=np.concatenate([np.concatenate((p,np.zeros(960,dtype=np.float32))) for p in parts])
            name=f"{lang}-approved-full-{i}.wav";write_wave(a.out/name,x)
            full.append({"lang":lang,"text":r["text"],"chunks":len(seqs),"wav":name,"sha256":sha(a.out/name),"seconds":len(x)/RATE,"rms":float(np.sqrt(np.mean(x*x)))})
    gate=all(summaries[lang+":candidate"]["durationAbsErrorSec"]<=min(summaries[lang+":"+v]["durationAbsErrorSec"] for v in ("prior","quality")) and summaries[lang+":candidate"]["melMAE"]<=summaries[lang+":quality"]["melMAE"]*1.03 and summaries[lang+":candidate"]["silent"]==0 for lang in ("en","es"))
    result={"synthetic":True,"groups":stats,"summaries":summaries,"rows":rows,"fullApprovedResponses":full,"durationGate":gate,"limitation":"Numerical comparative development evidence only; no human intelligibility or naturalness claim."}
    (a.out/"results.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_DURATION_EVAL "+json.dumps({"summaries":summaries,"generated":len(rows),"fullApproved":len(full),"silentFull":sum(r["rms"]<.001 for r in full),"durationGate":gate}),flush=True)
if __name__=="__main__":main()
