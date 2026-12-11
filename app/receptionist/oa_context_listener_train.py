"""Train expanded hierarchical context from exact completed v3 checkpoint."""
import argparse,json,time
from pathlib import Path
from oa_sequence import np,LANGS,digest,canonical_hash
from oa_segment_train import split,identity,CORPUS_SHA,measure as short_measure
from oa_complete_corpus import CompleteCorpus
from oa_more_train import Combined
from oa_full_question_train import qid,qkey,category,measure,write
from oa_expanded_learning_data import ExpandedCorpus
from oa_full_hybrid_model import FullListener,SEM,attach_full_ctc,hybrid_objective,full_ctc_measure,alignment_measure,ARCH,torch,nn
from oa_context_listener_model import ContextListener,objective,ARCH as NEW_ARCH
from oa_v3_corpus_ingest import append_v3,challenge_keys
from oa_full_hybrid_data import append_v2
from oa_segment_model import pack
from oa_margin_diversity_model import augment
ES_MANIFEST="c34b282137f664c1dd74b74fcb5d9e249562f0976d648857adb6bc86dacf70d7"
HYBRID_INITIAL="d3c1d1bcac6f8bbd9f305bc0c18f23d10285f96c1ea2e8a06d146af61643cc22"
GUIDED_SPLIT="7cde7e3cf8f1c9e7429d4ee9d26eb9b6528a4e635d67a9cfd776858c56b89495"
SEED=20261267
STEPS=3200
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("base","extension","phrase","plan","en_expansion","es_expansion","prior","guided","out"):p.add_argument("--"+n,type=Path,required=True)
    p.add_argument("--en_v2",type=Path,required=True);p.add_argument("--es_v2",type=Path,required=True)
    for n in ("en_v3","es_v3","challenge_en","challenge_es"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    short=Combined(a.base,a.extension);full=ExpandedCorpus(CompleteCorpus(a.phrase,a.plan),a.en_expansion,a.es_expansion)
    pm=json.loads((a.prior/"manifest.json").read_text(encoding="utf8"))
    if full.sha!="3a30212c1a65e204209fa7c677f16776c300b57718ea3947e4004af5bfa04c1d" or short.sha!=CORPUS_SHA or short.tokens!=full.tokens or digest(a.guided/"split.json")!=GUIDED_SPLIT:raise ValueError("Changed original listener corpus")
    append_v2(full,"en",a.en_v2)
    if digest(a.es_v2/"manifest.json")!=ES_MANIFEST:raise ValueError("Changed recovered ES manifest")
    append_v2(full,"es",a.es_v2)
    blocked=challenge_keys(a.challenge_en,a.challenge_es)
    append_v3(full,"en",a.en_v3,blocked);append_v3(full,"es",a.es_v3,blocked)
    PRIOR=pm["weightsSha256"];CHECKPOINT=pm["checkpointSha256"];OLD_SPLIT=pm["splitSha256"]
    if pm.get("synthetic") is not True or pm.get("diagnosticOnly") is not True or pm.get("architecture")!=ARCH or pm.get("scaleSteps")!=3200 or pm.get("trainingPhase")!="v3-channel-invariance-v7" or pm.get("initialWeightsSha256")!="e2ff61a9fe34d863882a1c574614c7a4bfa4f7512bb5f02cb6475d04611a6066" or pm.get("initialCheckpointSha256")!="05be500bf4a400dbad7055e38f67c71fe98b2d31880ff1efac4049c9207a839c" or pm["tokens"]!=full.tokens or pm["fullCorpusSha256"]!=full.sha or pm["expansionManifestSha256"]!=full.expansionSha or digest(a.prior/"weights.pt")!=PRIOR or digest(a.prior/"checkpoint.pt")!=CHECKPOINT or digest(a.prior/"split.json")!=OLD_SPLIT:raise ValueError("Changed exact bilingual checkpoint")
    prior_plan=json.loads((a.prior/"split.json").read_text(encoding="utf8"))
    for lang in LANGS:
        if prior_plan["originalReplay"][lang]!=[qid(full.qexample(x)[1]) for x in full.question[(lang,"original","train")]] or prior_plan["fullTrain"][lang]!=[qid(full.qexample(x)[1]) for x in full.question[(lang,"expanded","train")]+full.question[(lang,"v2","train")]+full.question[(lang,"v3","train")]]:raise ValueError("Prior full train changed")
    if prior_plan["fullDev"]!={":".join(k):[qid(full.qexample(x)[1]) for x in v] for k,v in full.question.items() if k[2]!="train"}:raise ValueError("Prior held split changed")
    qdev={":".join(k):v for k,v in full.question.items() if k[2]!="train"}
    heldq={qkey(full.qexample(x)[1]) for v in qdev.values() for x in v}
    sourcehold={full.qexample(x)[1]["voice"] for k,v in full.question.items() if k[2]=="dev_source" for x in v}
    train={l:full.question[(l,"expanded","train")]+full.question[(l,"v2","train")]+full.question[(l,"v3","train")] for l in LANGS}
    old={l:full.question[(l,"original","train")] for l in LANGS}
    for pool in [*train.values(),*old.values()]:
        if any(qkey(full.qexample(x)[1]) in heldq or full.qexample(x)[1]["voice"] in sourcehold for x in pool):raise ValueError("Leaked held-out phrase/source")
    for pool in [*train.values(),*old.values()]:
        for loc in pool:
            r=full.qexample(loc)[1]
            if qkey(r) in blocked[0] or r["voice"] in blocked[2]:raise ValueError("Fresh challenge leaked into training")
    heldq.update(blocked[0]);sourcehold.update(blocked[2])
    if any(len(v)>STEPS*4 for v in train.values()):raise ValueError("Training coverage budget too small")
    groups,_,_=split(short)
    replay={l:[x for x in groups[(l,"train")] if qkey(short.example(x)[1]) not in heldq and short.example(x)[1]["voice"] not in sourcehold] for l in LANGS}
    if any(not v for v in [*train.values(),*old.values(),*replay.values()]):raise ValueError("Missing training pool")
    a.out.mkdir(parents=True,exist_ok=False)
    plan={"synthetic":True,"freshChallengePlanSha256":{"en":digest(a.challenge_en/"plan.json"),"es":digest(a.challenge_es/"plan.json")},"originalSplitSha256":OLD_SPLIT,"guidedSplitSha256":GUIDED_SPLIT,"fullCorpusSha256":full.sha,"expansionManifestSha256":full.expansionSha,"fullTrain":{l:[qid(full.qexample(x)[1]) for x in train[l]] for l in LANGS},"originalReplay":{l:[qid(full.qexample(x)[1]) for x in old[l]] for l in LANGS},"fullDev":{g:[qid(full.qexample(x)[1]) for x in v] for g,v in qdev.items()},"shortReplay":{l:[identity(short.example(x)[1]) for x in replay[l]] for l in LANGS}}
    write(a.out/"split.json",plan);splitsha=digest(a.out/"split.json")
    saved=torch.load(a.prior/"checkpoint.pt",map_location="cpu",weights_only=True)
    weights=torch.load(a.prior/"weights.pt",map_location="cpu",weights_only=True)
    if saved["step"]!=3200 or saved["architecture"]!=ARCH or saved["fullCorpusSha256"]!=pm["fullCorpusSha256"] or saved["splitSha256"]!=OLD_SPLIT or set(saved["model"])!=set(weights) or any(not torch.equal(v,saved["model"][k]) for k,v in weights.items()):raise ValueError("Changed previous full model/optimizer")
    model=ContextListener(full.tokens)
    opt=torch.optim.AdamW([v for n,v in model.named_parameters() if not n.startswith(("semantic.","context."))],lr=.00025,weight_decay=.001)
    opt.add_param_group({"params":model.semantic.parameters(),"lr":.001});attach_full_ctc(model,opt)
    missing,unexpected=model.load_state_dict(weights,strict=False)
    if unexpected or set(missing)!={k for k in model.state_dict() if k.startswith("context.")}:raise ValueError("Changed warm-start architecture")
    opt.load_state_dict(saved["optimizer"])
    opt.add_param_group({"params":model.context.parameters(),"lr":.00025})
    print("OA_CONTEXT_LISTENER_START "+json.dumps({"steps":STEPS,"parameters":sum(v.numel() for v in model.parameters()),"expandedRows":{l:len(v) for l,v in train.items()},"originalRows":{l:len(v) for l,v in old.items()},"heldRows":{g:len(v) for g,v in qdev.items()},"expansionManifestSha256":full.expansionSha,"splitSha256":splitsha}),flush=True)
    before=measure(model,full,qdev);write(a.out/"before.json",{"synthetic":True,"questionDev":before})
    align_before=alignment_measure(model,full,qdev,pack);write(a.out/"alignment-before.json",align_before)
    ctc_before=full_ctc_measure(model,full,qdev);write(a.out/"full-ctc-before.json",ctc_before)
    print("OA_FULL_CTC_BEFORE "+json.dumps(ctc_before),flush=True)
    print("OA_CONTEXT_LISTENER_BEFORE "+json.dumps(align_before),flush=True)
    print("OA_CONTEXT_LISTENER_BEFORE "+json.dumps(before["groups"]),flush=True)
    # Shuffled coverage decks ensure the entire new train corpus is actually
    # used. No model-based filtering; all voices/conditions retained.
    decks={l:[] for l in LANGS};epochs={l:0 for l in LANGS}
    def take(lang,rng):
        if not decks[lang]:
            decks[lang]=[train[lang][int(i)] for i in rng.permutation(len(train[lang]))];epochs[lang]+=1
        return decks[lang].pop()
    seen={l:set() for l in LANGS};old_seen=set();short_seen=set();aug=0;start=time.perf_counter();last=[]
    def save(step):
        path=a.out/"checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"architecture":NEW_ARCH,"step":step,"model":model.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"splitSha256":splitsha,"initialWeightsSha256":PRIOR,"fullCorpusSha256":full.sha,"decks":decks,"epochs":epochs},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path),"splitSha256":splitsha})
    for step in range(STEPS):
        rng=np.random.default_rng(SEED+step);torch.manual_seed(SEED+step);examples=[];flags=[];semantic=[]
        for lang in LANGS:
            locs=[take(lang,rng) for _ in range(4)]
            for x in locs:seen[lang].add(x)
            orig=old[lang][int(rng.integers(len(old[lang])))];old_seen.add(orig)
            for loc in [*locs,orig]:
                ex=full.qexample(loc)
                if rng.random()<.15:ex=augment(ex,rng);aug+=1
                examples.append(ex);flags.append(True);semantic.append([float(x in ex[1]["labels"]) for x in SEM])
            loc=replay[lang][int(rng.integers(len(replay[lang])))];short_seen.add(loc)
            examples.append(short.example(loc));flags.append(False);semantic.append([0.]*len(SEM))
        loss,parts=objective(model,pack(examples,full.tokens),torch.tensor(semantic),torch.tensor(flags),step)
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite expanded utterance objective")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True)
        opt.param_groups[0]["lr"]=.00016*(1-.65*step/STEPS);opt.param_groups[1]["lr"]=.00055*(1-.65*step/STEPS);opt.param_groups[2]["lr"]=.00018*(1-.65*step/STEPS);opt.param_groups[3]["lr"]=.00035*(1-.65*step/STEPS);opt.step()
        last.append([float(x.detach()) for x in (loss,*parts)])
        if (step+1)%200==0:
            print("OA_CONTEXT_LISTENER_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist(),"unique":{l:len(v) for l,v in seen.items()},"epochs":epochs}),flush=True);last=[]
        if (step+1)%400==0:save(step+1)
    if any(len(seen[l])!=len(train[l]) for l in LANGS):raise ValueError("Not all expanded training rows covered")
    after=measure(model,full,qdev);write(a.out/"after.json",{"synthetic":True,"questionDev":after})
    align_after=alignment_measure(model,full,qdev,pack);write(a.out/"alignment-after.json",align_after)
    print("OA_CONTEXT_LISTENER_AFTER "+json.dumps(align_after),flush=True)
    ctc_after=full_ctc_measure(model,full,qdev);write(a.out/"full-ctc-after.json",ctc_after)
    print("OA_FULL_CTC_AFTER "+json.dumps(ctc_after),flush=True)
    torch.save(model.state_dict(),a.out/"weights.pt")
    guided=json.loads((a.guided/"split.json").read_text(encoding="utf8"))
    locations={(r["lang"],r["voice"],r["phrase"],r["condition"]):(k,i) for k,(_,rs) in enumerate(short.shards) for i,r in enumerate(rs)}
    def locate(r):
        x=locations[(r["lang"],r["voice"],r["phrase"],r["condition"])]
        if identity(short.example(x)[1])!=r:raise ValueError("Changed short dev identity")
        return x
    dev=short_measure(model,short,{g:[locate(r) for r in rs] for g,rs in guided["dev"].items()});write(a.out/"internal-dev.json",dev)
    sentinel=short_measure(model,short,{l:[locate(r) for r in guided["sentinel"] if r["lang"]==l] for l in LANGS});write(a.out/"sentinel-replay.json",sentinel)
    m={"synthetic":True,"architecture":NEW_ARCH,"trainingPhase":"hierarchical-temporal-context-v8","diagnosticOnly":True,"tokens":full.tokens,"semanticLabels":list(SEM),"parameters":sum(v.numel() for v in model.parameters()),"scaleSteps":STEPS,"priorFullSteps":18000,"initialWeightsSha256":PRIOR,"initialCheckpointSha256":CHECKPOINT,"weightsSha256":digest(a.out/"weights.pt"),"checkpointSha256":digest(a.out/"checkpoint.pt"),"splitSha256":splitsha,"fullCorpusSha256":full.sha,"expansionManifestSha256":full.expansionSha,"expandedRowsSeen":{l:len(v) for l,v in seen.items()},"originalRowsSeen":len(old_seen),"shortRowsSeen":len(short_seen),"augmentedPresentations":aug,"epochs":epochs,"limitations":"Exact completed v3 weights/optimizer plus zero-initialized hierarchical temporal context residual. Direct AR/CTC/count/EOS and corruption recovery objective; full prior and v3 train coverage, frozen challenge excluded. No oracle length or operational authority. All training rows covered; held groups separate, not globally independent speakers or operational authority."}
    m["freshChallengePlanSha256"]=plan["freshChallengePlanSha256"]
    m["contextParameters"]=sum(v.numel() for v in model.context.parameters())
    save(STEPS);m["checkpointSha256"]=digest(a.out/"checkpoint.pt")
    write(a.out/"manifest.json",m)
    print("OA_CONTEXT_LISTENER_RESULT "+json.dumps({"manifest":{k:v for k,v in m.items() if k!="tokens"},"before":before["groups"],"after":after["groups"],"shortDev":dev["groups"],"sentinel":sentinel["groups"],"elapsedSeconds":round(time.perf_counter()-start,2)}),flush=True)
if __name__=="__main__":main()
