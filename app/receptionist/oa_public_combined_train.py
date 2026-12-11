"""Actual expanded original-human learning from exact retained joint optimizer.
Separate candidate with own masked transfer and own LM-based sentence heads.
"""
import argparse,copy,json,math,time
from pathlib import Path
from oa_human_asr_train import Adapter,load_base,torch,nn,np,digest,BASE,CHECK,GUIDED,SEED,LANGS,ALPHABET,CHALLENGE_PIN,V4_PIN,V5_PIN,prior_exclusions,write
from oa_public_selected_corpus import build_selected,PILOT_CORPUS,PILOT_SOURCE,verify_derived_report
from oa_public_resume_state import restore
from oa_public_joint_train import PILOT_WEIGHT,PILOT_CHECKPOINT
from oa_public_joint_model import Joint,Pieces
from oa_public_expanded_data import reconstruct,RECEIPT as FIRST_RECEIPT
from oa_public_second_data import reconstruct_second,RECEIPT as SECOND_RECEIPT,SOURCE as SECOND_SOURCE
from oa_public_combined_objective import balanced_word as improved
from oa_public_increment3_data import reconstruct_third
from oa_public_increment4_data import reconstruct_fourth,THIRD,THIRD_SOURCE,FOURTH,FOURTH_SOURCE
from oa_public_selected_corpus import store_identity
from oa_public_expanded_model import TransferJoint,SentenceHead,MaskedAcoustic,NeuralLM,objective,score
from oa_public_lm_frozen_compare import JOINT,JOINT_OPT,VOCAB,LM,DATA,verify_state
from oa_human_asr_train import batch,full_logp
from oa_sequence import canonical_hash
OLD_STORE="6c4c6851d4ad4a70643aeb80c39b93431455ba61af1b76ef2fb0e9cb05c1090c"
OLD_CORPUS="aaf566ffa231bfe1ac77f8c18e73a41870a7583c400a741981695279181afd18"
MASK="e9632d5d9c82d7b79f1afb761f2751421f2500fc7a1af472ef40ec2e7fbb91df"
MASK_OPT="4e81ecd0b9558e9e2c3cd919317b33ad20ed66fdb479b7b3e8a0ba61925d93e2"
START=2880
MIN_STEPS=1024
NEW_SEED=20261665
PARENT_WEIGHT="5d0c5b9dd66d44932286de224231ca3cde8ecd2cfa9257bbd751b91ff1c595d3"
PARENT_OPT="ccfae790161a8b420fab685ffa30e0fc5aa2b2cda58d7f453ffb15ee31201cb3"

def draw(rng,decks,used,sizes):
    loc=[]
    for lang in LANGS:
        for pool,amount in (("third",2),("fourth",2),("new",1),("first",1),("old",1)):
            k=lang+":"+pool
            for _ in range(amount):
                if not decks[k]:decks[k]=rng.permutation(sizes[k]).tolist()
                i=decks[k].pop();used[k].add(i);loc.append((lang,pool,i))
    return loc

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","guided","sources","cache","store","pilot","joint","masked","language","receipt","increment_store","second_receipt","second_store","third_receipt","third_store","fourth_receipt","fourth_store","parent","out","profile","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    base,bm=load_base(a.prior)
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"))
    if digest(a.pilot/"adapter-weights.pt")!=PILOT_WEIGHT or digest(a.pilot/"adapter-checkpoint.pt")!=PILOT_CHECKPOINT or digest(a.pilot/"corpus-manifest.json")!=PILOT_CORPUS:raise ValueError("Changed exact pilot")
    if digest(a.joint/"joint-weights.pt")!=JOINT or digest(a.joint/"adapter-checkpoint.pt")!=JOINT_OPT or digest(a.joint/"subwords.json")!=VOCAB or digest(a.joint/"index.json")!=OLD_STORE or digest(a.joint/"corpus-manifest.json")!=OLD_CORPUS:raise ValueError("Changed exact retained joint")
    jm=json.loads((a.joint/"manifest.json").read_text(encoding="utf8"))
    if jm["step"]!=1856 or jm["canExecute"] is not False or jm["testReserved"] is not True or jm["jointWeightsSha256"]!=JOINT or jm["adapterCheckpointSha256"]!=JOINT_OPT or jm["storeIndexSha256"]!=OLD_STORE:raise ValueError("Changed retained joint manifest")
    # Fail before costly increment reconstruction if the exact old store cannot be reproduced.
    profile=json.loads(a.profile.read_text())
    if profile.get("parentWeightsSha256")!=PARENT_WEIGHT or profile.get("parentStoreSha256")!=OLD_STORE or profile.get("matched") is not True:raise ValueError("Missing exact numeric profile preflight")
    pm=json.loads((a.parent/"manifest.json").read_text())
    if digest(a.parent/"weights.pt")!=PARENT_WEIGHT or digest(a.parent/"checkpoint.pt")!=PARENT_OPT or digest(a.parent/"old-index.json")!=OLD_STORE:raise ValueError("Changed parent prior to reconstruction")
    old=build_selected(a.pilot,a.sources,a.cache,a.store,bm["tokens"],blocked)
    if digest(old.root/"index.json")!=OLD_STORE:raise ValueError("Exact parent store could not be reconstructed; no training")
    if json.loads((a.parent/"old-corpus-manifest.json").read_text())["records"]!=old.report["records"]:raise ValueError("Changed exact parent feature records")
    orig=json.loads((a.pilot/"corpus-manifest.json").read_text(encoding="utf8"))
    differences=verify_derived_report(old.report,orig)
    first_store,receipt=reconstruct(a.receipt,a.sources,a.cache,a.increment_store,old,bm["tokens"],blocked)
    new,receipt2=reconstruct_second(a.second_receipt,a.cache,a.second_store,old,bm["tokens"],blocked)
    if digest(first_store.root/"index.json")!=pm["firstIncrementStoreSha256"] or digest(new.root/"index.json")!=pm["secondIncrementStoreSha256"]:raise ValueError("Changed exact retained increment features")
    if digest(a.third_receipt/"manifest.json")!=THIRD or digest(a.third_receipt/"source-manifest.json")!=THIRD_SOURCE:raise ValueError("Changed exact third receipt")
    third,receipt3=reconstruct_third(a.third_receipt,a.cache,a.third_store,old,bm["tokens"],blocked)
    fourth,receipt4=reconstruct_fourth(a.fourth_receipt,a.cache,a.fourth_store,old,bm["tokens"],blocked)
    a.out.mkdir(parents=True,exist_ok=False)
    (a.out/"numeric-profile.json").write_bytes(a.profile.read_bytes())
    pieces=Pieces(json.loads((a.joint/"subwords.json").read_text(encoding="utf8")))
    adapter=Adapter(len(bm["tokens"]));retained=Joint(adapter,pieces)
    opt=torch.optim.AdamW(adapter.parameters(),lr=.00020,weight_decay=.001)
    opt.add_param_group({"params":retained.new_parameters(),"lr":.00035})
    expected={"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"corpusManifestSha256":OLD_CORPUS,"alphabet":ALPHABET,"tokens":bm["tokens"],"pilotCorpusManifestSha256":PILOT_CORPUS,"initialPilotWeightsSha256":PILOT_WEIGHT,"initialPilotCheckpointSha256":PILOT_CHECKPOINT,"subwordsSha256":VOCAB,"storeIndexSha256":OLD_STORE,"trainingPhase":"joint-grapheme-subword-raw-residual-v1"}
    old_sizes={l:len(old.groups[(l,"train")]) for l in LANGS}
    first,oldrng,olddecks,oldseen=restore(a.joint/"adapter-checkpoint.pt",retained,opt,expected,old_sizes,SEED,1856,OLD_STORE)
    if first!=1856:raise ValueError("Changed resume step")
    weights=torch.load(a.joint/"joint-weights.pt",map_location="cpu",weights_only=True)
    if set(weights)!=set(retained.state_dict()) or any(not torch.equal(v,retained.state_dict()[k]) for k,v in weights.items()):raise ValueError("Retained weights/optimizer mismatch")
    # Old sampler is preserved in the archived exact checkpoint. Expanded
    # pools require a new deterministic sampler, not a claim of old deck parity.
    teacher=copy.deepcopy(retained).eval();teacher.requires_grad_(False)
    masked=MaskedAcoustic();mm=json.loads((a.masked/"manifest.json").read_text(encoding="utf8"))
    if mm["steps"]!=640 or mm["sourceManifestSha256"]!=DATA or mm["weightsSha256"]!=MASK or mm["checkpointSha256"]!=MASK_OPT:raise ValueError("Changed learned masked lineage")
    verify_state(a.masked/"weights.pt",MASK,a.masked/"checkpoint.pt",MASK_OPT,masked)
    lms=[]
    for l in LANGS:
        lm=NeuralLM(len(pieces.table[l]));w,o,_=LM[l]
        saved=verify_state(a.language/(l+"-weights.pt"),w,a.language/(l+"-checkpoint.pt"),o,lm)
        if saved["lang"]!=l or saved["subwordsSha256"]!=VOCAB or saved["sourceManifestSha256"]!=DATA:raise ValueError("Changed exact own language source")
        lm.requires_grad_(True);lms.append(lm)
    net=TransferJoint(retained,masked,lms)
    # Exact Adam moments retained in the existing groups; a new group is
    # appended for new fusion, CTC and sentence learning only.
    opt.add_param_group({"params":net.new_parameters(),"lr":.0004})
    # Only a successfully completed, immutable artifact from the exact
    # parent workflow is downloaded by the guarded CI job.
    pm=json.loads((a.parent/"manifest.json").read_text(encoding="utf8"))
    expected_parent={"step":START,"resumedAt":2368,"additionalSteps":512,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"trainingPhase":"expanded-human-stage2-actual-history-grounding-v1","baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"parentJointWeightsSha256":JOINT,"parentJointOptimizerSha256":JOINT_OPT,"parentJointStoreSha256":OLD_STORE,"firstAcquisitionReceiptSha256":FIRST_RECEIPT,"secondAcquisitionReceiptSha256":SECOND_RECEIPT,"maskedWeightsSha256":MASK,"maskedOptimizerSha256":MASK_OPT,"subwordsSha256":VOCAB,"languageWeightsSha256":{l:LM[l][0] for l in LANGS},"languageOptimizerSha256":{l:LM[l][1] for l in LANGS}}
    if any(pm.get(k)!=v for k,v in expected_parent.items()) or pm["weightsSha256"]!=PARENT_WEIGHT or pm["checkpointSha256"]!=PARENT_OPT or digest(a.parent/"weights.pt")!=PARENT_WEIGHT or digest(a.parent/"checkpoint.pt")!=PARENT_OPT or digest(a.parent/"subwords.json")!=VOCAB:raise ValueError("Changed exact completed 2880-step parent")
    for l in LANGS:
        if pm["distinctRows"][l+":new"]!=receipt2["stats"][l]["newRows"] or not math.isclose(pm["newDistinctUsedHours"][l],receipt2["stats"][l]["additionalAcquiredHours"],rel_tol=1e-10):raise ValueError("Parent has not trained all second increment")
    saved=torch.load(a.parent/"checkpoint.pt",map_location="cpu",weights_only=True)
    weights=torch.load(a.parent/"weights.pt",map_location="cpu",weights_only=True)
    if saved["step"]!=START or set(saved["model"])!=set(weights) or any(not torch.equal(v,saved["model"][k]) for k,v in weights.items()) or any(saved.get(k)!=v for k,v in expected_parent.items() if k not in ("resumedAt","additionalSteps")):raise ValueError("Changed exact parent optimizer identity")
    net.load_state_dict(weights,strict=True);opt.load_state_dict(saved["optimizer"]);torch.set_rng_state(saved["torchRng"])
    if any(not torch.equal(v,net.masked.state_dict()[k]) for k,v in torch.load(a.masked/"weights.pt",map_location="cpu",weights_only=True).items()):raise ValueError("Changed masked encoder")
    # Never alter the prior official validation features; enforce exact
    # recording, transcript and clean/telephone numerical hash identity.
    previous=json.loads((a.parent/"old-corpus-manifest.json").read_text(encoding="utf8"))
    def held(report):return [r for r in report["records"] if r["part"]=="validation"]
    if held(previous)!=held(old.report):raise ValueError("Changed retained evaluation feature payload")
    for n,reader,pin in (("old",old,"reconstructedOldStoreSha256"),("increment",first_store,"firstIncrementStoreSha256"),("second",new,"secondIncrementStoreSha256")):
        if digest(a.parent/(n+"-index.json"))!=pm[pin]:raise ValueError("Changed parent feature index")
        oldrows=json.loads((a.parent/(n+"-corpus-manifest.json")).read_text(encoding="utf8"))["records"]
        if oldrows!=reader.report["records"]:raise ValueError("Changed parent reconstructed feature identity")
    opt.param_groups[0]["lr"]=.00008;opt.param_groups[1]["lr"]=.00012;opt.param_groups[2]["lr"]=.00018
    teacher=copy.deepcopy(net.retained).eval();teacher.requires_grad_(False)
    initial=copy.deepcopy(net.state_dict())
    before=score(base,net,pieces,old.groups,True)
    if before!=pm["after"]:raise ValueError("Exact prior human evaluation did not reproduce")
    write(a.out/"before.json",before)
    for prefix,reader in (("old",old),("increment",first_store),("second",new),("third",third),("fourth",fourth)):
        for n in ("index.json","index.sha256","corpus-manifest.json"):
            (a.out/(prefix+"-"+n)).write_bytes((reader.root/n).read_bytes())
    (a.out/"subwords.json").write_bytes((a.joint/"subwords.json").read_bytes())
    (a.out/"first-acquisition-manifest.json").write_bytes((a.receipt/"manifest.json").read_bytes())
    (a.out/"second-acquisition-manifest.json").write_bytes((a.second_receipt/"manifest.json").read_bytes())
    (a.out/"third-acquisition-manifest.json").write_bytes((a.third_receipt/"manifest.json").read_bytes())
    (a.out/"third-source-manifest.json").write_bytes((a.third_receipt/"source-manifest.json").read_bytes())
    (a.out/"fourth-acquisition-manifest.json").write_bytes((a.fourth_receipt/"manifest.json").read_bytes())
    (a.out/"fourth-source-manifest.json").write_bytes((a.fourth_receipt/"source-manifest.json").read_bytes())
    pools={l+":"+p:reader.groups[(l,"train")] for l in LANGS for p,reader in (("old",old),("first",first_store),("new",new),("third",third),("fourth",fourth))}
    sizes={k:len(v) for k,v in pools.items()};STEPS=max(MIN_STEPS,128*math.ceil(max(sizes[l+":"+p] for l in LANGS for p in ("third","fourth"))/256))
    if STEPS>2048:raise ValueError("New corpus exceeds bounded training capacity; split explicitly")
    rng=np.random.default_rng(NEW_SEED);decks={k:[] for k in pools};used={k:set() for k in pools}
    lineage={"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"trainingPhase":"expanded-human-third-fourth-balanced-word-v1","fourthAcquisitionReceiptSha256":FOURTH,"fourthSourceManifestSha256":FOURTH_SOURCE,"fourthIncrementStoreSha256":digest(fourth.root/"index.json"),"numericProfileSha256":digest(a.profile),"thirdAcquisitionReceiptSha256":digest(a.third_receipt/"manifest.json"),"thirdSourceManifestSha256":digest(a.third_receipt/"source-manifest.json"),"thirdIncrementStoreSha256":digest(third.root/"index.json"),"parentExpandedWeightsSha256":pm["weightsSha256"],"parentExpandedOptimizerSha256":pm["checkpointSha256"],"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"parentJointWeightsSha256":JOINT,"parentJointOptimizerSha256":JOINT_OPT,"parentJointStoreSha256":OLD_STORE,"reconstructedOldStoreSha256":digest(old.root/"index.json"),"firstIncrementStoreSha256":digest(first_store.root/"index.json"),"secondIncrementStoreSha256":digest(new.root/"index.json"),"firstAcquisitionReceiptSha256":FIRST_RECEIPT,"secondAcquisitionReceiptSha256":SECOND_RECEIPT,"maskedWeightsSha256":MASK,"maskedOptimizerSha256":MASK_OPT,"languageWeightsSha256":{l:LM[l][0] for l in LANGS},"languageOptimizerSha256":{l:LM[l][1] for l in LANGS},"subwordsSha256":VOCAB}
    def save(step):
        path=a.out/"checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({**lineage,"step":step,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":decks,"seen":{k:sorted(v) for k,v in used.items()},"poolSizes":sizes},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path)})
    print("OA_PUBLIC_COMBINED_START "+json.dumps({**lineage,"sizes":sizes,"steps":STEPS,"originalHashDifferences":differences,"incrementHashDifferences":new.report["recomputedHashDifferences"]}),flush=True)
    losses=[];start=time.perf_counter();net.train();net.masked.eval();learning={"actualHistoryTokens":0,"oracleStops":0,"groundingPairs":0,"alignedWords":0,"alignedSubwords":0,"alignedSpaces":0,"balancedWordTargets":0,"trueStopTargets":0,"trueContinueTargets":0}
    for step in range(STEPS):
        loc=draw(rng,decks,used,sizes);rows=[pools[l+":"+p][i] for l,p,i in loc]
        loss,stats=improved(base,teacher,net,pieces,rows,step)
        for k in learning:learning[k]+=stats[k]
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite expanded sequence learning")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
        losses.append(float(loss.detach()))
        if (step+1)%128==0:
            save(START+step+1);print("OA_PUBLIC_COMBINED_STEP "+json.dumps({"step":START+step+1,"loss":np.mean(losses,0).tolist(),"distinct":{k:len(v) for k,v in used.items()},"learning":learning}),flush=True);losses=[]
    if any(learning[k]<=0 for k in learning):raise ValueError("Missing actual acoustic history learning")
    if any(len(used[l+":"+p])!=sizes[l+":"+p] for l in LANGS for p in ("third","fourth")):raise ValueError("Incomplete acquired recording coverage")
    if any(not torch.equal(v,net.state_dict()[k]) for k,v in initial.items() if k.startswith("masked.")) or any(p.grad is not None for p in base.parameters()) or digest(a.joint/"adapter-checkpoint.pt")!=JOINT_OPT:raise ValueError("Frozen lineage modified")
    if any(all(torch.equal(v,net.state_dict()[k]) for k,v in initial.items() if k.startswith(prefix)) for prefix in ("retained.","fuse.","sentences.0.","sentences.1.")):raise ValueError("Missing actual learned change")
    save(START+STEPS);w=a.out/"weights.pt";torch.save(net.state_dict(),w)
    after=score(base,net,pieces,old.groups,True)
    write(a.out/"after.json",after)
    newByPool={p:{l:sum(pools[l+":"+p][i][4]["seconds"] for i in used[l+":"+p])/3600 for l in LANGS} for p in ("third","fourth")}
    if any(not math.isclose(newByPool[p][l],r["stats"][l]["additionalAcquiredHours"],rel_tol=1e-10) for p,r in (("third",receipt3),("fourth",receipt4)) for l in LANGS):raise ValueError("Incomplete third/fourth increment actual hours")
    newhours={l:sum(newByPool[p][l] for p in newByPool) for l in LANGS}
    report={**lineage,"resumedAt":START,"step":START+STEPS,"additionalSteps":STEPS,"parameters":sum(p.numel() for p in net.parameters()),"trainableParameters":sum(p.numel() for p in net.parameters() if p.requires_grad),"weightsSha256":digest(w),"checkpointSha256":digest(a.out/"checkpoint.pt"),"newDistinctUsedHours":newhours,"newDistinctUsedHoursByIncrement":newByPool,"combinedDistinctUsedHours":{l:pm["combinedDistinctUsedHours"][l]+newhours[l] for l in LANGS},"thirdHashDifferences":third.report["recomputedHashDifferences"],"fourthHashDifferences":fourth.report["recomputedHashDifferences"],"distinctRows":{k:len(v) for k,v in used.items()},"originalHashDifferences":differences,"incrementHashDifferences":new.report["recomputedHashDifferences"],"learning":learning,"before":before,"after":after,"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Exact 2880-step weights and Adam moments restored, identical parent validation reproduced. All verified third and fourth originals used in distinct-hour accounting; exact 2880-step lineage retained after human Spanish termination regression in 3648-step experiment. Train-only equal-word acoustic alignment and balanced actual EOS/continue likelihood, original held feature hashes and parent evaluation unchanged. No held training, official test or operational authority."}
    write(a.out/"manifest.json",report);print("OA_PUBLIC_COMBINED_RESULT "+json.dumps(report),flush=True)
if __name__=="__main__":main()
