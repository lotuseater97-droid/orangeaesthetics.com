"""Exact original and untouched additional holdout comparison of shared voice.
No training or calibration on these rows. Numeric waveform reconstruction is
identical for all versions. Save comparative recordings for listening review.
"""
import argparse,json,time,hashlib
from pathlib import Path
from oa_voice_quality_train import Mixed
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_quality_eval import measure
from oa_voice_math import np,sha,write_wave,reconstruct,RATE
from oa_phone_metrics import normalized
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","prior","quality","additive","candidate","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();c=Mixed(Corpus(a.old),CompleteCorpus(a.phrase,a.plan))
    models={k:ContinuedVoice(getattr(a,k)) for k in ("prior","quality","additive","candidate")}
    if any(v.m["tokens"]!=c.tokens or v.m["phraseSha256"]!=c.new.sha for v in models.values()):raise ValueError("Changed voice lineage")
    a.out.mkdir(parents=True,exist_ok=False);rows=[];identities=set();parity=[]
    for lang in ("en","es"):
        groups=(("response_phrase",c.dev[(lang,"dev_phrase")],c.new.rexample),("response_task_source",c.dev[(lang,"dev_source")],c.new.rexample),("original_phrase",c.old.groups[(lang,"dev_phrase")],c.old.example),("original_source",c.old.groups[(lang,"new_source")],c.old.example))
        for group,locs,reader in groups:
            prev=set(np.linspace(0,len(locs)-1,min(6,len(locs)),dtype=int).tolist())
            remain=[j for j in range(len(locs)) if j not in prev]
            additional=sorted(remain,key=lambda j:hashlib.sha256(f"{lang}:{group}:{j}:fresh-duration".encode()).hexdigest())[:12]
            for split,indices in (("original",sorted(prev)),("additional",additional)):
                for j in indices:
                    r,tgt,targetlin=reader(locs[j])
                    ident=(lang,r["voice"],normalized(r["phrase"]),group)
                    if ident in identities:continue
                    identities.add(ident)
                    predicted={}
                    for version,v in models.items():
                        t=time.perf_counter();m,l=v.predict(r["phones"],lang)
                        predicted[version]=(m,l)
                        x=reconstruct(l);ms=(time.perf_counter()-t)*1000
                        name=f"{lang}-{group}-{j}-{version}.wav";write_wave(a.out/name,x)
                        rows.append({"lang":lang,"group":group,"split":split,"version":version,"source":r["voice"],"text":r["phrase"],"wav":name,"sha256":sha(a.out/name),"durationSignedSec":(len(m)-len(tgt))*.01,"synthesisMs":ms,**measure(x,m,tgt,l,targetlin)})
                    source="quality" if lang=="en" else "additive"
                    m,l=predicted["candidate"];sm,sl=predicted[source]
                    if m.shape!=sm.shape or l.shape!=sl.shape:raise ValueError("Duration routing changed source geometry")
                    drift=max(float(np.max(np.abs(m-sm))),float(np.max(np.abs(l-sl))))
                    if drift>1e-4:raise ValueError("Shared graph drift")
                    parity.append(drift)
    metrics=("melMAE","durationAbsErrorSec","durationSignedSec","phaseMelMAE","phaseLinearMAE","clippingFraction","synthesisMs")
    summaries={}
    for split in ("original","additional"):
        for lang in ("en","es"):
            for version in models:
                rs=[r for r in rows if r["lang"]==lang and r["version"]==version and r["split"]==split]
                if not rs:raise ValueError("Missing distinct holdout")
                summaries[f"{split}:{lang}:{version}"]={"rows":len(rs),"silent":sum(r["waveRms"]<.001 for r in rs),**{m:float(np.mean([r[m] for r in rs])) for m in metrics}}
    full=[]
    for lang in ("en","es"):
        approved=[r for r in c.new.front.m["responses"] if r["lang"]==lang]
        for i,r in enumerate(approved):
            seqs=c.new.front.response(lang,r["text"],True);parts=[]
            for phones in seqs:
                m,l=models["candidate"].predict(list(phones),lang);parts.append(reconstruct(l))
            x=np.concatenate([np.concatenate((p,np.zeros(960,dtype=np.float32))) for p in parts])
            name=f"{lang}-approved-full-{i}.wav";write_wave(a.out/name,x)
            full.append({"lang":lang,"text":r["text"],"chunks":len(seqs),"wav":name,"sha256":sha(a.out/name),"seconds":len(x)/RATE,"rms":float(np.sqrt(np.mean(x*x)))})
    # Equal performance to the best of the previous duration candidates is
    # acceptable; no claim of an independent new corpus or human intelligibility.
    gate=True
    for split in ("original","additional"):
        for lang in ("en","es"):
            g=lambda v:summaries[f"{split}:{lang}:{v}"]
            gate=gate and g("candidate")["durationAbsErrorSec"]<=min(g(v)["durationAbsErrorSec"] for v in ("prior","quality","additive"))+1e-6 and g("candidate")["melMAE"]<=g("quality")["melMAE"]*1.03 and g("candidate")["silent"]==0
    result={"synthetic":True,"summaries":summaries,"rows":rows,"fullApprovedResponses":full,"parityRows":len(parity),"maxSpectralDrift":max(parity),"durationGate":gate,"limitation":"Additional rows drawn from existing disjoint dev splits, not a new independent voice corpus or human intelligibility acceptance."}
    (a.out/"results.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_BILINGUAL_DURATION_EVAL "+json.dumps({k:v for k,v in result.items() if k not in ("rows","fullApprovedResponses")}|{"generated":len(rows),"fullApproved":len(full),"silentFull":sum(r["rms"]<.001 for r in full)}),flush=True)
if __name__=="__main__":main()
