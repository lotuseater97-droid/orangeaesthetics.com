"""Compare public-human-trained models on the retained synthetic unfamiliar
clinic question PCM. Diagnostic only; no reference-assisted decoding or held
adaptation. This is separate from public speech evaluation and operational V9.
"""
import argparse,json,copy,math
from pathlib import Path
from oa_human_asr_train import Adapter,load_base,torch,nn,np,digest,LANGS,ALPHABET,batch,full_logp,collapse,CHALLENGE_PIN,write
from oa_public_joint_model import Joint,Pieces
from oa_public_expanded_model import TransferJoint,MaskedAcoustic,NeuralLM,score
from oa_public_lm_frozen_compare import JOINT,JOINT_OPT,VOCAB
from oa_public_expanded_train import MASK
from oa_public_second_data import RECEIPT as SECOND_RECEIPT
from oa_human_corpus import textnorm,ids,public_features
from oa_sequence import features
from oa_phone_metrics import edit_distance
from oa_public_held_reproduction import reproduce_held
from oa_public_increment6_data import SIXTH
from oa_public_selected_corpus import PILOT_CORPUS
EXP="8bf34625cfc97d3a28112bbefdca8d48cde19fe9fc857c8a44db9d5039fa7948"
OPT="2afa5f32457b780b8c80923bdd3f6c1b0d1dc468808437b350d391786220be66"

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("prior","second","word","lexical","sixth","proof","pilot","sources","cache","en","es","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1)
    base,bm=load_base(a.prior)
    pins=(("combined3904",a.second,3904,"1200dda660728d4e24655fdc097f007c34df89da2e14522b7f863eb4f5b5b075","dcced40f3de318bd785c422a7e96c3532ec7b128bec9472f2bd964ef1c5f171c"),("fifth4928",a.word,4928,"6db3e0bdca34737be63ae0c7b6392f6161f06298e6abb8818aa2044d2e103453","8518c7c74a07bc7d539f445636e9146a86dbfbaae857259452ab7e8b26f9f299"),("lexical4928",a.lexical,4928,"a10dd0fb585c361a4a3a0c4acedf8e0522aae45bf157a85c16458ea75aafef07","b19907248af49c8467424317200fcbe1a67f1a05d8e8e63025033e131d9742c6"))
    proof=json.loads(a.proof.read_text());pr=proof["sixthLearning"]
    if pr["run"]!=48936165803 or pr["source"]!="2f3deabc7a10fd69ec2c2658ea2f07386f398111" or any(digest(a.sixth/n)!=h for n,h in pr["files"].items()):raise ValueError("Changed exact completed sixth run")
    six=json.loads((a.sixth/"manifest.json").read_text())
    if six["trainingPhase"]!="expanded-human-sixth-acoustic-boundary-v1" or six["sixthReceiptSha256"]!={l:SIXTH[l][0] for l in LANGS} or six["sixthSourceSha256"]!={l:SIXTH[l][1] for l in LANGS} or six["resumedAt"] not in (3904,4928) or six["step"]!=six["resumedAt"]+six["additionalSteps"] or not 1024<=six["additionalSteps"]<=2048 or six["distinctRows"]["en:sixth"]!=1443 or six["distinctRows"]["es:sixth"]!=1201 or any(v<=0 for v in six["learning"].values()):raise ValueError("Incomplete sixth learning")
    pins+= (("sixth",a.sixth,six["step"],six["weightsSha256"],six["checkpointSha256"]),)
    pieces=Pieces(json.loads((a.second/"subwords.json").read_text()))
    models=[];manifests={}
    for name,root,step,weight,opt in pins:
        m=json.loads((root/"manifest.json").read_text())
        if m["step"]!=step or m["weightsSha256"]!=weight or m["checkpointSha256"]!=opt or digest(root/"weights.pt")!=weight or digest(root/"checkpoint.pt")!=opt or digest(root/"subwords.json")!=VOCAB or m["canExecute"] is not False or m["promotionAllowed"] is not False or m["testReserved"] is not True:raise ValueError("Changed pinned diagnostic candidate")
        if name!="sixth" and (m["additionalSteps"]!=1024 or m["resumedAt"]!=step-1024):raise ValueError("Changed learning lineage")
        weights=torch.load(root/"weights.pt",map_location="cpu",weights_only=True);saved=torch.load(root/"checkpoint.pt",map_location="cpu",weights_only=True)
        if saved["step"]!=step or set(weights)!=set(saved["model"]) or any(not torch.equal(v,saved["model"][k]) for k,v in weights.items()):raise ValueError("Changed exact optimizer/model identity")
        net=TransferJoint(Joint(Adapter(len(bm["tokens"])),pieces),MaskedAcoustic(),[NeuralLM(len(pieces.table[l])) for l in LANGS])
        net.load_state_dict(weights,strict=True);net.eval();net.requires_grad_(False);models.append((name,net));manifests[name]=m
    sm=manifests["combined3904"];wm=manifests["fifth4928"]
    if wm["parentExpandedWeightsSha256"]!=sm["weightsSha256"] or wm["parentExpandedOptimizerSha256"]!=sm["checkpointSha256"] or wm["before"]!=sm["after"] or digest(a.second/"old-index.json")!=digest(a.word/"old-index.json") or digest(a.second/"old-corpus-manifest.json")!=digest(a.word/"old-corpus-manifest.json") or wm["distinctRows"]["en:fifth"]!=1374 or wm["distinctRows"]["es:fifth"]!=1209:raise ValueError("Changed exact parent or human comparison identity")
    lm=manifests["lexical4928"]
    if lm["parentExpandedWeightsSha256"]!=sm["weightsSha256"] or lm["parentExpandedOptimizerSha256"]!=sm["checkpointSha256"] or lm["before"]!=sm["after"] or digest(a.lexical/"old-index.json")!=digest(a.second/"old-index.json") or digest(a.lexical/"old-corpus-manifest.json")!=digest(a.second/"old-corpus-manifest.json") or lm["distinctRows"]["en:fifth"]!=1374 or lm["distinctRows"]["es:fifth"]!=1209:raise ValueError("Changed lexical candidate lineage")
    if digest(a.sixth/"old-index.json")!=digest(a.second/"old-index.json") or digest(a.sixth/"old-corpus-manifest.json")!=digest(a.second/"old-corpus-manifest.json"):raise ValueError("Changed exact human reference store")
    parents=[m for name,m in manifests.items() if name!="sixth" and m["weightsSha256"]==six["parentExpandedWeightsSha256"] and m["checkpointSha256"]==six["parentExpandedOptimizerSha256"]]
    if len(parents)!=1 or six["before"]!=parents[0]["after"]:raise ValueError("Changed sixth parent")
    if not math.isclose(six["combinedDistinctUsedHours"]["en"],41.99823213541668,rel_tol=1e-10) or not math.isclose(six["combinedDistinctUsedHours"]["es"],35.481103125000004,rel_tol=1e-10):raise ValueError("Incomplete sixth distinct use")
    held=reproduce_held(a.pilot,a.sources,a.cache,a.second,bm["tokens"])
    human_scores={}
    for name,model in models:
        human_scores[name]=score(base,model,pieces,held,True)
        if human_scores[name]!=manifests[name]["after"]:raise ValueError("Independent human score mismatch "+name)
    if set(human_scores)!={name for name,_ in models}:raise ValueError("Incomplete independent human score dictionary")
    print("OA_PUBLIC_SIXTH_INDEPENDENT_HUMAN "+json.dumps(human_scores,allow_nan=False),flush=True)
    groups={};rows=[]
    def record(l,c,name,decoder,target,hyp,done,phone=False):
        s=groups.setdefault(":".join((l,c,name,decoder)),{"rows":0,"symbols":0,"edits":0,"words":0,"wordEdits":0,"exact":0,"unfinished":0,"empty":0})
        s["rows"]+=1;s["symbols"]+=len(target);s["edits"]+=edit_distance(target,hyp);s["exact"]+=int(target==hyp and done);s["unfinished"]+=int(not done);s["empty"]+=int(not hyp)
        if not phone:s["words"]+=len(target.split());s["wordEdits"]+=edit_distance(target.split(),hyp.split())
    with torch.no_grad():
        for li,lang in enumerate(LANGS):
            root=getattr(a,lang);plan=json.loads((root/"plan.json").read_text());report=json.loads((root/"results.json").read_text())
            if digest(root/"plan.json")!=CHALLENGE_PIN[lang] or len(plan)!=33 or report["failures"]:raise ValueError("Changed held PCM plan")
            old={(r["text"],r["condition"]):r for r in report["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
            if len(old)!=66:raise ValueError("Missing frozen PCM identity")
            for cond in ("clean","phone12db"):
                examples=[];meta=[]
                for i,r in enumerate(plan):
                    fp=root/f"{i}-{cond}.pcm";frozen=old[(r["text"],cond)];raw=fp.read_bytes()
                    if digest(fp)!=frozen["pcmSha256"] or r["phones"]!=frozen["phones"]:raise ValueError("Changed frozen question")
                    f=features(raw);stored=np.load(root/f"{i}-{cond}.npy",allow_pickle=False)
                    if f is None or f.shape!=stored.shape or not np.allclose(f,stored,atol=1e-6):raise ValueError("Changed frozen feature derivation")
                    human=public_features(raw,8000)
                    if human is None or human.shape!=f.shape or not np.allclose(human,f,atol=1e-6):raise ValueError("Public frontend differs from frozen PCM features")
                    target=textnorm(r["text"])
                    if not target:raise ValueError("Unrepresentable held question")
                    examples.append((f,None,ids(target),r["phones"],{"lang":lang}));meta.append((r,target,digest(fp)))
                for start in range(0,len(examples),8):
                    rr=examples[start:start+8];f,n0,l=batch(rr);x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
                    for name,model in models:
                        z=model(f,n0,l,x,v,lp);ch,ph,sw=z[:3]
                        if name in ("combined3904","fifth4928","lexical4928","sixth"):ar,done=model.sentences[li].decode(z[3],v)
                        for i,r in enumerate(rr):
                            info,target,pcmhash=meta[start+i];k=int(n[i]);outputs={"grapheme":("".join(ALPHABET[j] for j in collapse(ch[i,:k])),True),"subword":(pieces.decode(lang,collapse(sw[li][i,:k])),True)}
                            if name in ("combined3904","fifth4928","lexical4928","sixth"):outputs["sentenceAR"]=(pieces.decode(lang,ar[i]),done[i])
                            for dec,(hyp,end) in outputs.items():
                                record(lang,cond,name,dec,target,hyp,end)
                                rows.append({"lang":lang,"condition":cond,"model":name,"decoder":dec,"pcmSha256":pcmhash,"reference":target,"hypothesis":hyp,"terminated":end})
                            hyp=collapse(ph[i,:k]);record(lang,cond,name,"phoneCTC",info["phones"],hyp,True,True)
                            rows.append({"lang":lang,"condition":cond,"model":name,"decoder":"phoneCTC","pcmSha256":pcmhash,"reference":info["phones"],"hypothesis":hyp,"terminated":True})
    if any(v["rows"]!=33 for v in groups.values()) or len(rows)!=132*16:raise ValueError("Incomplete identical evaluation")
    for k,v in groups.items():
        v["PER" if k.endswith(":phoneCTC") else "CER"]=v["edits"]/v["symbols"]
        if v["words"]:v["WER"]=v["wordEdits"]/v["words"]
    a.out.mkdir(parents=True,exist_ok=False)
    result={"synthetic":True,"independentHuman":human_scores,"sixthWeightsSha256":six["weightsSha256"],"sixthCheckpointSha256":six["checkpointSha256"],"sixthDependencyZipSha256":pr["zipSha256"],"sixthStep":six["step"],"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"heldTraining":False,"humanReferenceStoreSha256":digest(a.second/"old-index.json"),"humanBefore":sm["after"],"humanAfter":wm["after"],"lexicalHuman":lm["after"],"lexicalWeightsSha256":lm["weightsSha256"],"lexicalCheckpointSha256":lm["checkpointSha256"],"secondWeightsSha256":sm["weightsSha256"],"secondCheckpointSha256":sm["checkpointSha256"],"wordWeightsSha256":wm["weightsSha256"],"wordCheckpointSha256":wm["checkpointSha256"],"recordings":132,"decoderRows":len(rows),"groups":groups,"limitations":"Exact retained synthetic PCM and identical normalized full question references. No human conversational acceptance or independent guided V9 use."}
    if result["independentHuman"]!={name:manifests[name]["after"] for name,_ in models}:raise ValueError("Independent human score report changed")
    json.dumps({**result,"rows":rows},allow_nan=False)
    write(a.out/"comparison.json",{**result,"rows":rows});print("OA_PUBLIC_SIXTH_INDEPENDENT_COMPARE "+json.dumps(result),flush=True)
if __name__=="__main__":main()
