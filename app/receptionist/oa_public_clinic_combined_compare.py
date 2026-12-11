"""Compare public-human-trained models on the retained synthetic unfamiliar
clinic question PCM. Diagnostic only; no reference-assisted decoding or held
adaptation. This is separate from public speech evaluation and operational V9.
"""
import argparse,json,copy,math
from pathlib import Path
from oa_human_asr_train import Adapter,load_base,torch,nn,np,digest,LANGS,ALPHABET,batch,full_logp,collapse,CHALLENGE_PIN,write
from oa_public_joint_model import Joint,Pieces
from oa_public_expanded_model import TransferJoint,MaskedAcoustic,NeuralLM
from oa_public_lm_frozen_compare import JOINT,JOINT_OPT,VOCAB
from oa_public_expanded_train import MASK
from oa_public_second_data import RECEIPT as SECOND_RECEIPT
from oa_human_corpus import textnorm,ids,public_features
from oa_sequence import features
from oa_phone_metrics import edit_distance
EXP="8bf34625cfc97d3a28112bbefdca8d48cde19fe9fc857c8a44db9d5039fa7948"
OPT="2afa5f32457b780b8c80923bdd3f6c1b0d1dc468808437b350d391786220be66"

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("prior","joint","expanded","second","word","en","es","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1)
    base,bm=load_base(a.prior);jm=json.loads((a.joint/"manifest.json").read_text());em=json.loads((a.expanded/"manifest.json").read_text())
    if digest(a.joint/"joint-weights.pt")!=JOINT or digest(a.joint/"adapter-checkpoint.pt")!=JOINT_OPT or digest(a.joint/"subwords.json")!=VOCAB or jm["step"]!=1856 or jm["canExecute"] is not False:raise ValueError("Changed joint baseline")
    if digest(a.expanded/"weights.pt")!=EXP or digest(a.expanded/"checkpoint.pt")!=OPT or digest(a.expanded/"subwords.json")!=VOCAB or em["step"]!=2368 or em["parentJointWeightsSha256"]!=JOINT or em["maskedWeightsSha256"]!=MASK or em["canExecute"] is not False or em["promotionAllowed"] is not False:raise ValueError("Changed expanded model")
    pieces=Pieces(json.loads((a.joint/"subwords.json").read_text()))
    joint=Joint(Adapter(len(bm["tokens"])),pieces)
    joint.load_state_dict(torch.load(a.joint/"joint-weights.pt",map_location="cpu",weights_only=True),strict=True)
    expanded=TransferJoint(Joint(Adapter(len(bm["tokens"])),pieces),MaskedAcoustic(),[NeuralLM(len(pieces.table[l])) for l in LANGS])
    expanded.load_state_dict(torch.load(a.expanded/"weights.pt",map_location="cpu",weights_only=True),strict=True)
    sm=json.loads((a.second/"manifest.json").read_text())
    expected={"step":2880,"resumedAt":2368,"additionalSteps":512,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"trainingPhase":"expanded-human-stage2-actual-history-grounding-v1","parentExpandedWeightsSha256":EXP,"parentExpandedOptimizerSha256":OPT,"secondAcquisitionReceiptSha256":SECOND_RECEIPT,"parentJointWeightsSha256":JOINT,"maskedWeightsSha256":MASK,"subwordsSha256":VOCAB}
    if any(sm.get(k)!=v for k,v in expected.items()) or sm["weightsSha256"]!="5d0c5b9dd66d44932286de224231ca3cde8ecd2cfa9257bbd751b91ff1c595d3" or sm["checkpointSha256"]!="ccfae790161a8b420fab685ffa30e0fc5aa2b2cda58d7f453ffb15ee31201cb3" or digest(a.second/"weights.pt")!=sm["weightsSha256"] or digest(a.second/"checkpoint.pt")!=sm["checkpointSha256"] or digest(a.second/"subwords.json")!=VOCAB:raise ValueError("Changed exact completed second candidate")
    second=copy.deepcopy(expanded);weights=torch.load(a.second/"weights.pt",map_location="cpu",weights_only=True)
    saved=torch.load(a.second/"checkpoint.pt",map_location="cpu",weights_only=True)
    if saved["step"]!=2880 or set(weights)!=set(saved["model"]) or any(not torch.equal(x,saved["model"][k]) for k,x in weights.items()):raise ValueError("Changed second checkpoint identity")
    second.load_state_dict(weights,strict=True)
    wm=json.loads((a.word/"manifest.json").read_text())
    expected_word={"step":2880+wm["additionalSteps"],"resumedAt":2880,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"trainingPhase":"expanded-human-third-fourth-balanced-word-v1","thirdAcquisitionReceiptSha256":"0f20c638d55707840cdb8d4727130e518e9f9fc2faeb4e51f995156ba1365566","thirdSourceManifestSha256":"de8f811e909a115df9c5cade7c72c8ac438a01af2a878d36c8de9294a241283c","fourthAcquisitionReceiptSha256":"bc39f51a25345f9eb485735671662056372d51bb674a4a3fa07fbc70f1ec6a79","fourthSourceManifestSha256":"0890719cda32468e590c7536c221f07310744bde8e05887ac92b53bfbc2948e8","parentExpandedWeightsSha256":sm["weightsSha256"],"parentExpandedOptimizerSha256":sm["checkpointSha256"],"secondAcquisitionReceiptSha256":SECOND_RECEIPT,"subwordsSha256":VOCAB}
    if any(wm.get(k)!=v for k,v in expected_word.items()) or not 1024<=wm["additionalSteps"]<=2048 or wm["additionalSteps"]%128!=0 or any(not math.isclose(wm["newDistinctUsedHoursByIncrement"][p][l],h,rel_tol=1e-10) or wm["distinctRows"][l+":"+p]!=n for p,l,h,n in (("third","en",4.999748628472221,1459),("third","es",3.978908697916664,962),("fourth","en",4.999787447916675,1475),("fourth","es",4.9997559895833374,1223))) or any(not math.isclose(wm["combinedDistinctUsedHours"][l],h,rel_tol=1e-10) for l,h in (("en",31.99847515625001),("es",25.485043749999992))) or digest(a.word/"weights.pt")!=wm["weightsSha256"] or digest(a.word/"checkpoint.pt")!=wm["checkpointSha256"] or digest(a.word/"subwords.json")!=VOCAB:raise ValueError("Changed word candidate lineage")
    word=copy.deepcopy(second);weights=torch.load(a.word/"weights.pt",map_location="cpu",weights_only=True);saved=torch.load(a.word/"checkpoint.pt",map_location="cpu",weights_only=True)
    if saved["step"]!=wm["step"] or set(weights)!=set(saved["model"]) or any(not torch.equal(v,saved["model"][k]) for k,v in weights.items()):raise ValueError("Changed word checkpoint identity")
    word.load_state_dict(weights,strict=True)
    for model in (joint,expanded,second,word):model.eval();model.requires_grad_(False)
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
                    for name,model in (("second2880",second),("combinedCandidate",word)):
                        z=model(f,n0,l,x,v,lp);ch,ph,sw=z[:3]
                        if name in ("second2880","combinedCandidate"):ar,done=model.sentences[li].decode(z[3],v)
                        for i,r in enumerate(rr):
                            info,target,pcmhash=meta[start+i];k=int(n[i]);outputs={"grapheme":("".join(ALPHABET[j] for j in collapse(ch[i,:k])),True),"subword":(pieces.decode(lang,collapse(sw[li][i,:k])),True)}
                            if name in ("second2880","combinedCandidate"):outputs["sentenceAR"]=(pieces.decode(lang,ar[i]),done[i])
                            for dec,(hyp,end) in outputs.items():
                                record(lang,cond,name,dec,target,hyp,end)
                                rows.append({"lang":lang,"condition":cond,"model":name,"decoder":dec,"pcmSha256":pcmhash,"reference":target,"hypothesis":hyp,"terminated":end})
                            hyp=collapse(ph[i,:k]);record(lang,cond,name,"phoneCTC",info["phones"],hyp,True,True)
                            rows.append({"lang":lang,"condition":cond,"model":name,"decoder":"phoneCTC","pcmSha256":pcmhash,"reference":info["phones"],"hypothesis":hyp,"terminated":True})
    if any(v["rows"]!=33 for v in groups.values()) or len(rows)!=132*8:raise ValueError("Incomplete identical evaluation")
    for k,v in groups.items():
        v["PER" if k.endswith(":phoneCTC") else "CER"]=v["edits"]/v["symbols"]
        if v["words"]:v["WER"]=v["wordEdits"]/v["words"]
    a.out.mkdir(parents=True,exist_ok=False)
    result={"synthetic":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"heldTraining":False,"expandedWeightsSha256":EXP,"secondWeightsSha256":sm["weightsSha256"],"secondCheckpointSha256":sm["checkpointSha256"],"wordWeightsSha256":wm["weightsSha256"],"wordCheckpointSha256":wm["checkpointSha256"],"recordings":132,"decoderRows":len(rows),"groups":groups,"limitations":"Exact retained synthetic PCM and identical normalized full question references. No human conversational acceptance or independent guided V9 use."}
    write(a.out/"comparison.json",{**result,"rows":rows});print("OA_PUBLIC_COMBINED_CLINIC_COMPARE "+json.dumps(result),flush=True)
if __name__=="__main__":main()
