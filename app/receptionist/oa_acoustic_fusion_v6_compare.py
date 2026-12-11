"""Compare exact completed listeners with a frozen learned phone prior.
No parameter tuning, reference-assisted decoding, or operational authority."""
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
    p.add_argument("--phone_prior",type=Path,required=True)
    p.add_argument("--candidate_name",choices=("hierarchical-v6",),required=True)
    p.add_argument("--v5_comparison",type=Path,required=True)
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
    for name,pin in (("partition-plan.json","44c1ef27e83f1c56649c045fb77241927a9628ad6a048a954025e925357d458f"),("phone-prior.json","be8a6a1da067186262d8ef0298b804582e3b47aaa81cf7b41c8571f6ecfb24fc")):
        if digest(a.phone_prior/name)!=pin or digest(a.out/name)!=pin:raise ValueError("Changed frozen phone prior or train/held partition "+name)
    print("OA_COMPARISON_PARTITIONS "+json.dumps({"train":{k:len(v) for k,v in train.items()},"held":{k:len(v) for k,v in held.items()},"uniqueTrainSequences":{l:len(v) for l,v in pool.items()},"expansionManifestSha256":full.expansionSha,"partitionSha256":digest(a.out/"partition-plan.json"),"priorSha256":digest(a.out/"phone-prior.json")}),flush=True)
    net,m=load(a.prior)
    phases={"v3":("v3-channel-invariance-v7",3200),"hierarchical":("hierarchical-temporal-context-v8",3200),"compact":("v4-native-channel-paired-compact-v9",1280),"hierarchical-v6":("hierarchical-v6-protected-replay-v11",1536)}
    phase,steps=phases[a.candidate_name]
    initial={"v3":"e2ff61a9fe34d863882a1c574614c7a4bfa4f7512bb5f02cb6475d04611a6066","hierarchical":"a316a870375fb92f8f969d58ae4988fd99e4d7237ee72ab4d6f80cc249f02043","compact":"e2ff61a9fe34d863882a1c574614c7a4bfa4f7512bb5f02cb6475d04611a6066","hierarchical-v6":"a6fc093147086154b7193f02a27f2b0a34fbdea599d4d354c947c2c5455d64dd"}
    if m["tokens"]!=full.tokens or m.get("trainingPhase")!=phase or m.get("scaleSteps")!=steps or m.get("initialWeightsSha256")!=initial[a.candidate_name] or digest(a.prior/"checkpoint.pt")!=m["checkpointSha256"] or digest(a.prior/"split.json")!=m["splitSha256"]:raise ValueError("Changed completed acoustic candidate")
    if a.candidate_name=="v3" and (m["weightsSha256"]!="a316a870375fb92f8f969d58ae4988fd99e4d7237ee72ab4d6f80cc249f02043" or m["checkpointSha256"]!="3ca032c5d0656c1b4386274fc2ece5d95cce4086f82f1e7523822b47923be1f6"):raise ValueError("Changed exact v3 artifact")
    if a.candidate_name=="compact" and (m["weightsSha256"]!="1faed28198cd55f1aaf76e65527e3eac03ab5a8958e591f242481079774a18e4" or m["checkpointSha256"]!="ce780dbde758cee7867c4574f1ae406816742c4f118cba8a8725632dc323947a"):raise ValueError("Changed exact compact artifact")
    if a.candidate_name=="hierarchical" and (m["weightsSha256"]!="e855d0f1f90b5459767203cedefaf9f26b2b35c1346cd4afdb5b7bd59687aaee" or m["checkpointSha256"]!="8056e78bf414c9707569298bc440585cfbe2f22dcf7aab181a6824b3b267b0b3" or m["splitSha256"]!="4eb4a3f1f1835ce9c64ee91b7935e2d32e6b7334a45c0a18bb59c4e5c46093d8"):raise ValueError("Changed exact hierarchical artifact")
    if a.candidate_name!="hierarchical-v6" or m["weightsSha256"]!="7f9eebfc05a4cc34a182363dd10e9c3a3bdf1e432d27495d71e0324d1b5d65ba" or m["checkpointSha256"]!="43a13c3d2e5ca53331f4e9e1acdf1c034bc11b819f7834e17007a25644b48038" or m["splitSha256"]!="95cd31ba7430b43ebf08fb21ec4f6b23701cc37e907333d34dbd0d3fa14bb2d1":raise ValueError("Changed exact V6 artifact")
    # V5 was trained with additional approved V5 rows. Evaluate only the
    # original frozen common cohort, not an altered prior or new held set.
    from oa_v5_corpus_ingest import PIN
    expected={**full.expansionSha,**{"v5-"+l:PIN[l] for l in LANGS}}
    if m["expansionManifestSha256"]!=expected or m["freshChallengePlanSha256"]!=CHALLENGE_PIN:raise ValueError("Changed acoustic split lineage")
    baseline=json.loads((a.phone_prior/"comparison.json").read_text(encoding="utf8"))
    if baseline["acousticWeightsSha256"]!=initial["v3"] or baseline["alpha"]!=ALPHA or baseline["heldTraining"] is not False:raise ValueError("Changed baseline comparison")
    fixed={(r["group"],r["lang"],r["text"],r["condition"],r["voice"],r["version"]):r for r in baseline["rows"]}
    if len(fixed)!=len(baseline["rows"]):raise ValueError("Duplicate baseline identity")
    stats={};results=[]
    def compare(group,lang,examples):
        for start in range(0,len(examples),8):
            ex=examples[start:start+8];b=pack(ex,full.tokens)
            with torch.no_grad():
                x,_,n,*_=net.encode(*b[:3]);lp=full_logp(net,x)
                ar,_,done=net.decode(*b[:3])
            for i,(_,r) in enumerate(ex):
                ref=r["phones"];z=lp[i,:int(n[i])];baseline=prefix_decode(z);candidate=fused_decode(z,priors[lang])
                for version,h,end in (("ctc",baseline,None),("fused",candidate,None),("ar",ar[i],done[i])):
                    g=stats.setdefault(group+":"+version,{"rows":0,"symbols":0,"edits":0,"exact":0,"blank":0,"unfinished":0,"pathBaselineEdits":0,"pathBaselineExact":0,"pathBaselineRows":0})
                    ed=edit_distance(ref,h);g["rows"]+=1;g["symbols"]+=len(ref);g["edits"]+=ed;g["exact"]+=int(ref==h and end is not False);g["blank"]+=int(not h);g["unfinished"]+=int(end is False)
                    if version!="ar" and (":v4:" in group or ":frozen:" in group):
                        old=fixed[(group,lang,r["text"],r["condition"],r["voice"],version)]
                        if old["reference"]!=ref:raise ValueError("Changed fixed evaluation identity")
                        g["pathBaselineEdits"]+=old["edits"];g["pathBaselineExact"]+=int(old["reference"]==old["hypothesis"]);g["pathBaselineRows"]+=1
                    results.append({"group":group,"version":version,"lang":lang,"text":r["text"],"condition":r["condition"],"voice":r["voice"],"reference":ref,"hypothesis":h,"edits":ed,"terminated":end})
    for (lang,gen,part),locs in full.question.items():
        if part!="train":
            groups=defaultdict(list)
            for loc in locs:
                ex=full.qexample(loc);r=ex[1]
                kind="authored" if r.get("origin")=="independently-authored-held-v4" else "sampled"
                group=lang+":"+gen+":"+part+(":"+kind if gen=="v4" else "")
                groups[group].append(ex)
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
    for g in stats.values():
        g["PER"]=g["edits"]/g["symbols"]
        if g["pathBaselineRows"]:
            if g["pathBaselineRows"]!=g["rows"]:raise ValueError("Incomplete fixed path comparison")
            g["pathBaselinePER"]=g["pathBaselineEdits"]/g["symbols"]
    # Verify *every* decoder row against the archived V5 comparison,
    # including AR and all earlier cohorts, not just v4 and frozen CTC.
    v5=json.loads((a.v5_comparison/"comparison.json").read_text(encoding="utf8"))
    if v5.get("acousticWeightsSha256")!="a6fc093147086154b7193f02a27f2b0a34fbdea599d4d354c947c2c5455d64dd" or v5.get("candidate")!="hierarchical-v5" or v5.get("heldTraining") is not False or v5.get("alpha")!=ALPHA or v5.get("frozenPriorSha256")!=digest(a.phone_prior/"phone-prior.json"):
        raise ValueError("Changed retained V5 comparison")
    def key(r):return (r["group"],r["lang"],r["text"],r["condition"],r["voice"],r["version"])
    old={key(r):r for r in v5["rows"]};new={key(r):r for r in results}
    if len(old)!=16410 or len(new)!=16410 or len(results)!=16410 or len(v5["rows"])!=16410 or set(old)!=set(new):raise ValueError("Changed identical common cohort")
    if any(old[k]["reference"]!=new[k]["reference"] for k in old):raise ValueError("Changed reference identity")
    paired={}
    for k,r in new.items():
        p=old[k];g=paired.setdefault(r["group"]+":"+r["version"],{"rows":0,"symbols":0,"v5Edits":0,"v6Edits":0,"v5Exact":0,"v6Exact":0,"v5Unfinished":0,"v6Unfinished":0})
        g["rows"]+=1;g["symbols"]+=len(r["reference"])
        for name,z in (("v5",p),("v6",r)):
            if z["edits"]!=edit_distance(z["reference"],z["hypothesis"]):raise ValueError("Invalid stored edit count")
            g[name+"Edits"]+=z["edits"];g[name+"Exact"]+=int(z["reference"]==z["hypothesis"] and z["terminated"] is not False);g[name+"Unfinished"]+=int(z["terminated"] is False)
    overall={}
    for mode in ("ctc","fused","ar"):
        q=[v for k,v in paired.items() if k.endswith(":"+mode)]
        g={k:sum(v[k] for v in q) for k in q[0]}
        if g["rows"]!=5470 or g["symbols"]!=323312:raise ValueError("Changed common denominators")
        for name in ("v5","v6"):g[name+"PER"]=g[name+"Edits"]/g["symbols"]
        overall[mode]=g
    if overall["fused"]["v5Edits"]!=55516 or overall["fused"]["v5Exact"]!=380 or overall["ctc"]["v5Edits"]!=78496 or overall["ar"]["v5Edits"]!=117656:raise ValueError("Changed V5 baseline measurements")
    write(a.out/"paired-v5-v6.json",{"synthetic":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"heldTraining":False,"v5ComparisonSha256":digest(a.v5_comparison/"comparison.json"),"overall":overall,"groups":paired})
    print("OA_V6_FROZEN_PAIRED "+json.dumps({"overall":overall,"groups":paired}),flush=True)
    write(a.out/"comparison.json",{"synthetic":True,"diagnosticOnly":True,"acousticWeightsSha256":m["weightsSha256"],"candidate":a.candidate_name,"frozenPriorSha256":digest(a.phone_prior/"phone-prior.json"),"groups":stats,"rows":results,"alpha":ALPHA,"heldTraining":False,"limitations":"Exact completed acoustic weights; same frozen train-only phonetic prior; no lexicon, reference length, held tuning or human/V9 acceptance."})
    print("OA_ACOUSTIC_FUSION_COMPARE "+json.dumps(stats),flush=True)
if __name__=="__main__":main()
