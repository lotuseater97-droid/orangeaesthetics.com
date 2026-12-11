"""Exact public pilot continuation, split into two real training stages."""
import argparse,copy,json,math,time
from pathlib import Path
from oa_human_asr_train import (Adapter,load_base,torch,nn,np,digest,BASE,CHECK,GUIDED,SEED,LANGS,ALPHABET,CHALLENGE_PIN,V4_PIN,V5_PIN,prior_exclusions,write)
from oa_public_selected_corpus import build_selected,store_identity,PILOT_CORPUS,verify_derived_report
from oa_public_feature_store import Reader
from oa_public_resume_state import init,draw,restore
from oa_public_joint_model import Joint,Pieces,pieces_from_train,objective,evaluate_joint
from oa_sequence import canonical_hash

PILOT_STEP=832
PILOT_WEIGHT="aad765e6f5f1fa2888027f3957651a743d0691c69fefcb6986b19ccf3718fae0"
PILOT_CHECKPOINT="a68f9d768cdf25de6970cf0a6b6c82233a588046e6ebaebe45465946953463fd"
END1=1216
END2=1856

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","guided","sources","cache","store","pilot","out","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--phase1",type=Path)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    base,m=load_base(a.prior)
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"))
    if digest(a.pilot/"adapter-weights.pt")!=PILOT_WEIGHT or digest(a.pilot/"adapter-checkpoint.pt")!=PILOT_CHECKPOINT or digest(a.pilot/"corpus-manifest.json")!=PILOT_CORPUS:raise ValueError("Changed exact pilot weights, optimizer or corpus")
    pm=json.loads((a.pilot/"manifest.json").read_text(encoding="utf8"))
    if pm.get("steps")!=PILOT_STEP or pm.get("canExecute") is not False or pm.get("testReserved") is not True or pm["adapterWeightsSha256"]!=PILOT_WEIGHT or pm["adapterCheckpointSha256"]!=PILOT_CHECKPOINT or pm["corpusManifestSha256"]!=PILOT_CORPUS:raise ValueError("Changed pilot manifest")
    a.out.mkdir(parents=True,exist_ok=False)
    if a.phase1:
        link=json.loads((a.phase1/"feature-store-link.json").read_text(encoding="utf8"))
        reader=Reader(a.store,store_identity(a.sources,m["tokens"],blocked),m["tokens"],link["indexSha256"])
    else:reader=build_selected(a.pilot,a.sources,a.cache,a.store,m["tokens"],blocked)
    old_report=json.loads((a.pilot/"corpus-manifest.json").read_text(encoding="utf8"))
    differences=verify_derived_report(reader.report,old_report)
    derived_sha=digest(a.store/"corpus-manifest.json")
    (a.out/"pilot-corpus-manifest.json").write_bytes((a.pilot/"corpus-manifest.json").read_bytes())
    groups=reader.groups;store_hash=digest(a.store/"index.json")
    write(a.out/"feature-store-link.json",{"indexSha256":store_hash,"identity":reader.index["identity"]})
    # Preserve the complete provenance and checksum index. Multi-GB features
    # are reused in this job, and reconstructed from verified sources later.
    for name in ("index.json","index.sha256","corpus-manifest.json"):
        (a.out/name).write_bytes((a.store/name).read_bytes())
    pieces=Pieces(pieces_from_train(groups));write(a.out/"subwords.json",pieces.table)
    vocabulary=digest(a.out/"subwords.json")
    sizes={l:len(groups[(l,"train")]) for l in LANGS}
    adapter=Adapter(len(m["tokens"]));opt=torch.optim.AdamW(adapter.parameters(),lr=.00035,weight_decay=.001)
    expected={"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"corpusManifestSha256":PILOT_CORPUS,"alphabet":ALPHABET,"tokens":m["tokens"]}
    first,rng,decks,seen=restore(a.pilot/"adapter-checkpoint.pt",adapter,opt,expected,sizes,SEED,END2,store_hash)
    if first!=PILOT_STEP or any(len(seen[l])!=sizes[l] for l in LANGS):raise ValueError("Incomplete retained pilot")
    old=torch.load(a.pilot/"adapter-weights.pt",map_location="cpu",weights_only=True)
    if set(old)!=set(adapter.state_dict()) or any(not torch.equal(x,adapter.state_dict()[k]) for k,x in old.items()):raise ValueError("Retained weights and optimizer disagree")
    teacher=copy.deepcopy(adapter).eval();teacher.requires_grad_(False)
    net=Joint(adapter,pieces)
    opt.param_groups[0]["lr"]=.00020
    opt.add_param_group({"params":net.new_parameters(),"lr":.00035})
    expected.update({"corpusManifestSha256":derived_sha,"pilotCorpusManifestSha256":PILOT_CORPUS,"initialPilotWeightsSha256":PILOT_WEIGHT,"initialPilotCheckpointSha256":PILOT_CHECKPOINT,"subwordsSha256":vocabulary,"storeIndexSha256":store_hash,"trainingPhase":"joint-grapheme-subword-raw-residual-v1"})
    if a.phase1:
        first,rng,decks,seen=restore(a.phase1/"adapter-checkpoint.pt",net,opt,expected,sizes,SEED,END2,store_hash)
        if first!=END1 or digest(a.phase1/"subwords.json")!=vocabulary:raise ValueError("Changed phase1 state")
        before=json.loads((a.phase1/"before.json").read_text(encoding="utf8"))
    else:before=evaluate_joint(base,net,pieces,groups)
    write(a.out/"before.json",before)
    end=END2 if a.phase1 else END1
    initial=copy.deepcopy(net.state_dict());losses=[];used={l:set() for l in LANGS};start=time.perf_counter()
    def save(step):
        path=a.out/"adapter-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({**expected,"step":step,"model":net.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":decks,"seen":{l:sorted(v) for l,v in seen.items()}},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path)})
    print("OA_PUBLIC_JOINT_START "+json.dumps({"start":first,"end":end,"selected":reader.report["selected"],"store":store_hash,"subwords":{l:len(pieces.table[l]) for l in LANGS}}),flush=True)
    for step in range(first,end):
        loc=draw(rng,decks,seen,sizes)
        for l,i in loc:used[l].add(i)
        rows=[groups[(l,"train")][i] for l,i in loc]
        loss,parts=objective(base,teacher,net,pieces,rows,phone=step%3==0,masked=step%3==1)
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite joint learning")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
        losses.append([float(t.detach()) for t in (loss,*parts)])
        if (step+1)%128==0:
            save(step+1);print("OA_PUBLIC_JOINT_STEP "+json.dumps({"step":step+1,"loss":np.mean(losses,0).tolist(),"distinctStage":{l:len(v) for l,v in used.items()}}),flush=True);losses=[]
    if all(torch.equal(v,net.state_dict()[k]) for k,v in initial.items() if k.startswith("adapter.")) or all(torch.equal(v,net.state_dict()[k]) for k,v in initial.items() if not k.startswith("adapter.")):raise ValueError("No actual retained/new learned change")
    if any(p.grad is not None for p in base.parameters()) or digest(a.prior/"weights.pt")!=BASE or digest(a.prior/"checkpoint.pt")!=CHECK:raise ValueError("Base modified")
    save(end);torch.save(net.state_dict(),a.out/"joint-weights.pt")
    after=evaluate_joint(base,net,pieces,groups)
    write(a.out/"after.json",after)
    result={**expected,"synthetic":False,"promotionAllowed":False,"resumedAt":first,"step":end,"additionalSteps":end-first,"totalAdditionalFromPilot":end-PILOT_STEP,"jointWeightsSha256":digest(a.out/"joint-weights.pt"),"adapterCheckpointSha256":digest(a.out/"adapter-checkpoint.pt"),"parameters":sum(p.numel() for p in net.parameters()),"featureHashDifferences":differences,"bitwisePilotFeatureReplay":not any(differences.values()),"originalCorpusHours":{l:reader.report["selected"][l+":train"]["hours"] for l in LANGS},"stageDistinctRows":{l:len(used[l]) for l in LANGS},"stageDistinctHours":{l:sum(groups[(l,"train")][i][4]["seconds"] for i in used[l])/3600 for l in LANGS},"before":before,"after":after,"testReserved":True,"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Same verified original recordings/transcripts, newly sealed feature derivation. Exact pilot optimizer restoration, not bitwise pilot feature replay if hashes differ; phase2 must use identical sealed phase1 store. No additional distinct hours. Separate grapheme/subword greedy outputs; no held/test learning or clinic-call acceptance. Feature payload reused within job; exact reconstruction receipts retained, not multi-GB durable cache."}
    write(a.out/"manifest.json",result)
    print("OA_PUBLIC_JOINT_RESULT "+json.dumps(result),flush=True)
if __name__=="__main__":main()
