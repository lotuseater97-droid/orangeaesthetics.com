"""Fixed-capacity CTC ablation: feature masking vs identical unmasked replay.
The parent, schedule, learning rate, model size and update count are identical.
Only bounded train-time masking differs. No held data is opened by training.
"""
import argparse,copy,json,math
from pathlib import Path
import torch
from oa_human_corpus import digest,canonical_hash
from oa_whisper_frontend_probe import state_hash,write
from oa_whisper_pilot_learning import read,tensor_hash
from oa_full_human_frozen_eval import load,score,CTC_PIN,CTC_STATE,CTC_OPT,CTC_INDEX
from oa_sealed_own_pilot import store,evaluation_rows,HELD_INDEX
from oa_joint_full_pilot import batch
from oa_joint_capacity_migration import ExtendedRecognizer
from oa_own_sequence_control import loss_step
from oa_sequence_frozen_comparison import receipt,TOKENIZER
STEPS=256
MID=128
SEED=20263301
LR=.0003
PARAMS=878116

def masked(x,n,k,pos):
    """One bounded frequency and time stripe per real train utterance.
    Do not alter padding, silence controls, lengths or targets."""
    x=x.clone();g=torch.Generator().manual_seed(SEED+pos)
    for i in range(k):
        frames=int(n[i]);freq=int(torch.randint(0,76,(1,),generator=g))
        width=max(1,min(20,frames//25))
        start=int(torch.randint(0,frames-width+1,(1,),generator=g))
        avg=x[i,:frames].mean()
        x[i,:frames,freq:freq+5]=avg;x[i,start:start+width]=avg
    return x

def update(a,q,tok,net,opt,pos,arm):
    x,n,y,p,t=batch(a,q,tok,pos)
    if arm=="mask":x=masked(x,n,len(y),pos)
    return loss_step(net,opt,(x,n,y,p,t))

def save(a,q,net,opt,arm,pos,losses,parity,name):
    seen=[i for loc in q["schedule"][:pos] for i in loc]
    if len(set(seen))!=len(seen):raise ValueError("Repeated original")
    v={"schema":"oa-compact-ctc-ablation-v1","arm":arm,"parent":CTC_PIN,"indexSha256":CTC_INDEX,"tokenizerSha256":TOKENIZER,"position":pos,"steps":1723+pos,"seen":seen,"losses":losses,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"exactNextStepRecovery":parity,"heldTraining":False,"promotionAllowed":False,"canExecute":False,"parameters":sum(p.numel() for p in net.parameters()),"learningRate":LR}
    if v["parameters"]!=PARAMS:raise ValueError("Model enlargement")
    root=a.out/arm;root.mkdir(parents=True,exist_ok=True);p=root/(name+".pt");torch.save(v,p)
    m={k:x for k,x in v.items() if k not in ("model","optimizer","torchRng","seen","losses")}
    m.update({"checkpointSha256":digest(p),"distinctRows":len(seen),"scheduleSha256":canonical_hash(q["schedule"][:pos]),"meanLoss":sum(x["loss"] for x in losses)/len(losses),"newGlobalUsedHours":0})
    write(root/(name+"-manifest.json"),m);print("OA_COMPACT_CTC",json.dumps(m),flush=True);return m

def learning(a,resume):
    q,_,tok=store(a,True)
    parent,m=load(a,tok);s=torch.load(a.candidate/"final.pt",map_location="cpu",weights_only=True)
    if m["stateSha256"]!=CTC_STATE or tensor_hash(s["optimizer"])!=CTC_OPT:raise ValueError("Changed parent")
    for arm in ("control","mask"):
        net=copy.deepcopy(parent);opt=torch.optim.AdamW(net.parameters());opt.load_state_dict(s["optimizer"])
        for group in opt.param_groups:group["lr"]=LR
        torch.set_rng_state(s["torchRng"]);pos=0;losses=[];parity=False
        root=a.out/arm
        if resume:
            report=read(root/"midpoint-manifest.json");path=root/"midpoint.pt"
            if digest(path)!=report["checkpointSha256"]:raise ValueError("Changed midpoint")
            d=torch.load(path,map_location="cpu",weights_only=True)
            if d["arm"]!=arm or d["parent"]!=CTC_PIN or d["indexSha256"]!=CTC_INDEX or d["position"]!=MID or d["steps"]!=1723+MID or d["seen"]!=[i for loc in q["schedule"][:MID] for i in loc] or len(d["losses"])!=MID or d["heldTraining"] is not False or d["canExecute"] is not False or d["promotionAllowed"] is not False or tensor_hash(d["optimizer"])!=d["optimizerStateSha256"]:raise ValueError("Changed interrupted learning")
            net.load_state_dict(d["model"],strict=True);opt.load_state_dict(d["optimizer"]);torch.set_rng_state(d["torchRng"])
            if state_hash(net)!=d["stateSha256"]:raise ValueError("Changed learned state")
            pos=MID;losses=d["losses"];w=read(root/"witness.json");z=update(a,q,tok,net,opt,pos,arm)
            if w!={"checkpointSha256":report["checkpointSha256"],"metrics":z,"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"rngSha256":tensor_hash(torch.get_rng_state())}:raise ValueError("Exact interrupted recovery failed")
            losses.append(z);pos+=1;parity=True
        while pos<(STEPS if resume else MID):
            losses.append(update(a,q,tok,net,opt,pos,arm));pos+=1
            if pos%64==0:print("OA_COMPACT_CTC_STEP",arm,pos,losses[-1],flush=True)
        if resume:
            if state_hash(net)==CTC_STATE or not parity:raise ValueError("No genuine learning")
            save(a,q,net,opt,arm,pos,losses,True,"final")
        else:
            m=save(a,q,net,opt,arm,pos,losses,False,"midpoint");z=update(a,q,tok,net,opt,pos,arm)
            write(root/"witness.json",{"checkpointSha256":m["checkpointSha256"],"metrics":z,"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"rngSha256":tensor_hash(torch.get_rng_state())})

@torch.no_grad()
def evaluate(a):
    _,tok=receipt(a);held=evaluation_rows(a);results={};allrows=[]
    for arm in ("control","mask"):
        root=a.candidate/arm;m=read(root/"final-manifest.json");p=root/"final.pt"
        if digest(p)!=m["checkpointSha256"] or m["arm"]!=arm or m["parent"]!=CTC_PIN or m["indexSha256"]!=CTC_INDEX or m["tokenizerSha256"]!=TOKENIZER or m["position"]!=STEPS or m["steps"]!=1723+STEPS or m["parameters"]!=PARAMS or m["learningRate"]!=LR or m["exactNextStepRecovery"] is not True or m["heldTraining"] is not False or m["canExecute"] is not False or m["promotionAllowed"] is not False:raise ValueError("Changed candidate")
        q=torch.load(p,map_location="cpu",weights_only=True)
        for k in ("arm","parent","indexSha256","tokenizerSha256","steps","position","stateSha256","optimizerStateSha256","exactNextStepRecovery","heldTraining","canExecute","promotionAllowed","parameters","learningRate"):
            if q[k]!=m[k]:raise ValueError("Changed candidate evidence")
        if len(q["seen"])!=m["distinctRows"] or len(set(q["seen"]))!=len(q["seen"]) or len(q["losses"])!=STEPS or tensor_hash(q["optimizer"])!=m["optimizerStateSha256"]:raise ValueError("Incomplete learning")
        if arm=="control":seen=q["seen"];schedule=m["scheduleSha256"]
        elif seen!=q["seen"] or schedule!=m["scheduleSha256"]:raise ValueError("Unmatched experiment")
        net=ExtendedRecognizer("ctc",len(tok.pieces));net.load_state_dict(q["model"],strict=True);net.eval()
        if state_hash(net)!=m["stateSha256"]:raise ValueError("Changed weights")
        groups={};rows=[]
        for key,b in held.items():groups[key],z=score(net,tok,b);rows+=z
        if len(rows)!=690 or sum(v["ctc"]["words"] for v in groups.values())!=15336 or state_hash(net)!=m["stateSha256"]:raise ValueError("Incomplete frozen score")
        results[arm]={"manifest":m,"groups":groups};allrows.extend({**x,"arm":arm} for x in rows)
    a.out.mkdir(parents=True,exist_ok=False)
    write(a.out/"comparison.json",{"schema":"oa-compact-ctc-ablation-eval-v1","heldIndexSha256":HELD_INDEX,"parameters":PARAMS,"heldTraining":False,"canExecute":False,"promotionAllowed":False,"arms":results,"rows":allrows,"limitation":"One fixed ablation on retained development presentations, not a new blind caller cohort or operational acceptance."})
    print("OA_COMPACT_CTC_FROZEN",json.dumps(results),flush=True)

def selftest():
    x=torch.arange(3*100*80,dtype=torch.float32).reshape(3,100,80);n=torch.tensor([80,100,100]);before=x.clone()
    y=masked(x,n,2,7);assert torch.equal(x,before) and torch.equal(y,masked(x,n,2,7)) and torch.equal(y[2],x[2]) and torch.equal(y[0,80:],x[0,80:]) and not torch.equal(x,y)
    print("OA_COMPACT_MASK_TEST passed",flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--phase",choices=("first","finish","evaluate","test"),required=True)
    for k in ("pilot","sources","parent","archive","candidate","baseline","out"):p.add_argument("--"+k,type=Path)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True);a.kind="ctc";a.checkpoint_sha=CTC_PIN
    if a.phase=="test":selftest()
    elif a.phase=="evaluate":evaluate(a)
    else:
        if a.baseline is not None:raise ValueError("No held evaluation inputs in training")
        learning(a,a.phase=="finish")
if __name__=="__main__":main()
