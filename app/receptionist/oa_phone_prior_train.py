"""Learn a separate phone prior and compare identical acoustic weights with
and without it, using only authorized train phone sequences. v4 ingestion also
produces an immutable train/held inventory for later acoustic optimization."""
import argparse,json,time
from pathlib import Path
from collections import defaultdict,Counter
from oa_sequence import np,digest,canonical_hash,LANGS,UNKNOWN
from oa_complete_corpus import CompleteCorpus
from oa_expanded_learning_data import ExpandedCorpus
from oa_full_hybrid_data import append_v2
from oa_v3_corpus_ingest import append_v3,challenge_keys
from oa_v4_corpus_ingest import append_v4
from oa_full_hybrid_model import full_logp,prefix_decode,torch
from oa_context_listener_eval import load
from oa_phone_prior_model import PhonePrior,fused_decode,ALPHA,WIDTH,TOP
from oa_phone_metrics import edit_distance,normalized
from oa_segment_model import pack
from oa_full_question_train import qid,write
from oa_question_expansion_v4 import CHALLENGE_PIN
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("phrase","plan","en_expansion","es_expansion","en_v2","es_v2","en_v3","es_v3","en_v4","es_v4","challenge_en","challenge_es","prior","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1)
    full=ExpandedCorpus(CompleteCorpus(a.phrase,a.plan),a.en_expansion,a.es_expansion)
    for lang in LANGS:append_v2(full,lang,getattr(a,lang+"_v2"))
    for lang in LANGS:
        if digest(getattr(a,"challenge_"+lang)/"plan.json")!=CHALLENGE_PIN[lang]:raise ValueError("Changed frozen challenge")
    blocked=challenge_keys(a.challenge_en,a.challenge_es)
    for lang in LANGS:append_v3(full,lang,getattr(a,lang+"_v3"),blocked)
    for lang in LANGS:append_v4(full,lang,getattr(a,lang+"_v4"),blocked)
    def identity(r):return (r["lang"],tuple(r["phones"])),(r["lang"],normalized(r["text"]))
    train={};held={};pool={l:set() for l in LANGS};trainkeys=set();traintext=set();heldkeys=set(blocked[0]);heldtext=set(blocked[1]);heldvoices=set(blocked[2])
    for (lang,gen,part),locs in full.question.items():
        group=":".join((lang,gen,part))
        rows=[qid(full.qexample(x)[1]) for x in locs]
        (train if part=="train" else held)[group]=rows
        for r in rows:
            k,t=identity(r)
            if part=="train":trainkeys.add(k);traintext.add(t);pool[lang].add(k[1])
            else:
                heldkeys.add(k);heldtext.add(t)
                if part=="dev_source":heldvoices.add(r["voice"])
    if trainkeys&heldkeys or traintext&heldtext or any(r["voice"] in heldvoices for rows in train.values() for r in rows):raise ValueError("Held phrase/text/source leaked")
    a.out.mkdir(parents=True,exist_ok=False)
    plan={"synthetic":True,"trainingOnly":True,"corpusSha256":full.sha,"expansionManifestSha256":full.expansionSha,"train":train,"held":held,"reservedChallengePlans":CHALLENGE_PIN}
    write(a.out/"partition-plan.json",plan)
    priors={l:PhonePrior(len(full.tokens),pool[l]) for l in LANGS}
    write(a.out/"phone-prior.json",{"synthetic":True,"diagnosticOnly":True,"alpha":ALPHA,"beam":WIDTH,"top":TOP,"tokens":full.tokens,"trainSequences":{l:len(v) for l,v in pool.items()},"models":{l:p.export() for l,p in priors.items()}})
    print("OA_V4_PARTITIONS "+json.dumps({"train":{k:len(v) for k,v in train.items()},"held":{k:len(v) for k,v in held.items()},"uniqueTrainSequences":{l:len(v) for l,v in pool.items()},"expansionManifestSha256":full.expansionSha,"partitionSha256":digest(a.out/"partition-plan.json"),"priorSha256":digest(a.out/"phone-prior.json")}),flush=True)
    net,m=load(a.prior)
    if m["weightsSha256"]!="e2ff61a9fe34d863882a1c574614c7a4bfa4f7512bb5f02cb6475d04611a6066" or m["tokens"]!=full.tokens:raise ValueError("Changed exact path baseline")
    stats={};results=[]
    def compare(group,lang,examples):
        for start in range(0,len(examples),8):
            ex=examples[start:start+8];b=pack(ex,full.tokens)
            with torch.no_grad():x,_,n,*_=net.encode(*b[:3]);lp=full_logp(net,x)
            for i,(_,r) in enumerate(ex):
                ref=r["phones"];z=lp[i,:int(n[i])];baseline=prefix_decode(z);candidate=fused_decode(z,priors[lang])
                for version,h in (("ctc",baseline),("fused",candidate)):
                    g=stats.setdefault(group+":"+version,{"rows":0,"symbols":0,"edits":0,"exact":0,"blank":0})
                    ed=edit_distance(ref,h);g["rows"]+=1;g["symbols"]+=len(ref);g["edits"]+=ed;g["exact"]+=int(ref==h);g["blank"]+=int(not h)
                    results.append({"group":group,"version":version,"lang":lang,"text":r["text"],"condition":r["condition"],"voice":r["voice"],"reference":ref,"hypothesis":h,"edits":ed})
    for (lang,gen,part),locs in full.question.items():
        if gen=="v4" and part!="train":
            groups=defaultdict(list)
            for loc in locs:
                ex=full.qexample(loc);r=ex[1]
                kind="authored" if r.get("origin")=="independently-authored-held-v4" else "sampled"
                groups[lang+":"+gen+":"+part+":"+kind].append(ex)
            for group,ex in groups.items():compare(group,lang,ex)
    from oa_sequence import features
    for lang,root in (("en",a.challenge_en),("es",a.challenge_es)):
        plan=json.loads((root/"plan.json").read_text(encoding="utf8"));report=json.loads((root/"results.json").read_text(encoding="utf8"))
        frozen={(r["text"],r["condition"]):r for r in report["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
        if len(frozen)!=66 or report["failures"]:raise ValueError("Missing frozen audio")
        for cond in ("clean","phone12db"):
            ex=[]
            for i,r in enumerate(plan):
                fp=root/f"{i}-{cond}.pcm";old=frozen[(r["text"],cond)]
                if digest(fp)!=old["pcmSha256"] or old["phones"]!=r["phones"]:raise ValueError("Changed held PCM")
                f=features(fp.read_bytes());stored=np.load(root/f"{i}-{cond}.npy",allow_pickle=False)
                if f is None or f.shape!=stored.shape or not np.allclose(f,stored,atol=1e-6):raise ValueError("Changed frozen features")
                ex.append((f,{**r,"label":UNKNOWN,"condition":cond,"voice":"frozen-challenge-"+lang}))
            compare(lang+":frozen:"+cond,lang,ex)
    for g in stats.values():g["PER"]=g["edits"]/g["symbols"]
    write(a.out/"comparison.json",{"synthetic":True,"diagnosticOnly":True,"acousticWeightsSha256":m["weightsSha256"],"groups":stats,"rows":results,"alpha":ALPHA,"heldTraining":False,"limitations":"No acoustic weights changed; train-only phone ngram statistics, no lexicon or reference in decode. Held synthetic, not human/V9."})
    print("OA_PHONE_PRIOR_COMPARE "+json.dumps(stats),flush=True)
if __name__=="__main__":main()
