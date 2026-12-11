"""Continue exact hierarchical listener with complete v4/v5 train, paired channel and termination learning."""
import argparse,json,time
from pathlib import Path
from oa_sequence import np,LANGS,digest,canonical_hash
from oa_segment_train import split,identity,CORPUS_SHA,measure as short_measure
from oa_complete_corpus import CompleteCorpus
from oa_more_train import Combined
from oa_full_question_train import qid,qkey,category,measure,write
from oa_expanded_learning_data import ExpandedCorpus
from oa_full_hybrid_model import FullListener,SEM,attach_full_ctc,hybrid_objective,full_ctc_measure,alignment_measure,ARCH,torch,nn
from oa_v6_retention_objective import objective,retention,exposure
import copy
from oa_context_listener_model import ContextListener,ARCH as CONTEXT_ARCH
from oa_v5_corpus_ingest import append_v5
from oa_v4_corpus_ingest import append_v4
from oa_phone_metrics import normalized
from oa_question_expansion_v4 import CHALLENGE_PIN
from oa_v3_corpus_ingest import append_v3,challenge_keys
from oa_full_hybrid_data import append_v2
from oa_segment_model import pack
from oa_margin_diversity_model import augment
ES_MANIFEST="c34b282137f664c1dd74b74fcb5d9e249562f0976d648857adb6bc86dacf70d7"
HYBRID_INITIAL="d3c1d1bcac6f8bbd9f305bc0c18f23d10285f96c1ea2e8a06d146af61643cc22"
GUIDED_SPLIT="7cde7e3cf8f1c9e7429d4ee9d26eb9b6528a4e635d67a9cfd776858c56b89495"
SEED=20261301
V5_WEIGHTS="a6fc093147086154b7193f02a27f2b0a34fbdea599d4d354c947c2c5455d64dd"
V5_CHECKPOINT="14c446d8300cf3066b3dc348ed2d5c5e9caff33ec3a738ab10d942b5ba2cbd9e"
V5_SPLIT="95cd31ba7430b43ebf08fb21ec4f6b23701cc37e907333d34dbd0d3fa14bb2d1"
STEPS=1536
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("base","extension","phrase","plan","en_expansion","es_expansion","prior","guided","out"):p.add_argument("--"+n,type=Path,required=True)
    p.add_argument("--en_v2",type=Path,required=True);p.add_argument("--es_v2",type=Path,required=True)
    for n in ("en_v3","es_v3","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+n,type=Path,required=True)
    p.add_argument("--resume_v5",type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    short=Combined(a.base,a.extension);full=ExpandedCorpus(CompleteCorpus(a.phrase,a.plan),a.en_expansion,a.es_expansion)
    pm=json.loads((a.prior/"manifest.json").read_text(encoding="utf8"))
    if full.sha!="3a30212c1a65e204209fa7c677f16776c300b57718ea3947e4004af5bfa04c1d" or short.sha!=CORPUS_SHA or short.tokens!=full.tokens or digest(a.guided/"split.json")!=GUIDED_SPLIT:raise ValueError("Changed original listener corpus")
    append_v2(full,"en",a.en_v2)
    if digest(a.es_v2/"manifest.json")!=ES_MANIFEST:raise ValueError("Changed recovered ES manifest")
    append_v2(full,"es",a.es_v2)
    for lang in LANGS:
        if digest(getattr(a,"challenge_"+lang)/"plan.json")!=CHALLENGE_PIN[lang]:raise ValueError("Changed frozen challenge")
    blocked=challenge_keys(a.challenge_en,a.challenge_es)
    append_v3(full,"en",a.en_v3,blocked);append_v3(full,"es",a.es_v3,blocked)
    PRIOR="e855d0f1f90b5459767203cedefaf9f26b2b35c1346cd4afdb5b7bd59687aaee";CHECKPOINT="8056e78bf414c9707569298bc440585cfbe2f22dcf7aab181a6824b3b267b0b3";OLD_SPLIT="4eb4a3f1f1835ce9c64ee91b7935e2d32e6b7334a45c0a18bb59c4e5c46093d8"
    if pm.get("synthetic") is not True or pm.get("diagnosticOnly") is not True or pm.get("architecture")!=CONTEXT_ARCH or pm.get("scaleSteps")!=3200 or pm.get("trainingPhase")!="hierarchical-temporal-context-v8" or pm["tokens"]!=full.tokens or pm["fullCorpusSha256"]!=full.sha or pm["expansionManifestSha256"]!=full.expansionSha or pm["weightsSha256"]!=PRIOR or pm["checkpointSha256"]!=CHECKPOINT or pm["splitSha256"]!=OLD_SPLIT or digest(a.prior/"weights.pt")!=PRIOR or digest(a.prior/"checkpoint.pt")!=CHECKPOINT or digest(a.prior/"split.json")!=OLD_SPLIT:raise ValueError("Changed exact hierarchical checkpoint")
    prior_plan=json.loads((a.prior/"split.json").read_text(encoding="utf8"))
    for lang in LANGS:
        if prior_plan["originalReplay"][lang]!=[qid(full.qexample(x)[1]) for x in full.question[(lang,"original","train")]] or prior_plan["fullTrain"][lang]!=[qid(full.qexample(x)[1]) for x in full.question[(lang,"expanded","train")]+full.question[(lang,"v2","train")]+full.question[(lang,"v3","train")]]:raise ValueError("Prior full train changed")
    if prior_plan["fullDev"]!={":".join(k):[qid(full.qexample(x)[1]) for x in v] for k,v in full.question.items() if k[2]!="train"}:raise ValueError("Prior held split changed")
    if digest(a.en_v4/"manifest.json")!="389a4ca6819c6808fbefada9ae7b699729bc35b8f3a4a24de9b8b5d257e5412f":raise ValueError("Changed verified English v4")
    append_v4(full,"en",a.en_v4,blocked);append_v4(full,"es",a.es_v4,blocked)
    append_v5(full,"en",a.en_v5,blocked);append_v5(full,"es",a.es_v5,blocked)
    qdev={":".join(k):v for k,v in full.question.items() if k[2]!="train"}
    heldq={qkey(full.qexample(x)[1]) for v in qdev.values() for x in v}
    sourcehold={full.qexample(x)[1]["voice"] for k,v in full.question.items() if k[2]=="dev_source" for x in v}
    earlier={l:full.question[(l,"expanded","train")]+full.question[(l,"v2","train")] for l in LANGS}
    v3={l:full.question[(l,"v3","train")] for l in LANGS}
    v4={l:full.question[(l,"v4","train")] for l in LANGS}
    v5={l:full.question[(l,"v5","train")] for l in LANGS}
    train={l:earlier[l]+v3[l]+v4[l]+v5[l] for l in LANGS}
    heldtext={(r["lang"],normalized(r["text"])) for v in qdev.values() for x in v for r in [full.qexample(x)[1]]}|blocked[1]
    old={l:full.question[(l,"original","train")] for l in LANGS}
    for pool in [*train.values(),*old.values()]:
        if any(qkey(full.qexample(x)[1]) in heldq or full.qexample(x)[1]["voice"] in sourcehold for x in pool):raise ValueError("Leaked held-out phrase/source")
    for pool in [*train.values(),*old.values()]:
        for loc in pool:
            r=full.qexample(loc)[1]
            if qkey(r) in blocked[0] or r["voice"] in blocked[2] or (r["lang"],normalized(r["text"])) in heldtext:raise ValueError("Held phrase/text/source leaked into training")
    heldq.update(blocked[0]);sourcehold.update(blocked[2])
    native={l:{} for l in LANGS}
    for l in LANGS:
        for loc in v5[l]:native[l].setdefault(loc[:3],[]).append(loc)
        if len(native[l])>STEPS or len(v4[l])>STEPS*3:raise ValueError("Coverage budget too small")
        for key,locs in native[l].items():
            locs.sort(key=lambda x:x[-1]);rs=[full.qexample(x)[1] for x in locs]
            if [r["condition"] for r in rs]!=["clean","phone6db","phone12db","phone18db"] or len({r["nativeSha256"] for r in rs})!=1 or len({tuple(r["phones"]) for r in rs})!=1:raise ValueError("Invalid same-native channel group")
    groups,_,_=split(short)
    replay={l:[x for x in groups[(l,"train")] if qkey(short.example(x)[1]) not in heldq and short.example(x)[1]["voice"] not in sourcehold and (l,normalized(short.example(x)[1]["phrase"])) not in heldtext] for l in LANGS}
    if any(not v for v in [*train.values(),*old.values(),*replay.values()]):raise ValueError("Missing training pool")
    a.out.mkdir(parents=True,exist_ok=False)
    plan={"synthetic":True,"freshChallengePlanSha256":{"en":digest(a.challenge_en/"plan.json"),"es":digest(a.challenge_es/"plan.json")},"originalSplitSha256":OLD_SPLIT,"guidedSplitSha256":GUIDED_SPLIT,"fullCorpusSha256":full.sha,"expansionManifestSha256":full.expansionSha,"fullTrain":{l:[qid(full.qexample(x)[1]) for x in train[l]] for l in LANGS},"originalReplay":{l:[qid(full.qexample(x)[1]) for x in old[l]] for l in LANGS},"fullDev":{g:[qid(full.qexample(x)[1]) for x in v] for g,v in qdev.items()},"shortReplay":{l:[identity(short.example(x)[1]) for x in replay[l]] for l in LANGS}}
    write(a.out/"split.json",plan);splitsha=digest(a.out/"split.json")
    saved=torch.load(a.prior/"checkpoint.pt",map_location="cpu",weights_only=True)
    weights=torch.load(a.prior/"weights.pt",map_location="cpu",weights_only=True)
    if saved["step"]!=3200 or saved["architecture"]!=CONTEXT_ARCH or saved["fullCorpusSha256"]!=pm["fullCorpusSha256"] or saved["splitSha256"]!=OLD_SPLIT or set(saved["model"])!=set(weights) or any(not torch.equal(v,saved["model"][k]) for k,v in weights.items()):raise ValueError("Changed previous full model/optimizer")
    model=ContextListener(full.tokens)
    opt=torch.optim.AdamW([v for n,v in model.named_parameters() if not n.startswith(("semantic.","context."))],lr=.00025,weight_decay=.001)
    opt.add_param_group({"params":model.semantic.parameters(),"lr":.001});attach_full_ctc(model,opt)
    opt.add_param_group({"params":model.context.parameters(),"lr":.00025})
    model.load_state_dict(weights,strict=True)
    teacher=copy.deepcopy(model).eval();teacher.requires_grad_(False)
    vm=json.loads((a.resume_v5/"manifest.json").read_text(encoding="utf8"))
    if vm.get("trainingPhase")!="hierarchical-native-v5-v10" or vm.get("scaleSteps")!=1536 or vm.get("initialWeightsSha256")!=PRIOR or vm.get("synthetic") is not True or vm.get("diagnosticOnly") is not True or vm["tokens"]!=full.tokens or vm["expansionManifestSha256"]!=full.expansionSha or vm["fullCorpusSha256"]!=full.sha or splitsha!=V5_SPLIT or digest(a.resume_v5/"split.json")!=V5_SPLIT or digest(a.resume_v5/"weights.pt")!=V5_WEIGHTS or digest(a.resume_v5/"checkpoint.pt")!=V5_CHECKPOINT:raise ValueError("Changed exact completed V5 training identity")
    v5save=torch.load(a.resume_v5/"checkpoint.pt",map_location="cpu",weights_only=True)
    v5weights=torch.load(a.resume_v5/"weights.pt",map_location="cpu",weights_only=True)
    if v5save["step"]!=1536 or v5save["splitSha256"]!=V5_SPLIT or set(v5save["model"])!=set(v5weights) or any(not torch.equal(v,v5save["model"][k]) for k,v in v5weights.items()):raise ValueError("Changed V5 optimizer lineage")
    model.load_state_dict(v5weights,strict=True);opt.load_state_dict(v5save["optimizer"])
    print("OA_V6_RETENTION_START "+json.dumps({"resume":V5_WEIGHTS,"teacher":PRIOR,"split":splitsha}),flush=True)
    print("OA_V6_RETENTION_START "+json.dumps({"steps":STEPS,"parameters":sum(v.numel() for v in model.parameters()),"expandedRows":{l:len(v) for l,v in train.items()},"originalRows":{l:len(v) for l,v in old.items()},"heldRows":{g:len(v) for g,v in qdev.items()},"expansionManifestSha256":full.expansionSha,"splitSha256":splitsha}),flush=True)
    before=measure(model,full,qdev);write(a.out/"before.json",{"synthetic":True,"questionDev":before})
    ctc_before=full_ctc_measure(model,full,qdev);write(a.out/"full-ctc-before.json",ctc_before)
    print("OA_FULL_CTC_BEFORE "+json.dumps(ctc_before),flush=True)
    print("OA_V6_RETENTION_BEFORE "+json.dumps(before["groups"]),flush=True)
    # Shuffled coverage decks ensure the entire new train corpus is actually
    # used. No model-based filtering; all voices/conditions retained.
    decks={tag+":"+l:[] for l in LANGS for tag in ("v4","v5")};epochs={k:0 for k in decks}
    def take(tag,lang,rng):
        k=tag+":"+lang;pool=list(native[lang]) if tag=="v5" else v4[lang]
        if not decks[k]:
            decks[k]=[pool[int(i)] for i in rng.permutation(len(pool))];epochs[k]+=1
        return decks[k].pop()
    seen4={l:set() for l in LANGS};seen5={l:set() for l in LANGS};earlier_seen=set();old_seen=set();short_seen=set();aug=0;start=time.perf_counter();last=[]
    def save(step):
        path=a.out/"checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"architecture":CONTEXT_ARCH,"step":step,"model":model.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"splitSha256":splitsha,"initialWeightsSha256":V5_WEIGHTS,"fullCorpusSha256":full.sha,"decks":decks,"epochs":epochs},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path),"splitSha256":splitsha})
    for step in range(STEPS):
        rng=np.random.default_rng(SEED+step);torch.manual_seed(SEED+step);examples=[];flags=[];semantic=[];pairs=[];retain=[]
        def add(ex):
            examples.append(ex);flags.append(True);semantic.append([float(x in ex[1]["labels"]) for x in SEM])
        for lang in LANGS:
            four=native[lang][take("v5",lang,rng)]
            pairs.append(tuple(range(len(examples),len(examples)+4)))
            for loc in four:seen5[lang].add(loc);add(full.qexample(loc))
            locs=[take("v4",lang,rng) for _ in range(3)]
            seen4[lang].update(locs)
            previous=[pool[int(rng.integers(len(pool)))] for pool in (earlier[lang],v3[lang])]
            earlier_seen.update(previous)
            original=[old[lang][int(rng.integers(len(old[lang])))] for _ in range(2)]
            old_seen.update(original)
            for loc in locs:
                ex=full.qexample(loc)
                if rng.random()<.15:ex=augment(ex,rng);aug+=1
                add(ex)
            for loc in [*previous,*original]:
                ex=full.qexample(loc);retain.append(ex);add(ex)
            loc=replay[lang][int(rng.integers(len(replay[lang])))];short_seen.add(loc)
            examples.append(short.example(loc));flags.append(False);semantic.append([0.]*len(SEM))
        packed=pack(examples,full.tokens)
        loss,parts=objective(model,packed,torch.tensor(semantic),torch.tensor(flags),step,pairs)
        # Alternate additional learning objectives to bound CPU use.
        extra=loss*0
        if step%2==0:
            extra,keep=retention(model,teacher,pack(retain,full.tokens))
            loss=loss+.65*extra
        else:
            extra=exposure(model,pack(retain,full.tokens))
            loss=loss+.45*extra
        parts=(*parts,extra)
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite expanded utterance objective")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True)
        opt.param_groups[0]["lr"]=.000065*(1-.65*step/STEPS);opt.param_groups[1]["lr"]=.00022*(1-.65*step/STEPS);opt.param_groups[2]["lr"]=.00010*(1-.65*step/STEPS);opt.param_groups[3]["lr"]=.00010*(1-.65*step/STEPS);opt.step()
        last.append([float(x.detach()) for x in (loss,*parts)])
        if (step+1)%128==0:
            print("OA_V6_RETENTION_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist(),"v4Seen":{l:len(v) for l,v in seen4.items()},"v5Seen":{l:len(v) for l,v in seen5.items()},"epochs":epochs}),flush=True);last=[]
        if (step+1)%128==0:save(step+1)
    if any(seen4[l]!=set(v4[l]) or seen5[l]!=set(v5[l]) for l in LANGS):raise ValueError("Incomplete v4/v5 acoustic training coverage")
    save(STEPS)
    after=measure(model,full,qdev);write(a.out/"after.json",{"synthetic":True,"questionDev":after})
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
    m={"synthetic":True,"architecture":CONTEXT_ARCH,"trainingPhase":"hierarchical-v6-protected-replay-v11","diagnosticOnly":True,"tokens":full.tokens,"semanticLabels":list(SEM),"parameters":sum(v.numel() for v in model.parameters()),"scaleSteps":STEPS,"priorFullSteps":22736,"initialWeightsSha256":V5_WEIGHTS,"initialCheckpointSha256":V5_CHECKPOINT,"retentionTeacherSha256":PRIOR,"weightsSha256":digest(a.out/"weights.pt"),"checkpointSha256":digest(a.out/"checkpoint.pt"),"splitSha256":splitsha,"fullCorpusSha256":full.sha,"expansionManifestSha256":full.expansionSha,"v4RowsSeen":{l:len(v) for l,v in seen4.items()},"v5RowsSeen":{l:len(v) for l,v in seen5.items()},"earlierExpandedRowsSeen":len(earlier_seen),"originalRowsSeen":len(old_seen),"shortRowsSeen":len(short_seen),"augmentedPresentations":aug,"epochs":epochs,"limitations":"Exact completed V5 checkpoint and all optimizer groups; complete v4/v5 coverage and expanded original/earlier train replay. Train-only confident correct-token retention from frozen earlier hierarchy; additional corrupted-history symbol CE; no held learning, forced EOS, threshold changes or authority."}
    m["freshChallengePlanSha256"]=plan["freshChallengePlanSha256"]
    save(STEPS);m["checkpointSha256"]=digest(a.out/"checkpoint.pt")
    write(a.out/"manifest.json",m)
    print("OA_V6_RETENTION_RESULT "+json.dumps({"manifest":{k:v for k,v in m.items() if k!="tokens"},"before":before["groups"],"after":after["groups"],"shortDev":dev["groups"],"sentinel":sentinel["groups"],"elapsedSeconds":round(time.perf_counter()-start,2)}),flush=True)
if __name__=="__main__":main()
