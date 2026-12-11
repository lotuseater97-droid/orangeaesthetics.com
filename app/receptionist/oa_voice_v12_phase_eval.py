"""Compare new held native utterances without choosing by model performance."""
import argparse,json,time,hashlib
from pathlib import Path
from oa_voice_v8_data import V5VoiceData
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_v12_phase_runtime import SpanishPhaseVoice
from oa_voice_quality_eval import measure
from oa_voice_math import np,sha,write_wave,reconstruct
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","en_v2","es_v2","listener","challenge_en","challenge_es","en_v5","es_v5","prior","candidate","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();c=V5VoiceData(Corpus(a.old),CompleteCorpus(a.phrase,a.plan),a.en_v2,a.es_v2,a.listener,a.challenge_en,a.challenge_es,a.en_v5,a.es_v5)
    models={"prior":ContinuedVoice(a.prior),"candidate":SpanishPhaseVoice(a.prior,a.candidate)}
    if any(v.m["tokens"]!=c.tokens or v.m["phraseSha256"]!=c.new.sha for v in models.values()):raise ValueError("Changed voice lineage")
    a.out.mkdir(parents=True,exist_ok=False);rows=[]
    for (lang,part),pool in sorted(c.nativeHeld.items()):
        selected=sorted(pool,key=lambda k:hashlib.sha256(("v5-voice-hold:"+c.native[k][1]["nativeSha256"]).encode()).hexdigest())[:12]
        for j,k in enumerate(selected):
            r,tgt,tlin=c.example(k);_,native=c.native_audio(k);prefix=f"{lang}-{part}-{j}"
            write_wave(a.out/(prefix+"-native.wav"),native)
            for version,v in models.items():
                t=time.perf_counter();x,m,l=v.speak(r["phones"],lang);ms=(time.perf_counter()-t)*1000
                file=prefix+"-"+version+".wav";write_wave(a.out/file,x)
                rows.append({"lang":lang,"part":part,"version":version,"text":r["phrase"],"voice":r["voice"],"nativeSha256":r["nativeSha256"],"wav":file,"sha256":sha(a.out/file),"synthesisMs":ms,**measure(x,m,tgt,l,tlin)})
    groups={}
    for r in rows:groups.setdefault(":".join(r[k] for k in ("lang","part","version")),[]).append(r)
    keys=("melMAE","durationAbsErrorSec","phaseMelMAE","phaseLinearMAE","waveRms","clippingFraction","synthesisMs")
    stats={k:{"rows":len(v),"silent":sum(r["waveRms"]<.001 for r in v),**{m:float(np.mean([r[m] for r in v])) for m in keys}} for k,v in groups.items()}
    (a.out/"comparison.json").write_text(json.dumps({"synthetic":True,"groups":stats,"rows":rows,"limitation":"Native synthetic held phrases and task-held sources; not human intelligibility."},ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_V12_NATIVE_PHASE_EVAL "+json.dumps(stats),flush=True)
if __name__=="__main__":main()
