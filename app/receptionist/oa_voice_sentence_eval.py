"""Compare actual voice on new complete-sentence holdout, old response
regression and all approved responses. Save native reference and output WAV."""
import argparse,json,time,hashlib
from pathlib import Path
from oa_voice_sentence_data import SentenceVoiceData
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_quality_eval import measure
from oa_voice_math import np,sha,write_wave,reconstruct,RATE
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","shared","detail","candidate","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();c=SentenceVoiceData(Corpus(a.old),CompleteCorpus(a.phrase,a.plan))
    models={k:ContinuedVoice(getattr(a,k)) for k in ("shared","detail","candidate")}
    if any(v.m["tokens"]!=c.tokens or v.m["phraseSha256"]!=c.new.sha for v in models.values()):raise ValueError("Changed voice lineage")
    a.out.mkdir(parents=True,exist_ok=False);rows=[]
    for lang in ("en","es"):
        for part in ("dev_phrase","dev_source"):
            locs=c.qdev[(lang,part)];locs=sorted(locs,key=lambda x:hashlib.sha256(("voice-new-sentence-v1:"+c.qrecord(x)["nativeSha256"]).encode()).hexdigest())[:12]
            for i,loc in enumerate(locs):
                r,tgt,tlin=c.qexample(loc);_,native=c.qnative(loc)
                n=f"{lang}-sentence-{part}-{i}";write_wave(a.out/(n+"-native.wav"),native)
                for version,v in models.items():
                    t=time.perf_counter();m,l=v.predict(r["phones"],lang);x=reconstruct(l);ms=(time.perf_counter()-t)*1000
                    file=n+"-"+version+".wav";write_wave(a.out/file,x)
                    rows.append({"lang":lang,"group":"sentence_"+part,"version":version,"text":r["phrase"],"nativeWav":n+"-native.wav","nativeSha256":sha(a.out/(n+"-native.wav")),"wav":file,"sha256":sha(a.out/file),"synthesisMs":ms,**measure(x,m,tgt,l,tlin)})
            pool=c.dev[(lang,part)]
            for i,j in enumerate(np.linspace(0,len(pool)-1,min(6,len(pool)),dtype=int)):
                r,tgt,tlin=c.new.rexample(pool[int(j)])
                for version,v in models.items():
                    t=time.perf_counter();m,l=v.predict(r["phones"],lang);x=reconstruct(l);ms=(time.perf_counter()-t)*1000
                    file=f"{lang}-response-{part}-{i}-{version}.wav";write_wave(a.out/file,x)
                    rows.append({"lang":lang,"group":"response_"+part,"version":version,"text":r["phrase"],"wav":file,"sha256":sha(a.out/file),"synthesisMs":ms,**measure(x,m,tgt,l,tlin)})
    groups={}
    for r in rows:groups.setdefault(":".join(r[k] for k in ("lang","group","version")),[]).append(r)
    metrics=("melMAE","durationAbsErrorSec","phaseMelMAE","phaseLinearMAE","clippingFraction","synthesisMs")
    stats={k:{"rows":len(v),"silent":sum(r["waveRms"]<.001 for r in v),**{m:float(np.mean([r[m] for r in v])) for m in metrics}} for k,v in groups.items()}
    full=[]
    for lang in ("en","es"):
        approved=[r for r in c.new.front.m["responses"] if r["lang"]==lang]
        for i,r in enumerate(approved):
            seqs=c.new.front.response(lang,r["text"],True);parts=[]
            for phones in seqs:
                m,l=models["candidate"].predict(list(phones),lang);parts.append(reconstruct(l))
            x=np.concatenate([np.concatenate((p,np.zeros(960,dtype=np.float32))) for p in parts])
            file=f"{lang}-approved-full-{i}.wav";write_wave(a.out/file,x)
            full.append({"lang":lang,"text":r["text"],"chunks":len(seqs),"wav":file,"sha256":sha(a.out/file),"seconds":len(x)/RATE,"rms":float(np.sqrt(np.mean(x*x)))})
    result={"synthetic":True,"groups":stats,"rows":rows,"fullApprovedResponses":full,"limitation":"Previously held native sentence phrases and earlier approved response regression; numerical diagnostic, no independent human intelligibility claim or promotion."}
    (a.out/"results.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_SENTENCE_VOICE_EVAL "+json.dumps({"groups":stats,"comparative":len(rows),"fullApproved":len(full),"silentFull":sum(r["rms"]<.001 for r in full)}),flush=True)
if __name__=="__main__":main()
