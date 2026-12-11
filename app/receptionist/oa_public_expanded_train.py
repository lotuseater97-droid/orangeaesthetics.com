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
from oa_public_expanded_data import reconstruct,RECEIPT
from oa_public_expanded_model import TransferJoint,SentenceHead,MaskedAcoustic,NeuralLM,objective,score
from oa_public_lm_frozen_compare import JOINT,JOINT_OPT,VOCAB,LM,DATA,verify_state
from oa_human_asr_train import batch,full_logp
from oa_sequence import canonical_hash
OLD_STORE="6c4c6851d4ad4a70643aeb80c39b93431455ba61af1b76ef2fb0e9cb05c1090c"
OLD_CORPUS="aaf566ffa231bfe1ac77f8c18e73a41870a7583c400a741981695279181afd18"
MASK="e9632d5d9c82d7b79f1afb761f2751421f2500fc7a1af472ef40ec2e7fbb91df"
MASK_OPT="4e81ecd0b9558e9e2c3cd919317b33ad20ed66fdb479b7b3e8a0ba61925d93e2"
START=1856
STEPS=512
NEW_SEED=20261335

def draw(rng,decks,used,sizes):
    loc=[]
    for lang in LANGS:
        for pool,amount in (("new",3 if lang=="en" else 1),("old",1 if lang=="en" else 3)):
            k=lang+":"+pool
            for _ in range(amount):
                if not decks[k]:decks[k]=rng.permutation(sizes[k]).tolist()
                i=decks[k].pop();used[k].add(i);loc.append((lang,pool,i))
    return loc

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","guided","sources","cache","store","pilot","joint","masked","language","receipt","increment_store","out","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    base,bm=load_base(a.prior)
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"))
    if digest(a.pilot/"adapter-weights.pt")!=PILOT_WEIGHT or digest(a.pilot/"adapter-checkpoint.pt")!=PILOT_CHECKPOINT or digest(a.pilot/"corpus-manifest.json")!=PILOT_CORPUS:raise ValueError("Changed exact pilot")
    if digest(a.joint/"joint-weights.pt")!=JOINT or digest(a.joint/"adapter-checkpoint.pt")!=JOINT_OPT or digest(a.joint/"subwords.json")!=VOCAB or digest(a.joint/"index.json")!=OLD_STORE or digest(a.joint/"corpus-manifest.json")!=OLD_CORPUS:raise ValueError("Changed exact retained joint")
    jm=json.loads((a.joint/"manifest.json").read_text(encoding="utf8"))
    if jm["step"]!=START or jm["canExecute"] is not False or jm["testReserved"] is not True or jm["jointWeightsSha256"]!=JOINT or jm["adapterCheckpointSha256"]!=JOINT_OPT or jm["storeIndexSha256"]!=OLD_STORE:raise ValueError("Changed retained joint manifest")
    old=build_selected(a.pilot,a.sources,a.cache,a.store,bm["tokens"],blocked)
    orig=json.loads((a.pilot/"corpus-manifest.json").read_text(encoding="utf8"))
    differences=verify_derived_report(old.report,orig)
    new,receipt=reconstruct(a.receipt,a.sources,a.cache,a.increment_store,old,bm["tokens"],blocked)
    a.out.mkdir(parents=True,exist_ok=False)
    pieces=Pieces(json.loads((a.joint/"subwords.json").read_text(encoding="utf8")))
    adapter=Adapter(len(bm["tokens"]));retained=Joint(adapter,pieces)
    opt=torch.optim.AdamW(adapter.parameters(),lr=.00020,weight_decay=.001)
    opt.add_param_group({"params":retained.new_parameters(),"lr":.00035})
    expected={"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"corpusManifestSha256":OLD_CORPUS,"alphabet":ALPHABET,"tokens":bm["tokens"],"pilotCorpusManifestSha256":PILOT_CORPUS,"initialPilotWeightsSha256":PILOT_WEIGHT,"initialPilotCheckpointSha256":PILOT_CHECKPOINT,"subwordsSha256":VOCAB,"storeIndexSha256":OLD_STORE,"trainingPhase":"joint-grapheme-subword-raw-residual-v1"}
    old_sizes={l:len(old.groups[(l,"train")]) for l in LANGS}
    first,oldrng,olddecks,oldseen=restore(a.joint/"adapter-checkpoint.pt",retained,opt,expected,old_sizes,SEED,START,OLD_STORE)
    if first!=START:raise ValueError("Changed resume step")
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
    opt.param_groups[0]["lr"]=.00015;opt.param_groups[1]["lr"]=.00020
    initial=copy.deepcopy(net.state_dict())
    # Initial old CTC outputs must survive the zero-init transfer residual.
    with torch.no_grad():
        rr=[old.groups[(l,"train")][0] for l in LANGS];f,n0,l=batch(rr);x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
        oldz=teacher(f,n0,l,x,v,lp);newz=net(f,n0,l,x,v,lp)
        if not torch.allclose(oldz[0],newz[0],atol=2e-6,rtol=1e-6) or not torch.equal(oldz[1],newz[1]) or any(not torch.allclose(a,b,atol=2e-6,rtol=1e-6) for a,b in zip(oldz[2],newz[2])):raise ValueError("Transfer initial CTC parity failed")
    before=score(base,teacher,pieces,old.groups,False)
    write(a.out/"before.json",before)
    for prefix,reader in (("old",old),("increment",new)):
        for n in ("index.json","index.sha256","corpus-manifest.json"):
            (a.out/(prefix+"-"+n)).write_bytes((reader.root/n).read_bytes())
    (a.out/"subwords.json").write_bytes((a.joint/"subwords.json").read_bytes())
    (a.out/"acquisition-manifest.json").write_bytes((a.receipt/"manifest.json").read_bytes())
    pools={l+":"+p:reader.groups[(l,"train")] for l in LANGS for p,reader in (("old",old),("new",new))}
    sizes={k:len(v) for k,v in pools.items()};rng=np.random.default_rng(NEW_SEED);decks={k:[] for k in pools};used={k:set() for k in pools}
    lineage={"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"trainingPhase":"expanded-masked-transfer-sequence-v1","baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"parentJointWeightsSha256":JOINT,"parentJointOptimizerSha256":JOINT_OPT,"parentJointStoreSha256":OLD_STORE,"reconstructedOldStoreSha256":digest(old.root/"index.json"),"incrementStoreSha256":digest(new.root/"index.json"),"acquisitionReceiptSha256":RECEIPT,"maskedWeightsSha256":MASK,"maskedOptimizerSha256":MASK_OPT,"languageWeightsSha256":{l:LM[l][0] for l in LANGS},"languageOptimizerSha256":{l:LM[l][1] for l in LANGS},"subwordsSha256":VOCAB}
    def save(step):
        path=a.out/"checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({**lineage,"step":step,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":decks,"seen":{k:sorted(v) for k,v in used.items()},"poolSizes":sizes},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path)})
    print("OA_PUBLIC_EXPANDED_START "+json.dumps({**lineage,"sizes":sizes,"steps":STEPS,"originalHashDifferences":differences,"incrementHashDifferences":new.report["recomputedHashDifferences"]}),flush=True)
    losses=[];start=time.perf_counter();net.train();net.masked.eval()
    for step in range(STEPS):
        loc=draw(rng,decks,used,sizes);rows=[pools[l+":"+p][i] for l,p,i in loc]
        loss,parts=objective(base,teacher,net,pieces,rows,phone=step%3==0,masked=step%3==1)
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite expanded sequence learning")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
        losses.append([float(t.detach()) for t in (loss,*parts)])
        if (step+1)%128==0:
            save(START+step+1);print("OA_PUBLIC_EXPANDED_STEP "+json.dumps({"step":START+step+1,"loss":np.mean(losses,0).tolist(),"distinct":{k:len(v) for k,v in used.items()}}),flush=True);losses=[]
    if any(len(used[l+":new"])!=sizes[l+":new"] for l in LANGS):raise ValueError("Incomplete acquired recording coverage")
    if any(not torch.equal(v,net.state_dict()[k]) for k,v in initial.items() if k.startswith("masked.")) or any(p.grad is not None for p in base.parameters()) or digest(a.joint/"adapter-checkpoint.pt")!=JOINT_OPT:raise ValueError("Frozen lineage modified")
    if any(all(torch.equal(v,net.state_dict()[k]) for k,v in initial.items() if k.startswith(prefix)) for prefix in ("retained.","fuse.","sentences.0.","sentences.1.")):raise ValueError("Missing actual learned change")
    save(START+STEPS);w=a.out/"weights.pt";torch.save(net.state_dict(),w)
    after=score(base,net,pieces,old.groups,True)
    write(a.out/"after.json",after)
    newhours={l:sum(pools[l+":new"][i][4]["seconds"] for i in used[l+":new"])/3600 for l in LANGS}
    report={**lineage,"resumedAt":START,"step":START+STEPS,"additionalSteps":STEPS,"parameters":sum(p.numel() for p in net.parameters()),"trainableParameters":sum(p.numel() for p in net.parameters() if p.requires_grad),"weightsSha256":digest(w),"checkpointSha256":digest(a.out/"checkpoint.pt"),"newDistinctUsedHours":newhours,"combinedDistinctUsedHours":{l:orig["selected"][l+":train"]["hours"]+newhours[l] for l in LANGS},"distinctRows":{k:len(v) for k,v in used.items()},"originalHashDifferences":differences,"incrementHashDifferences":new.report["recomputedHashDifferences"],"before":before,"after":after,"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Exact retained joint Adam moments restored; expanded deterministic sampling is new. Own frozen masked feature encoder and warm-started own LM acoustic sequence heads. New train rows all used, prior fixed validation; no held tuning, official test, runtime authority or promotion. Feature payloads reconstructed from retained receipts, not archived in full."}
    write(a.out/"manifest.json",report);print("OA_PUBLIC_EXPANDED_RESULT "+json.dumps(report),flush=True)
if __name__=="__main__":main()
