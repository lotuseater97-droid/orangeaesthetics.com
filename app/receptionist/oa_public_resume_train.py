"""Own ASR optimization from reusable feature shards and exact optimizer state."""
import argparse, copy, json, math, time
from pathlib import Path
from oa_human_asr_train import (Adapter,load_base,loss_for,evaluate,write,torch,nn,np,digest,BASE,CHECK,GUIDED,SEED,LANGS,ALPHABET,CHALLENGE_PIN,V4_PIN,V5_PIN,prior_exclusions)
from oa_public_stream_corpus import identity_for,prepare_sharded
from oa_public_feature_store import Reader
from oa_public_resume_state import init,draw,restore

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for name in ("prior","guided","sources","cache","out","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+name,type=Path,required=True)
    p.add_argument("--store",type=Path,required=True)
    p.add_argument("--expected-store-index")
    p.add_argument("--resume",type=Path)
    p.add_argument("--total-steps",type=int)
    p.add_argument("--stop-after",type=int)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    base,m=load_base(a.prior)
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"))
    a.out.mkdir(parents=True,exist_ok=False)
    identity=identity_for(a.sources,m["tokens"],blocked)
    if a.store.exists():
        if a.expected_store_index is None:raise ValueError("Existing feature store requires an externally recorded index SHA256")
        reader=Reader(a.store,identity,m["tokens"],a.expected_store_index)
        groups,corpus=reader.groups,reader.report
    else:
        if a.expected_store_index is not None:raise ValueError("Pinned store missing")
        groups,corpus=prepare_sharded(a.sources,a.cache,m["tokens"],blocked,a.store,identity)
    write(a.out/"corpus-manifest.json",corpus)
    if digest(a.out/"corpus-manifest.json")!=digest(a.store/"corpus-manifest.json"):raise ValueError("Changed corpus manifest serialization")
    store_hash=digest(a.store/"index.json")
    write(a.out/"feature-store-link.json",{"indexSha256":store_hash,"identity":identity})
    adapter=Adapter(len(m["tokens"]));opt=torch.optim.AdamW(adapter.parameters(),lr=.00035,weight_decay=.001)
    initial=copy.deepcopy(adapter.state_dict());before=evaluate(base,adapter,groups)
    write(a.out/"before.json",before)
    sizes={l:len(groups[(l,"train")]) for l in LANGS}
    rng,decks,seen=init(SEED)
    required=max(768,math.ceil(max(sizes.values())/4))
    steps=a.total_steps if a.total_steps is not None else required
    if not required<=steps<=16384:raise ValueError("Training budget cannot cover chosen corpus")
    expected={"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"corpusManifestSha256":digest(a.out/"corpus-manifest.json"),"alphabet":ALPHABET,"tokens":m["tokens"]}
    first=0
    if a.resume:
        first,rng,decks,seen=restore(a.resume,adapter,opt,expected,sizes,SEED,steps,store_hash)
    initial=copy.deepcopy(adapter.state_dict())
    end=a.stop_after if a.stop_after is not None else steps
    if not first<end<=steps:raise ValueError("No bounded additional optimization")
    start=time.perf_counter();losses=[]
    def save(step):
        path=a.out/"adapter-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"step":step,"model":adapter.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":decks,"seen":{l:sorted(v) for l,v in seen.items()},"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"corpusManifestSha256":digest(a.out/"corpus-manifest.json"),"alphabet":ALPHABET,"tokens":m["tokens"],"storeIndexSha256":store_hash,"totalSteps":steps},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path)})
    print("OA_PUBLIC_SHARDED_ASR_START "+json.dumps({"steps":steps,"selected":corpus["selected"],"parameters":sum(v.numel() for v in adapter.parameters()),"before":before}),flush=True)
    for step in range(first,end):
        rows=[groups[(l,"train")][i] for l,i in draw(rng,decks,seen,sizes)]
        loss,parts=loss_for(base,adapter,rows,phone=(step%3==0))
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite public-human ASR objective")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(adapter.parameters(),5.,error_if_nonfinite=True);opt.step()
        losses.append([float(x.detach()) for x in (loss,*parts)])
        if (step+1)%128==0:
            save(step+1)
            print("OA_HUMAN_ASR_STEP "+json.dumps({"step":step+1,"loss":np.mean(losses,0).tolist(),"distinct":{l:len(v) for l,v in seen.items()}}),flush=True);losses=[]
    if end<steps:
        if all(torch.equal(initial[k],v) for k,v in adapter.state_dict().items()):raise ValueError("No learned parameter change during continuation")
        save(end)
        print("OA_PUBLIC_PARTIAL "+json.dumps({"step":end,"total":steps,"distinctRows":{l:len(v) for l,v in seen.items()},"distinctHours":{l:sum(groups[(l,"train")][i][4]["seconds"] for i in seen[l])/3600 for l in LANGS}}),flush=True)
        return
    if any(len(seen[l])!=len(groups[(l,"train")]) for l in LANGS):raise ValueError("Incomplete public human training coverage")
    if all(torch.equal(initial[k],v) for k,v in adapter.state_dict().items()):raise ValueError("No learned parameter change")
    if any(p.grad is not None for p in base.parameters()) or digest(a.prior/"weights.pt")!=BASE or digest(a.prior/"checkpoint.pt")!=CHECK:raise ValueError("Retained base modified")
    save(steps);torch.save(adapter.state_dict(),a.out/"adapter-weights.pt")
    after=evaluate(base,adapter,groups)
    write(a.out/"after.json",after)
    report={"synthetic":False,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"adapterWeightsSha256":digest(a.out/"adapter-weights.pt"),"adapterCheckpointSha256":digest(a.out/"adapter-checkpoint.pt"),"corpusManifestSha256":digest(a.out/"corpus-manifest.json"),"steps":steps,"resumedAt":first,"additionalSteps":steps-first,"featureStoreIndexSha256":store_hash,"distinctTrainHours":{l:sum(groups[(l,"train")][i][4]["seconds"] for i in seen[l])/3600 for l in LANGS},"distinctTrainRows":{l:len(v) for l,v in seen.items()},"parameters":sum(v.numel() for v in adapter.parameters()),"before":before,"after":after,"elapsedSeconds":round(time.perf_counter()-start,2),"testReserved":True,"limitations":"New random grapheme head initial scores are not a competitive baseline. Phone labels are weak eSpeak transcript labels, not human phone timestamps. No synthetic controller or independent test acceptance, no runtime integration, no production."}
    write(a.out/"manifest.json",report)
    print("OA_HUMAN_ASR_RESULT "+json.dumps(report),flush=True)

if __name__=="__main__":main()
