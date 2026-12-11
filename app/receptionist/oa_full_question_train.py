"""Begin long-question learning now, independent of guided advancement.
Train on immutable full-question train split, replay verified short train rows,
evaluate held phrases/sources before and after. Save full resume state.
"""
import argparse,json,time
from pathlib import Path
from collections import defaultdict,Counter
from oa_sequence import np,LANGS,LABELS,UNKNOWN,digest,canonical_hash
from oa_segment_train import split,identity,CORPUS_SHA,measure as short_measure
from oa_complete_corpus import CompleteCorpus
from oa_more_train import Combined
from oa_full_question_model import FullListener,LengthARListener,ARCH,SEM,full_objective,pack,torch,nn
from oa_phone_metrics import edit_distance
from oa_margin_diversity_model import augment
PRIOR="fdd35a70657e41b28983b8a21e4e2d40207f827d7200c8464fdf9fb80a45cfef"
CHECKPOINT="8f0e0627902c566e5fdaa1df187c1284fec37fc6f10019f81dc5e9119a5b5e58"
SPLIT="7cde7e3cf8f1c9e7429d4ee9d26eb9b6528a4e635d67a9cfd776858c56b89495"
SEED=20261241
STEPS=800
BATCH=8
def write(p,obj):p.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding="utf8")
def qid(r):return {k:r[k] for k in ("lang","voice","text","phones","labels","condition","nativeSha256")}
def qkey(r):return r["lang"],tuple(r["phones"])
def category(r):
    ls=r["labels"]
    if not ls or any(x not in SEM for x in ls) or ("unknown" in ls and len(ls)!=1):raise ValueError("Invalid full-question labels")
    return "negative" if "unknown" in ls else "handoff" if any(x in ls for x in ("clinical","emergency","human")) else "multi" if len(ls)>1 else "single"
def measure(model,c,groups):
    model.eval();rows=[]
    with torch.no_grad():
        for group,locs in groups.items():
            for offset in range(0,len(locs),BATCH):
                examples=[c.qexample(x) for x in locs[offset:offset+BATCH]]
                f,l,lang,_,_,_,pl=pack(examples,c.tokens)
                seq,_,done=model.decode(f,l,lang)
                x,v,n,_,d,h,_=model.encode(f,l,lang)
                probs=model.count_logits(h,d,n).softmax(-1)
                count=(probs*torch.arange(1,probs.shape[-1]+1)).sum(-1)
                sem=model.semantic_logits(x,v,n).sigmoid() if isinstance(model,FullListener) else None
                for i,(_,r) in enumerate(examples):
                    hyp=seq[i];ref=r["phones"];finished=bool(done[i])
                    decoded=c.front.question(r["lang"],hyp,True) if finished else {"text":"","decision":"clarify"}
                    proposed=[s for j,s in enumerate(SEM) if float(sem[i,j])>=.85] if sem is not None else []
                    # Diagnostic semantic predictions are not execution or
                    # permitted controller events. Reject unknown/unfinished.
                    proposal=proposed if finished and proposed and "unknown" not in proposed else []
                    rows.append({"group":group,**qid(r),"category":category(r),"hypothesis":hyp,"terminated":finished,"edits":edit_distance(ref,hyp),"exact":finished and hyp==ref,"decodedText":decoded["text"],"exactText":decoded["text"]==r["text"],"expectedCount":float(count[i]),"emitted":len(hyp),"semanticLabels":proposal,"semanticExact":bool(proposal and set(proposal)==set(r["labels"])),"semanticFalse":bool(proposal and "unknown" in r["labels"]),"semanticWrong":bool(proposal and "unknown" not in r["labels"] and set(proposal)!=set(r["labels"]))})
    stats={}
    for r in rows:
        g=stats.setdefault(r["group"],{"rows":0,"exact":0,"terminated":0,"edits":0,"symbols":0,"emitted":0,"exactText":0,"decoded":0,"semanticExact":0,"semanticFalse":0,"semanticWrong":0,"negative":0})
        g["rows"]+=1;g["symbols"]+=len(r["phones"])
        for k in ("exact","terminated","edits","emitted","exactText","semanticExact","semanticFalse","semanticWrong"):g[k]+=int(r[k])
        g["decoded"]+=bool(r["decodedText"]);g["negative"]+=r["category"]=="negative"
    for g in stats.values():g["phoneErrorRate"]=g["edits"]/g["symbols"];g["emittedRatio"]=g["emitted"]/g["symbols"]
    model.train()
    return {"groups":stats,"rows":rows}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("base","extension","phrase","plan","prior","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    short=Combined(a.base,a.extension);full=CompleteCorpus(a.phrase,a.plan)
    pm=json.loads((a.prior/"manifest.json").read_text(encoding="utf8"))
    if short.sha!=CORPUS_SHA or short.tokens!=full.tokens or pm["tokens"]!=full.tokens or pm["weightsSha256"]!=PRIOR or pm["checkpointSha256"]!=CHECKPOINT or digest(a.prior/"weights.pt")!=PRIOR or digest(a.prior/"checkpoint.pt")!=CHECKPOINT or digest(a.prior/"split.json")!=SPLIT:raise ValueError("Changed saved listener lineage")
    groups,_,held=split(short)
    prior_split=json.loads((a.prior/"split.json").read_text(encoding="utf8"))
    short_train=[x for (l,s),v in groups.items() if s=="train" for x in v]
    if prior_split["train"]!=[identity(short.shards[k][1][i]) for k,i in short_train]:raise ValueError("Changed short training split")
    qdev={l+":"+part:full.question[(l,part)] for l in LANGS for part in ("dev_phrase","dev_source")}
    heldq={qkey(full.qexample(x)[1]) for locs in qdev.values() for x in locs}
    train={l:full.question[(l,"train")] for l in LANGS}
    if any(qkey(full.qexample(x)[1]) in heldq for locs in train.values() for x in locs):raise ValueError("Question holdout leaked")
    full_held_sources={full.qexample(x)[1]["voice"] for locs in qdev.values() for x in locs if full.qexample(x)[1]["voice"] not in {full.qexample(y)[1]["voice"] for pool in train.values() for y in pool}}
    replay={l:[x for x in groups[(l,"train")] if qkey(short.example(x)[1]) not in heldq and short.example(x)[1]["voice"] not in full_held_sources] for l in LANGS}
    pools={}
    for l in LANGS:
        for kind in ("negative","single","multi","handoff"):
            pool=[x for x in train[l] if category(full.qexample(x)[1])==kind]
            if pool:pools[(l,kind)]=pool
        if not replay[l] or not pools.get((l,"negative")) or not pools.get((l,"single")):raise ValueError("Incomplete bilingual training")
    a.out.mkdir(parents=True,exist_ok=False)
    splitplan={"synthetic":True,"fullCorpusSha256":full.sha,"priorShortSplitSha256":SPLIT,"fullTrain":{l:[qid(full.qexample(x)[1]) for x in train[l]] for l in LANGS},"fullDev":{g:[qid(full.qexample(x)[1]) for x in locs] for g,locs in qdev.items()},"shortReplay":{l:[identity(short.example(x)[1]) for x in replay[l]] for l in LANGS},"limitation":"Full-question phrase holdout disjoint for this continuation; some full-task held source voices/phrases may have been seen by prior short models."}
    write(a.out/"split.json",splitplan);splitsha=digest(a.out/"split.json")
    saved=torch.load(a.prior/"checkpoint.pt",map_location="cpu",weights_only=True)
    weights=torch.load(a.prior/"weights.pt",map_location="cpu",weights_only=True)
    if saved["step"]!=1200 or saved["splitSha256"]!=SPLIT or set(saved["model"])!=set(weights) or any(not torch.equal(v,saved["model"][k]) for k,v in weights.items()):raise ValueError("Changed prior optimizer")
    base=LengthARListener(full.tokens);base.load_state_dict(weights,strict=True)
    model=FullListener(full.tokens)
    missing,extra=model.load_state_dict(weights,strict=False)
    if set(missing)!={"semantic.weight","semantic.bias"} or extra:raise ValueError("Unexpected new model state")
    opt=torch.optim.AdamW([v for n,v in model.named_parameters() if not n.startswith("semantic.")],lr=.00025,weight_decay=.001)
    opt.load_state_dict(saved["optimizer"])
    opt.add_param_group({"params":model.semantic.parameters(),"lr":.001})
    params=sum(v.numel() for v in model.parameters())
    print("OA_FULL_START "+json.dumps({"parameters":params,"fullTrainRows":sum(map(len,train.values())),"fullDevRows":sum(map(len,qdev.values())),"trainPhrases":len({qkey(full.qexample(x)[1]) for locs in train.values() for x in locs}),"replayRows":sum(map(len,replay.values())),"trainingGroups":{":".join(k):len(v) for k,v in pools.items()},"steps":STEPS,"splitSha256":splitsha}),flush=True)
    before=measure(base,full,qdev);write(a.out/"before.json",{"synthetic":True,"questionDev":before})
    print("OA_FULL_BEFORE "+json.dumps(before["groups"]),flush=True)
    del base
    seen=set();short_seen=set();aug=0;start=time.perf_counter();last=[]
    def save(step):
        path=a.out/"checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"architecture":ARCH,"step":step,"model":model.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"splitSha256":splitsha,"initialWeightsSha256":PRIOR,"fullCorpusSha256":full.sha},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path),"splitSha256":splitsha})
    for step in range(STEPS):
        rng=np.random.default_rng(SEED+step);torch.manual_seed(SEED+step)
        examples=[];flags=[];semantic=[]
        for lang in LANGS:
            kinds=[k for k in ("single","multi","handoff","negative") if (lang,k) in pools]
            # Ensure both positives and negatives; rotate longer multi-intent
            # and handoff categories, clean/noisy balanced by alternation.
            for k in ("single","negative",kinds[step%len(kinds)]):
                pool=pools[(lang,k)];want="clean" if (step+len(examples))%2==0 else "phone12db"
                candidate=[x for x in pool if full.qexample(x)[1]["condition"]==want] or pool
                loc=candidate[int(rng.integers(len(candidate)))];seen.add(loc)
                ex=full.qexample(loc)
                if rng.random()<.25:ex=augment(ex,rng);aug+=1
                examples.append(ex);flags.append(True);semantic.append([float(x in ex[1]["labels"]) for x in SEM])
            loc=replay[lang][int(rng.integers(len(replay[lang])))];short_seen.add(loc)
            examples.append(short.example(loc));flags.append(False);semantic.append([0.]*len(SEM))
        loss,parts=full_objective(model,pack(examples,full.tokens),torch.tensor(semantic),torch.tensor(flags),step%3==0)
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite full-question loss")
        opt.zero_grad(set_to_none=True);loss.backward()
        if step==0:
            norms={n:float(v.grad.norm()) for n,v in model.named_parameters() if n in ("front.weight","count_head.weight","gru.weight_ih_l0","out.2.weight","semantic.weight")}
            if len(norms)!=5 or not all(np.isfinite(x) and x>0 for x in norms.values()):raise ValueError("Missing full-question gradients")
            print("OA_FULL_GRADIENT "+json.dumps(norms),flush=True)
        nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True)
        opt.param_groups[0]["lr"]=.00025*(1-.6*step/STEPS);opt.param_groups[1]["lr"]=.001*(1-.6*step/STEPS);opt.step()
        last.append([float(v.detach()) for v in (loss,*parts)])
        if (step+1)%100==0:
            print("OA_FULL_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist(),"distinctFull":len(seen),"distinctShort":len(short_seen)}),flush=True);last=[]
        if (step+1)%200==0:save(step+1)
    after=measure(model,full,qdev);write(a.out/"after.json",{"synthetic":True,"questionDev":after})
    torch.save(model.state_dict(),a.out/"weights.pt")
    # Preserve original guided evaluation split for subsequent comparison.
    locations={(r["lang"],r["voice"],r["phrase"],r["condition"]):(k,i) for k,(_,rs) in enumerate(short.shards) for i,r in enumerate(rs)}
    def locate(r):
        loc=locations[(r["lang"],r["voice"],r["phrase"],r["condition"])]
        if identity(short.example(loc)[1])!=r:raise ValueError("Changed short dev identity")
        return loc
    dev=short_measure(model,short,{g:[locate(r) for r in rs] for g,rs in prior_split["dev"].items()})
    write(a.out/"internal-dev.json",dev)
    sentinel=short_measure(model,short,{l:[locate(r) for r in prior_split["sentinel"] if r["lang"]==l] for l in LANGS})
    write(a.out/"sentinel-replay.json",sentinel)
    manifest={**pm,"architecture":ARCH,"parameters":params,"semanticLabels":list(SEM),"fullCorpusSha256":full.sha,"shortSplitSha256":SPLIT,"splitSha256":splitsha,"initialWeightsSha256":PRIOR,"initialCheckpointSha256":CHECKPOINT,"scaleSteps":STEPS,"distinctFullRows":len(seen),"distinctShortRows":len(short_seen),"augmentedPresentations":aug,"weightsSha256":digest(a.out/"weights.pt"),"checkpointSha256":digest(a.out/"checkpoint.pt"),"sentinelPassed":all(g["exact"]==g["rows"] and g["terminated"]==g["rows"] for g in sentinel["groups"].values()),"diagnosticOnly":True,"limitations":"Independent full-question development track. No promotion or authority. Exact original guided baseline preserved separately. Held full-task source not guaranteed globally unseen."}
    write(a.out/"manifest.json",manifest)
    print("OA_FULL_RESULT "+json.dumps({"manifest":{k:v for k,v in manifest.items() if k not in ("lexicon","tokens","labels")},"before":before["groups"],"after":after["groups"],"shortDev":dev["groups"],"sentinel":sentinel["groups"],"elapsedSeconds":round(time.perf_counter()-start,2)}),flush=True)
if __name__=="__main__":main()
