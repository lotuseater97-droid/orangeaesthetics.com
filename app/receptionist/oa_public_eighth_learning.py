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
from oa_public_eighth_objective import objective as improved
from oa_public_increment78_data import reconstruct_78,verify_receipt as verify_78,PINS,NAMES
from oa_public_increment6_data import reconstruct_sixth,verify_receipt as verify_sixth,SIXTH
from oa_public_next_reuse import reusable,reopen,choose_parent
from oa_public_increment5_data import reconstruct_fifth,verify_receipt as verify_fifth
from oa_public_expanded_data import verify_receipt as verify_first
from oa_public_second_data import verify_receipt as verify_second
from oa_public_increment3_data import verify_receipt as verify_third
from oa_public_increment4_data import verify_receipt as verify_fourth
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
NEW_SEED=20262038
PARENT_WEIGHT="5d0c5b9dd66d44932286de224231ca3cde8ecd2cfa9257bbd751b91ff1c595d3"
PARENT_OPT="ccfae790161a8b420fab685ffa30e0fc5aa2b2cda58d7f453ffb15ee31201cb3"

def draw(rng,decks,used,sizes):
    loc=[]
    for lang in LANGS:
        additions=(("seventh",2),("eighth",2)) if lang=="en" else ()
        for pool,amount in additions+(("sixth",2),("fifth",2),("third",1),("fourth",1),("new",1),("first",1),("old",1)):
            k=lang+":"+pool
            for _ in range(amount):
                if not decks[k]:decks[k]=rng.permutation(sizes[k]).tolist()
                i=decks[k].pop();used[k].add(i);loc.append((lang,pool,i))
    return loc

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","guided","sources","cache","store","pilot","joint","masked","language","receipt","increment_store","second_receipt","second_store","third_receipt","third_store","fourth_receipt","fourth_store","fifth_store","sixth_en_store","sixth_es_store","seventh_store","eighth_store","dependencies","parent","out","profile","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--resume_sha");p.add_argument("--phase_steps",type=int,default=512)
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
    deps=json.loads((a.dependencies/"proof.json").read_text())
    expected_runs={"combined":48847184424,"clinic":48847467058,"fifth":48847309004,"next":48852375937,"fifthClinic":48911107875,"lexical":48911186080,"lexicalClinic":48923123428,"sixthEn":48911107810,"sixthEs":48911107810,"sixthLearning":48936165803,"eighthEnglish":48936615321,"sixthIndependent":48946293764}
    for k,rid in expected_runs.items():
        pr=deps[k]
        if pr["run"]!=rid or any(digest(a.dependencies/k/name)!=h for name,h in pr["files"].items()):raise ValueError("Changed verified dependency "+k)
    combined=a.dependencies/"combined";cm=json.loads((combined/"manifest.json").read_text())
    nxt=a.dependencies/"next";nm=json.loads((nxt/"manifest.json").read_text())
    nc=json.loads((a.dependencies/"fifthClinic"/"comparison.json").read_text())
    N="6db3e0bdca34737be63ae0c7b6392f6161f06298e6abb8818aa2044d2e103453";O="8518c7c74a07bc7d539f445636e9146a86dbfbaae857259452ab7e8b26f9f299"
    if nm["step"]!=4928 or nm["resumedAt"]!=3904 or nm["weightsSha256"]!=N or nm["checkpointSha256"]!=O or digest(nxt/"weights.pt")!=N or digest(nxt/"checkpoint.pt")!=O or digest(nxt/"subwords.json")!=VOCAB or nm["parentExpandedWeightsSha256"]!=cm["weightsSha256"] or nm["parentExpandedOptimizerSha256"]!=cm["checkpointSha256"] or nm["before"]!=cm["after"] or nm["canExecute"] is not False or nm["promotionAllowed"] is not False or nm["testReserved"] is not True or nc["secondWeightsSha256"]!=cm["weightsSha256"] or nc["wordWeightsSha256"]!=N or nc["wordCheckpointSha256"]!=O or nc["humanBefore"]!=cm["after"] or nc["humanAfter"]!=nm["after"] or nc["recordings"]!=132 or nc["decoderRows"]!=1056 or nc["heldTraining"] is not False:raise ValueError("Changed fifth diagnostic lineage")
    lex=a.dependencies/"lexical";lm=json.loads((lex/"manifest.json").read_text())
    lc=json.loads((a.dependencies/"lexicalClinic"/"comparison.json").read_text())
    L="a10dd0fb585c361a4a3a0c4acedf8e0522aae45bf157a85c16458ea75aafef07";LO="b19907248af49c8467424317200fcbe1a67f1a05d8e8e63025033e131d9742c6"
    if lm["step"]!=4928 or lm["resumedAt"]!=3904 or lm["weightsSha256"]!=L or lm["checkpointSha256"]!=LO or digest(lex/"weights.pt")!=L or digest(lex/"checkpoint.pt")!=LO or digest(lex/"subwords.json")!=VOCAB or lm["parentExpandedWeightsSha256"]!=cm["weightsSha256"] or lm["parentExpandedOptimizerSha256"]!=cm["checkpointSha256"] or lm["before"]!=cm["after"] or lm["canExecute"] is not False or lm["promotionAllowed"] is not False or lm["testReserved"] is not True or lc["secondWeightsSha256"]!=cm["weightsSha256"] or lc["wordWeightsSha256"]!=N or lc["lexicalWeightsSha256"]!=L or lc["lexicalCheckpointSha256"]!=LO or lc["humanBefore"]!=cm["after"] or lc["humanAfter"]!=nm["after"] or lc["lexicalHuman"]!=lm["after"] or lc["recordings"]!=132 or lc["decoderRows"]!=1584 or lc["heldTraining"] is not False:raise ValueError("Changed lexical diagnostic lineage")
    clinic=json.loads((a.dependencies/"clinic"/"comparison.json").read_text()) if (a.dependencies/"clinic"/"comparison.json").exists() else None
    if clinic is None:
        matches=list((a.dependencies/"clinic").glob("*.json"))
        reports=[json.loads(p.read_text()) for p in matches]
        found=[r for r in reports if isinstance(r,dict) and "groups" in r and r.get("recordings")==132]
        if len(found)!=1:raise ValueError("Missing unique clinic comparison")
        clinic=found[0]
    if cm.get("trainingPhase")!="expanded-human-third-fourth-balanced-word-v1" or cm.get("canExecute") is not False or cm.get("promotionAllowed") is not False or cm.get("testReserved") is not True or cm["parentExpandedWeightsSha256"]!=PARENT_WEIGHT or cm["parentExpandedOptimizerSha256"]!=PARENT_OPT or cm["thirdAcquisitionReceiptSha256"]!=THIRD or cm["fourthAcquisitionReceiptSha256"]!=FOURTH or cm["subwordsSha256"]!=VOCAB or cm["before"]!=pm["after"] or cm["step"]!=2880+cm["additionalSteps"] or digest(combined/"weights.pt")!=cm["weightsSha256"] or digest(combined/"checkpoint.pt")!=cm["checkpointSha256"] or clinic["wordWeightsSha256"]!=cm["weightsSha256"] or clinic["wordCheckpointSha256"]!=cm["checkpointSha256"] or clinic["secondWeightsSha256"]!=PARENT_WEIGHT or clinic["recordings"]!=132 or clinic["decoderRows"]!=1056 or clinic["heldTraining"] is not False:raise ValueError("Changed combined and independent comparison lineage")
    for p,l,h,n in (("third","en",4.999748628472221,1459),("third","es",3.978908697916664,962),("fourth","en",4.999787447916675,1475),("fourth","es",4.9997559895833374,1223)):
        if cm["distinctRows"][l+":"+p]!=n or not math.isclose(cm["newDistinctUsedHoursByIncrement"][p][l],h,rel_tol=1e-10):raise ValueError("Incomplete combined training")
    old=reusable(a.store,bm["tokens"],combined,"old",OLD_STORE,lambda:build_selected(a.pilot,a.sources,a.cache,a.store,bm["tokens"],blocked))
    orig=json.loads((a.pilot/"corpus-manifest.json").read_text())
    differences=verify_derived_report(old.report,orig)
    receipt=verify_first(a.receipt,old,bm["tokens"],blocked)
    # Prior receipt helpers return tuples; independently pinned exact index and
    # original parent record comparisons remain mandatory.
    first_store=reusable(a.increment_store,bm["tokens"],combined,"increment",cm["firstIncrementStoreSha256"],lambda:reconstruct(a.receipt,a.sources,a.cache,a.increment_store,old,bm["tokens"],blocked)[0])
    new=reusable(a.second_store,bm["tokens"],combined,"second",cm["secondIncrementStoreSha256"],lambda:reconstruct_second(a.second_receipt,a.cache,a.second_store,old,bm["tokens"],blocked)[0])
    receipt2=json.loads((a.second_receipt/"manifest.json").read_text());verify_second(a.second_receipt,old,bm["tokens"],blocked)
    if digest(a.third_receipt/"manifest.json")!=THIRD or digest(a.third_receipt/"source-manifest.json")!=THIRD_SOURCE:raise ValueError("Changed exact third receipt")
    receipt3,*_=verify_third(a.third_receipt,old,bm["tokens"],blocked)
    receipt4,*_=verify_fourth(a.fourth_receipt,old,bm["tokens"],blocked)
    third=reusable(a.third_store,bm["tokens"],combined,"third",cm["thirdIncrementStoreSha256"],lambda:reconstruct_third(a.third_receipt,a.cache,a.third_store,old,bm["tokens"],blocked)[0])
    fourth=reusable(a.fourth_store,bm["tokens"],combined,"fourth",cm["fourthIncrementStoreSha256"],lambda:reconstruct_fourth(a.fourth_receipt,a.cache,a.fourth_store,old,bm["tokens"],blocked)[0])
    fifth_receipt=a.dependencies/"fifth"
    receipt5,*_=verify_fifth(fifth_receipt,old,bm["tokens"],blocked)
    resumed=None
    if a.resume_sha:
        if digest(a.out/"checkpoint.pt")!=a.resume_sha:raise ValueError("Changed local resume checkpoint")
        resumed=torch.load(a.out/"checkpoint.pt",map_location="cpu",weights_only=True)
        if resumed.get("fifthAcquisitionReceiptSha256")!=digest(fifth_receipt/"manifest.json"):raise ValueError("Changed fifth receipt in resume")
        idx=json.loads((a.out/"fifth-index.json").read_text())
        if digest(a.out/"fifth-index.json")!=resumed["fifthIncrementStoreSha256"]:raise ValueError("Changed fifth retained index")
        fifth=reopen(a.fifth_store,bm["tokens"],resumed["fifthIncrementStoreSha256"],idx["identity"])
    else:
        fifth=reusable(a.fifth_store,bm["tokens"],nxt,"fifth",nm["fifthIncrementStoreSha256"],lambda:reconstruct_fifth(fifth_receipt,a.cache,a.fifth_store,old,bm["tokens"],blocked)[0])
        a.out.mkdir(parents=True,exist_ok=False)
    sixth_roots={"en":a.dependencies/"sixthEn","es":a.dependencies/"sixthEs"}
    sixth={};receipts6={}
    for lang,root in sixth_roots.items():
        receipt6,*_=verify_sixth(root,old,bm["tokens"],blocked,lang);receipts6[lang]=receipt6
        dest=getattr(a,"sixth_"+lang+"_store")
        if resumed is None:sixth[lang],_=reconstruct_sixth(root,a.cache,dest,old,bm["tokens"],blocked,lang)
        else:
            pin=resumed["sixthStoreSha256"][lang];idx=json.loads((a.out/("sixth-"+lang+"-index.json")).read_text())
            if digest(a.out/("sixth-"+lang+"-index.json"))!=pin:raise ValueError("Changed sixth index")
            sixth[lang]=reopen(dest,bm["tokens"],pin,idx["identity"])
        if len(sixth[lang].groups[(lang,"train")])!=receipt6["stats"][lang]["newRows"]:raise ValueError("Incomplete sixth store")
    if {r["pcmSha256"] for r in receipts6["en"]["records"]}&{r["pcmSha256"] for r in receipts6["es"]["records"]}:raise ValueError("Cross-language PCM overlap")
    extra_root=a.dependencies/"eighthEnglish";extra={};extra_receipts={}
    for inc,label in ((7,"seventh"),(8,"eighth")):
        rr,*_=verify_78(extra_root,old,bm["tokens"],blocked,inc);extra_receipts[label]=rr
        dest=getattr(a,label+"_store")
        if resumed is None:extra[label],_=reconstruct_78(extra_root,a.cache,dest,old,bm["tokens"],blocked,inc)
        else:
            pin=resumed["extraStoreSha256"][label];idx=json.loads((a.out/(label+"-index.json")).read_text())
            if digest(a.out/(label+"-index.json"))!=pin:raise ValueError("Changed extra index")
            extra[label]=reopen(dest,bm["tokens"],pin,idx["identity"])
        if len(extra[label].groups[("en","train")])!=rr["stats"]["en"]["newRows"]:raise ValueError("Incomplete extra store")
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
        language_model=NeuralLM(len(pieces.table[l]));w,o,_=LM[l]
        saved=verify_state(a.language/(l+"-weights.pt"),w,a.language/(l+"-checkpoint.pt"),o,language_model)
        if saved["lang"]!=l or saved["subwordsSha256"]!=VOCAB or saved["sourceManifestSha256"]!=DATA:raise ValueError("Changed exact own language source")
        language_model.requires_grad_(True);lms.append(language_model)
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
    use_combined,selection=choose_parent(pm,cm,clinic)
    chosen=pm
    start_step=START
    if use_combined:
        cs=torch.load(combined/"checkpoint.pt",map_location="cpu",weights_only=True);cw=torch.load(combined/"weights.pt",map_location="cpu",weights_only=True)
        if cs["step"]!=cm["step"] or set(cw)!=set(cs["model"]) or any(not torch.equal(v,cs["model"][k]) for k,v in cw.items()):raise ValueError("Changed combined optimizer")
        net.load_state_dict(cw,strict=True);opt.load_state_dict(cs["optimizer"]);torch.set_rng_state(cs["torchRng"])
        chosen=cm;start_step=cm["step"]
    if not use_combined:raise ValueError("Expected exact accepted 3904-step research anchor")
    # Independently reproduce BOTH human scores on the exact retained store.
    if score(base,net,pieces,old.groups,True)!=cm["after"]:raise ValueError("Changed 3904 human score")
    ns=torch.load(nxt/"checkpoint.pt",map_location="cpu",weights_only=True);nw=torch.load(nxt/"weights.pt",map_location="cpu",weights_only=True)
    if ns["step"]!=4928 or set(nw)!=set(ns["model"]) or any(not torch.equal(x,ns["model"][k]) for k,x in nw.items()):raise ValueError("Changed 4928 optimizer identity")
    alternative=copy.deepcopy(net);alternative.load_state_dict(nw,strict=True)
    if score(base,alternative,pieces,old.groups,True)!=nm["after"]:raise ValueError("Changed 4928 human score")
    del alternative
    # Predeclared nonregression across each language's human and clinic AR word
    # errors and natural termination. These development metrics never authorize runtime.
    select={}
    for lang in LANGS:
        def human(m):return [sum(m["after"][lang+":"+k]["sentenceAR"][s] for k in ("clean","telephone")) for s in ("wordEdits","unfinished")]
        def clinical(name):
            rows=[v for k,v in nc["groups"].items() if k.startswith(lang+":") and k.endswith(":"+name+":sentenceAR")]
            if len(rows)!=2:raise ValueError("Missing clinic cohorts")
            return [sum(v[s] for v in rows) for s in ("wordEdits","unfinished")]
        b=human(cm)+clinical("combined3904");a2=human(nm)+clinical("fifth4928")
        select[lang]={"before":b,"after":a2,"pass":all(y<=x for x,y in zip(b,a2))}
    lw=torch.load(lex/"weights.pt",map_location="cpu",weights_only=True);ls=torch.load(lex/"checkpoint.pt",map_location="cpu",weights_only=True)
    if ls["step"]!=4928 or set(lw)!=set(ls["model"]) or any(not torch.equal(x,ls["model"][k]) for k,x in lw.items()):raise ValueError("Changed lexical optimizer identity")
    alternative=copy.deepcopy(net);alternative.load_state_dict(lw,strict=True)
    if score(base,alternative,pieces,old.groups,True)!=lm["after"]:raise ValueError("Changed lexical human score")
    del alternative
    # Same strict per-language nonregression against 3904, both completed alternatives.
    lexselect={}
    for lang in LANGS:
        def human(m):return [sum(m["after"][lang+":"+k]["sentenceAR"][s] for k in ("clean","telephone")) for s in ("wordEdits","unfinished")]
        def clinical(name):
            rows=[v for k,v in lc["groups"].items() if k.startswith(lang+":") and k.endswith(":"+name+":sentenceAR")]
            if len(rows)!=2:raise ValueError("Missing lexical clinic cohorts")
            return [sum(v[s] for v in rows) for s in ("wordEdits","unfinished")]
        b=human(cm)+clinical("combined3904");a2=human(lm)+clinical("lexical4928")
        lexselect[lang]={"before":b,"after":a2,"pass":all(y<=x for x,y in zip(b,a2))}
    use_lex=all(x["pass"] for x in lexselect.values())
    use_fifth=all(x["pass"] for x in select.values())
    if use_fifth:
        net.load_state_dict(nw,strict=True);opt.load_state_dict(ns["optimizer"]);torch.set_rng_state(ns["torchRng"]);chosen=nm;start_step=4928
    if use_lex and not use_fifth:
        net.load_state_dict(lw,strict=True);opt.load_state_dict(ls["optimizer"]);torch.set_rng_state(ls["torchRng"]);chosen=lm;start_step=4928
    sixroot=a.dependencies/"sixthLearning";sixm=json.loads((sixroot/"manifest.json").read_text())
    sixc=json.loads((a.dependencies/"sixthIndependent"/"comparison.json").read_text())
    if sixm["trainingPhase"]!="expanded-human-sixth-acoustic-boundary-v1" or sixm["canExecute"] is not False or sixm["promotionAllowed"] is not False or sixm["testReserved"] is not True or sixm["sixthReceiptSha256"]!={l:SIXTH[l][0] for l in LANGS} or sixm["parentExpandedWeightsSha256"]!=chosen["weightsSha256"] or sixm["parentExpandedOptimizerSha256"]!=chosen["checkpointSha256"] or sixc["sixthWeightsSha256"]!=sixm["weightsSha256"] or sixc["sixthCheckpointSha256"]!=sixm["checkpointSha256"] or sixc["sixthDependencyZipSha256"]!=deps["sixthLearning"]["zipSha256"] or sixc["recordings"]!=132 or sixc["decoderRows"]!=2112 or sixc["heldTraining"] is not False:raise ValueError("Changed independently evaluated sixth candidate")
    parent_name="fifth4928" if use_fifth else "lexical4928" if use_lex else "combined3904"
    if sixc["independentHuman"][parent_name]!=chosen["after"] or sixc["independentHuman"]["sixth"]!=sixm["after"] or sixm["before"]!=chosen["after"] or digest(sixroot/"old-index.json")!=OLD_STORE or digest(sixroot/"weights.pt")!=sixm["weightsSha256"] or digest(sixroot/"checkpoint.pt")!=sixm["checkpointSha256"] or sixm["sixthStoreSha256"]!={l:digest(sixth[l].root/"index.json") for l in LANGS}:raise ValueError("Changed sixth exact data/evaluation")
    six_weights=torch.load(sixroot/"weights.pt",map_location="cpu",weights_only=True);six_saved=torch.load(sixroot/"checkpoint.pt",map_location="cpu",weights_only=True)
    if six_saved["step"]!=sixm["step"] or set(six_weights)!=set(six_saved["model"]) or any(not torch.equal(x,six_saved["model"][k]) for k,x in six_weights.items()):raise ValueError("Changed sixth optimizer")
    sixgate={}
    for lang in LANGS:
        def human(m):return [sum(m["after"][lang+":"+k]["sentenceAR"][s] for k in ("clean","telephone")) for s in ("wordEdits","unfinished")]
        def clinical(name):
            rows=[v for k,v in sixc["groups"].items() if k.startswith(lang+":") and k.endswith(":"+name+":sentenceAR")]
            if len(rows)!=2:raise ValueError("Missing independent sixth cohorts")
            return [sum(v[s] for v in rows) for s in ("wordEdits","unfinished")]
        oldscore=human(chosen)+clinical(parent_name);newscore=human(sixm)+clinical("sixth")
        sixgate[lang]={"before":oldscore,"after":newscore,"pass":all(y<=x for x,y in zip(oldscore,newscore))}
    use_sixth=all(x["pass"] for x in sixgate.values())
    if use_sixth:
        net.load_state_dict(six_weights,strict=True);opt.load_state_dict(six_saved["optimizer"]);torch.set_rng_state(six_saved["torchRng"]);chosen=sixm;start_step=sixm["step"]
    del six_weights,six_saved
    write(a.out/"parent-selection.json",{"chosenStep":start_step,"chosenWeights":chosen["weightsSha256"],"fifth":use_fifth,"lexical":use_lex and not use_fifth,"sixth":use_sixth,"criteria":select,"lexicalCriteria":lexselect,"sixthCriteria":sixgate,"promotionAllowed":False})
    anchor=copy.deepcopy(net).eval();anchor.requires_grad_(False)
    opt.param_groups[0]["lr"]=.00004;opt.param_groups[1]["lr"]=.00006;opt.param_groups[2]["lr"]=.00010
    teacher=copy.deepcopy(net.retained).eval();teacher.requires_grad_(False)
    initial=copy.deepcopy(net.state_dict())
    before=score(base,net,pieces,old.groups,True)
    if before!=chosen["after"]:raise ValueError("Exact prior human evaluation did not reproduce")
    write(a.out/"before.json",before)
    for prefix,reader in (("old",old),("increment",first_store),("second",new),("third",third),("fourth",fourth),("fifth",fifth)):
        for n in ("index.json","index.sha256","corpus-manifest.json"):
            (a.out/(prefix+"-"+n)).write_bytes((reader.root/n).read_bytes())
    (a.out/"subwords.json").write_bytes((a.joint/"subwords.json").read_bytes())
    (a.out/"first-acquisition-manifest.json").write_bytes((a.receipt/"manifest.json").read_bytes())
    (a.out/"second-acquisition-manifest.json").write_bytes((a.second_receipt/"manifest.json").read_bytes())
    (a.out/"third-acquisition-manifest.json").write_bytes((a.third_receipt/"manifest.json").read_bytes())
    (a.out/"third-source-manifest.json").write_bytes((a.third_receipt/"source-manifest.json").read_bytes())
    (a.out/"fourth-acquisition-manifest.json").write_bytes((a.fourth_receipt/"manifest.json").read_bytes())
    (a.out/"fourth-source-manifest.json").write_bytes((a.fourth_receipt/"source-manifest.json").read_bytes())
    (a.out/"fifth-acquisition-manifest.json").write_bytes((fifth_receipt/"manifest.json").read_bytes())
    (a.out/"fifth-source-manifest.json").write_bytes((fifth_receipt/"source-manifest.json").read_bytes())
    for lang,reader in sixth.items():
        for n in ("index.json","index.sha256","corpus-manifest.json"):
            (a.out/("sixth-"+lang+"-"+n)).write_bytes((reader.root/n).read_bytes())
        for n in ("manifest.json","source-manifest.json"):
            (a.out/("sixth-"+lang+"-acquisition-"+n)).write_bytes((sixth_roots[lang]/n).read_bytes())
    for label,reader in extra.items():
        inc=7 if label=="seventh" else 8
        for n in ("index.json","index.sha256","corpus-manifest.json"):(a.out/(label+"-"+n)).write_bytes((reader.root/n).read_bytes())
        for n,src in zip(("manifest.json","source-manifest.json"),NAMES[inc]):(a.out/(label+"-acquisition-"+n)).write_bytes((extra_root/src).read_bytes())
    pools={l+":"+p:reader.groups[(l,"train")] for l in LANGS for p,reader in (("old",old),("first",first_store),("new",new),("third",third),("fourth",fourth),("fifth",fifth))}

    pools.update({l+":sixth":sixth[l].groups[(l,"train")] for l in LANGS})
    pools.update({"en:"+label:reader.groups[("en","train")] for label,reader in extra.items()})
    sizes={k:len(v) for k,v in pools.items()};required=[l+":"+p for l in LANGS for p in ("third","fourth","fifth","sixth")]+["en:seventh","en:eighth"]
    STEPS=max(MIN_STEPS,128*math.ceil(max(sizes[k]/(1 if k.split(":")[1] in ("third","fourth") else 2) for k in required)/128))
    if STEPS>2048:raise ValueError("New corpus exceeds bounded training capacity; split explicitly")
    rng=np.random.default_rng(NEW_SEED);decks={k:[] for k in pools};used={k:set() for k in pools}
    lineage={"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"trainingPhase":"expanded-human-seventh-eighth-direct-acoustic-v1","sixthIndependentComparisonSha256":digest(a.dependencies/"sixthIndependent"/"comparison.json"),"extraReceiptSha256":{str(i):PINS[i][0] for i in (7,8)},"extraSourceSha256":{str(i):PINS[i][1] for i in (7,8)},"extraStoreSha256":{l:digest(reader.root/"index.json") for l,reader in extra.items()},"lexicalComparisonSha256":digest(a.dependencies/"lexicalClinic"/"comparison.json"),"sixthReceiptSha256":{l:SIXTH[l][0] for l in LANGS},"sixthSourceSha256":{l:SIXTH[l][1] for l in LANGS},"sixthStoreSha256":{l:digest(sixth[l].root/"index.json") for l in LANGS},"fifthComparisonSha256":digest(a.dependencies/"fifthClinic"/"comparison.json"),"fifthAcquisitionReceiptSha256":digest(fifth_receipt/"manifest.json"),"fifthSourceManifestSha256":digest(fifth_receipt/"source-manifest.json"),"fifthIncrementStoreSha256":digest(fifth.root/"index.json"),"parentSelectionSha256":digest(a.out/"parent-selection.json"),"fourthAcquisitionReceiptSha256":FOURTH,"fourthSourceManifestSha256":FOURTH_SOURCE,"fourthIncrementStoreSha256":digest(fourth.root/"index.json"),"numericProfileSha256":digest(a.profile),"thirdAcquisitionReceiptSha256":digest(a.third_receipt/"manifest.json"),"thirdSourceManifestSha256":digest(a.third_receipt/"source-manifest.json"),"thirdIncrementStoreSha256":digest(third.root/"index.json"),"parentExpandedWeightsSha256":chosen["weightsSha256"],"parentExpandedOptimizerSha256":chosen["checkpointSha256"],"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"parentJointWeightsSha256":JOINT,"parentJointOptimizerSha256":JOINT_OPT,"parentJointStoreSha256":OLD_STORE,"reconstructedOldStoreSha256":digest(old.root/"index.json"),"firstIncrementStoreSha256":digest(first_store.root/"index.json"),"secondIncrementStoreSha256":digest(new.root/"index.json"),"firstAcquisitionReceiptSha256":FIRST_RECEIPT,"secondAcquisitionReceiptSha256":SECOND_RECEIPT,"maskedWeightsSha256":MASK,"maskedOptimizerSha256":MASK_OPT,"languageWeightsSha256":{l:LM[l][0] for l in LANGS},"languageOptimizerSha256":{l:LM[l][1] for l in LANGS},"subwordsSha256":VOCAB}
    learning={"actualHistoryTokens":0,"oracleStops":0,"groundingPairs":0,"alignedWords":0,"alignedSubwords":0,"alignedSpaces":0,"balancedWordTargets":0,"trueStopTargets":0,"trueContinueTargets":0,"marginWords":0,"blankFrames":0,"boundaryTargets":0,"extraHistoryTokens":0,"acousticEvidenceTokens":0,"acousticEvidenceWords":0}
    begin=0
    if resumed is not None:
        if any(resumed.get(k)!=v for k,v in lineage.items()) or resumed["poolSizes"]!=sizes or not start_step<resumed["step"]<=start_step+STEPS or (resumed["step"]-start_step)%128:raise ValueError("Changed continuation lineage")
        if set(resumed["decks"])!=set(sizes) or set(resumed["seen"])!=set(sizes) or set(resumed["learning"])!=set(learning):raise ValueError("Invalid recovery state")
        for k,n in sizes.items():
            if len(set(resumed["decks"][k]))!=len(resumed["decks"][k]) or not set(resumed["decks"][k]+resumed["seen"][k])<=set(range(n)):raise ValueError("Invalid recovery deck")
        net.load_state_dict(resumed["model"],strict=True);opt.load_state_dict(resumed["optimizer"]);torch.set_rng_state(resumed["torchRng"]);rng.bit_generator.state=resumed["numpyRng"];decks=resumed["decks"];used={k:set(v) for k,v in resumed["seen"].items()};learning=resumed["learning"];begin=resumed["step"]-start_step
        print("OA_PUBLIC_EIGHTH_TRAIN_RESUMED "+json.dumps({"step":resumed["step"],"checkpointSha256":a.resume_sha,"storeCount":10}),flush=True)
    def save(step):
        path=a.out/"checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({**lineage,"step":step,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":decks,"seen":{k:sorted(v) for k,v in used.items()},"poolSizes":sizes,"learning":learning},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path)})
    print("OA_PUBLIC_EIGHTH_TRAIN_START "+json.dumps({**lineage,"sizes":sizes,"steps":STEPS,"originalHashDifferences":differences,"incrementHashDifferences":new.report["recomputedHashDifferences"]}),flush=True)
    losses=[];start=time.perf_counter();net.train();net.masked.eval()
    if a.phase_steps<=0 or a.phase_steps%128:raise ValueError("Invalid checkpoint phase")
    end=min(STEPS,begin+a.phase_steps)
    for step in range(begin,end):
        loc=draw(rng,decks,used,sizes);rows=[pools[l+":"+p][i] for l,p,i in loc]
        loss,stats=improved(base,teacher,anchor,net,pieces,rows,step)
        for k in learning:learning[k]+=stats[k]
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite expanded sequence learning")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
        losses.append(float(loss.detach()))
        if (step+1)%128==0:
            save(start_step+step+1);print("OA_PUBLIC_EIGHTH_TRAIN_STEP "+json.dumps({"step":start_step+step+1,"loss":np.mean(losses,0).tolist(),"distinct":{k:len(v) for k,v in used.items()},"learning":learning}),flush=True);losses=[]
    if end<STEPS:
        print("OA_PUBLIC_EIGHTH_TRAIN_PARTIAL "+json.dumps({"step":start_step+end,"checkpointSha256":digest(a.out/"checkpoint.pt"),"coverage":{k:len(v) for k,v in used.items()}}),flush=True);return
    if any(learning[k]<=0 for k in learning):raise ValueError("Missing actual acoustic history learning")
    if any(len(used[k])!=sizes[k] for k in required):raise ValueError("Incomplete acquired recording coverage")
    if any(not torch.equal(v,net.state_dict()[k]) for k,v in initial.items() if k.startswith("masked.")) or any(p.grad is not None for p in base.parameters()) or digest(a.joint/"adapter-checkpoint.pt")!=JOINT_OPT:raise ValueError("Frozen lineage modified")
    if any(all(torch.equal(v,net.state_dict()[k]) for k,v in initial.items() if k.startswith(prefix)) for prefix in ("retained.","fuse.","sentences.0.","sentences.1.")):raise ValueError("Missing actual learned change")
    save(start_step+STEPS);w=a.out/"weights.pt";torch.save(net.state_dict(),w)
    after=score(base,net,pieces,old.groups,True)
    write(a.out/"after.json",after)
    newByPool={p:{l:sum(pools[l+":"+p][i][4]["seconds"] for i in used[l+":"+p])/3600 for l in LANGS} for p in ("third","fourth","fifth","sixth")}
    if any(not math.isclose(newByPool[p][l],r["stats"][l]["additionalAcquiredHours"],rel_tol=1e-10) for p,r in (("third",receipt3),("fourth",receipt4),("fifth",receipt5)) for l in LANGS):raise ValueError("Incomplete third/fourth/fifth increment actual hours")
    if any(not math.isclose(newByPool["sixth"][l],receipts6[l]["stats"][l]["additionalAcquiredHours"],rel_tol=1e-10) for l in LANGS):raise ValueError("Incomplete sixth language coverage")
    for label,receipt in extra_receipts.items():
        k="en:"+label;h=sum(pools[k][i][4]["seconds"] for i in used[k])/3600
        if not math.isclose(h,receipt["stats"]["en"]["additionalAcquiredHours"],rel_tol=1e-10):raise ValueError("Incomplete extra English use")
        newByPool[label]={"en":h,"es":0.}
    added={p:({l:0. for l in LANGS} if p in ("third","fourth") or (p=="fifth" and (use_sixth or start_step==4928)) or (p=="sixth" and use_sixth) else newByPool[p]) for p in newByPool}
    newhours={l:sum(added[p][l] for p in added) for l in LANGS}
    if not math.isclose(chosen["combinedDistinctUsedHours"]["en"]+newhours["en"],51.99805147569445,rel_tol=1e-10) or not math.isclose(chosen["combinedDistinctUsedHours"]["es"]+newhours["es"],35.481103125000004,rel_tol=1e-10):raise ValueError("Unexpected cumulative model lineage use")
    report={**lineage,"resumedAt":start_step,"step":start_step+STEPS,"additionalSteps":STEPS,"parameters":sum(p.numel() for p in net.parameters()),"trainableParameters":sum(p.numel() for p in net.parameters() if p.requires_grad),"weightsSha256":digest(w),"checkpointSha256":digest(a.out/"checkpoint.pt"),"newDistinctUsedHours":newhours,"newDistinctUsedHoursByIncrement":added,"replayedOrNewHoursByIncrement":newByPool,"combinedDistinctUsedHours":{l:chosen["combinedDistinctUsedHours"][l]+newhours[l] for l in LANGS},"thirdHashDifferences":third.report["recomputedHashDifferences"],"fourthHashDifferences":fourth.report["recomputedHashDifferences"],"distinctRows":{k:len(v) for k,v in used.items()},"originalHashDifferences":differences,"incrementHashDifferences":new.report["recomputedHashDifferences"],"learning":learning,"before":before,"after":after,"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Four independent human/clinic comparisons required. Strict sixth parent gate; if rejected, replay required receipts from the strongest retained lineage. Seventh/eighth English exact full coverage and no double counting. Direct train-only acoustic token readout and attended posterior agreement in addition to existing losses. Ten local stores and interrupted checkpoint recovery; no held training or operational authority."}
    write(a.out/"manifest.json",report);print("OA_PUBLIC_EIGHTH_TRAIN_RESULT "+json.dumps(report),flush=True)
if __name__=="__main__":main()
