"""Compare prior/new/learned-phase synthesis on the same disjoint targets."""
import argparse,json,time
from pathlib import Path
from oa_voice_continue_train import Mixed
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_voice_runtime import Voice
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_math import np,sha,spec,reconstruct,write_wave,MELS,RATE
def measure(x,m,tgt,lin,targetlin):
    src=np.arange(len(m));dst=np.linspace(0,len(m)-1,len(tgt))
    aligned=np.stack([np.interp(dst,src,m[:,j]) for j in range(MELS)],axis=1)
    actual,actual_lin=spec(x)
    if actual.shape!=m.shape or actual_lin.shape!=lin.shape:raise ValueError("Changed synthesized frame geometry")
    return {"melMAE":float(np.abs(aligned-tgt).mean()),"durationAbsErrorSec":abs(len(m)-len(tgt))*.01,"phaseMelMAE":float(np.abs(actual-m).mean()),"phaseLinearMAE":float(np.abs(actual_lin-lin).mean()),"waveRms":float(np.sqrt(np.mean(x*x))),"clippingFraction":float(np.mean(np.abs(x)>=.98))}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","prior","bundle","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();c=Mixed(Corpus(a.old),CompleteCorpus(a.phrase,a.plan));old=ContinuedVoice(a.prior);new=ContinuedVoice(a.bundle)
    if new.m["tokens"]!=c.tokens or old.m["tokens"]!=c.tokens or new.m["phraseSha256"]!=c.new.sha:raise ValueError("Wrong voice inventory or corpus")
    a.out.mkdir(parents=True,exist_ok=False);rows=[]
    for lang in ("en","es"):
        for group,locs,reader in (
            ("response_phrase",c.dev[(lang,"dev_phrase")],c.new.rexample),
            ("response_task_source",c.dev[(lang,"dev_source")],c.new.rexample),
            ("original_phrase",c.old.groups[(lang,"dev_phrase")],c.old.example),
            ("original_source",c.old.groups[(lang,"new_source")],c.old.example)):
            for i,j in enumerate(np.linspace(0,len(locs)-1,min(6,len(locs)),dtype=int)):
                r,tgt,targetlin=reader(locs[int(j)])
                t=time.perf_counter();ox,om,ol=old.speak(r["phones"],lang);oldms=(time.perf_counter()-t)*1000
                t=time.perf_counter();m,l=new.predict(r["phones"],lang);predms=(time.perf_counter()-t)*1000
                t=time.perf_counter();nx=reconstruct(l);newms=predms+(time.perf_counter()-t)*1000
                t=time.perf_counter();px=new.waveform(m,l);phasems=predms+(time.perf_counter()-t)*1000
                for version,x,mel,linear,ms in (("prior",ox,om,ol,oldms),("continued_numeric",nx,m,l,newms),("continued_learned_phase",px,m,l,phasems)):
                    name=f"{lang}-{group}-{i}-{version}.wav";write_wave(a.out/name,x)
                    rows.append({"lang":lang,"group":group,"version":version,"text":r["phrase"],"source":r["voice"],"wav":name,"sha256":sha(a.out/name),"synthesisMs":ms,"realTimeFactor":ms/1000/(len(x)/RATE),**measure(x,mel,tgt,linear,targetlin)})
    groups={}
    for row in rows:groups.setdefault(":".join(row[k] for k in ("lang","group","version")),[]).append(row)
    stats={k:{"rows":len(v),"silent":sum(r["waveRms"]<.001 for r in v),**{metric:round(float(np.mean([r[metric] for r in v])),6) for metric in ("melMAE","durationAbsErrorSec","phaseMelMAE","phaseLinearMAE","realTimeFactor","clippingFraction")}} for k,v in groups.items()}
    # Complete approved responses, not just individual chunks; preserve exact
    # text and order and refuse unsupported material. This is coverage only.
    full=[]
    for lang in ("en","es"):
        approved=[r for r in c.new.front.m["responses"] if r["lang"]==lang]
        for i in np.linspace(0,len(approved)-1,4,dtype=int):
            r=approved[int(i)];seqs=c.new.front.response(lang,r["text"],True);parts=[]
            for phones in seqs:
                x,_,_=new.speak(list(phones),lang);parts.append(x)
            x=np.concatenate([np.concatenate((p,np.zeros(960,dtype=np.float32))) for p in parts])
            name=f"{lang}-approved-full-{i}.wav";write_wave(a.out/name,x)
            full.append({"lang":lang,"text":r["text"],"chunks":len(seqs),"wav":name,"sha256":sha(a.out/name),"seconds":len(x)/RATE,"rms":float(np.sqrt(np.mean(x*x)))})
    result={"synthetic":True,"groups":stats,"rows":rows,"fullApprovedResponses":full,"limitations":"Task-source voices were seen in prior short speech training; spectral and duration metrics do not establish human intelligibility or naturalness. Full approved response coverage is not caller conversation acceptance."}
    (a.out/"results.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_VOICE_CONTINUE_EVAL "+json.dumps({"groups":stats,"generated":len(rows),"fullApproved":len(full),"silentFull":sum(r["rms"]<.001 for r in full)}),flush=True)
if __name__=="__main__":main()
