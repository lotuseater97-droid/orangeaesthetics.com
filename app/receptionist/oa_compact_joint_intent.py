"""Fixed-capacity two-turn intent research. New authored synthetic contrast
families, exact independent2 parent and train-only replay; no action authority."""
import argparse,copy,hashlib,json
from pathlib import Path
import numpy as np
import torch
from torch import nn
from oa_context_intent_learn import Intent,batch,state_hash,sha,LABELS
from oa_context_independent2_learn import class_margin
from oa_whisper_pilot_learning import tensor_hash
PARENT="37ae0c218c3c435f3696dded14f86694bab47985b35768e837ff05b1c1dd98bd"
STATE="25dc032557d798bb6848ab8b478ea3e9f334abdf24ff852ee9db6d87978b06eb"
REPLAY="96732f391b30206b5eb1ac574be477b706e0f0509838c09f35c4767cf4d23154"
STEPS=64
MID=32
SEED=20263303
def read(p):return json.loads(p.read_text(encoding="utf8"))
def write(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding="utf8")
def digest(p):return sha(p.read_bytes())
def parent(a):
    ck=a.parent/"checkpoint.pt"
    if digest(ck)!=PARENT:raise ValueError("Changed parent")
    s=torch.load(ck,map_location="cpu",weights_only=True);m=Intent();m.load_state_dict(s["model"],strict=True)
    if s["steps"]!=1138 or s["canExecute"] is not False or s["trainSha256"]!=REPLAY or state_hash(m)!=STATE:raise ValueError("Changed original classifier")
    return m,s
def joint(r):
    text=r["prior"]+" turnbreak "+r["current"]
    if len(text)>160:raise ValueError("Two turns exceed existing bound")
    return {"lang":r["lang"],"text":text}
def deck(path):
    rows=read(path)
    if not rows or len({(r["lang"],r["prior"],r["current"]) for r in rows})!=len(rows) or any(r["label"] not in LABELS for r in rows):raise ValueError("Invalid two-turn deck")
    batch([joint(r) for r in rows]);return rows
def train(a,resume):
    rows=deck(a.train);x=batch([joint(r) for r in rows]);y=torch.tensor([LABELS.index(r["label"]) for r in rows])
    p=a.replay/"train.json"
    if digest(p)!=REPLAY:raise ValueError("Changed train-only replay")
    replay=read(p);assert len(replay)==24230
    net,s=parent(a);opt=torch.optim.AdamW(net.parameters());opt.load_state_dict(s["optimizer"])
    for g in opt.param_groups:g["lr"]=.0003
    teacher=copy.deepcopy(net).eval().requires_grad_(False);torch.set_rng_state(s["torchRng"])
    losses=[];seen=set();pos=0;parity=False
    a.out.mkdir(parents=True,exist_ok=True)
    def update(k):
        rng=np.random.default_rng(SEED+k);n=len(rows);ix=np.array([(k*12+j)%n for j in range(12)]);ri=rng.choice(len(replay),48,replace=False);rr=[replay[int(j)] for j in ri]
        z=net(*(v[ix] for v in x));target=y[ix]
        rb=batch(rr);rt=torch.tensor([LABELS.index(r["labels"][0]) for r in rr]);rlog=net(*rb)
        with torch.no_grad():old=teacher(*rb).softmax(-1)
        loss=nn.functional.cross_entropy(z,target)+.2*class_margin(z,target)+nn.functional.cross_entropy(rlog,rt)+.35*nn.functional.kl_div(rlog.log_softmax(-1),old,reduction="batchmean")
        opt.zero_grad(set_to_none=True);loss.backward();torch.nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step();seen.update(map(int,ix));return float(loss.detach())
    def save(name):
        p=a.out/(name+".pt");v={"schema":"oa-compact-joint-intent-v1","model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"position":pos,"steps":1138+pos,"parent":PARENT,"trainSha256":digest(a.train),"replaySha256":REPLAY,"seen":sorted(seen),"losses":losses,"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"exactNextStepRecovery":parity,"canExecute":False,"promotionAllowed":False}
        torch.save(v,p);m={k:x for k,x in v.items() if k not in ("model","optimizer","torchRng","seen","losses")};m.update({"checkpointSha256":digest(p),"distinctJointRows":len(seen),"parameters":sum(p.numel() for p in net.parameters()),"meanLoss":sum(losses)/len(losses),"confidence":.85,"unknownMaximum":.15});write(a.out/(name+"-manifest.json"),m);print("OA_JOINT_INTENT",json.dumps(m),flush=True);return m
    if resume:
        p=a.out/"midpoint.pt";m=read(a.out/"midpoint-manifest.json")
        if digest(p)!=m["checkpointSha256"]:raise ValueError("Changed midpoint")
        v=torch.load(p,map_location="cpu",weights_only=True)
        if v["parent"]!=PARENT or v["trainSha256"]!=digest(a.train) or v["position"]!=MID or v["steps"]!=1138+MID or v["replaySha256"]!=REPLAY or v["canExecute"] is not False or v["promotionAllowed"] is not False or len(v["losses"])!=MID or tensor_hash(v["optimizer"])!=v["optimizerStateSha256"]:raise ValueError("Changed midpoint evidence")
        net.load_state_dict(v["model"],strict=True);opt.load_state_dict(v["optimizer"]);torch.set_rng_state(v["torchRng"]);pos=MID;losses=v["losses"];seen=set(v["seen"])
        if state_hash(net)!=v["stateSha256"]:raise ValueError("Changed midpoint weights")
        w=read(a.out/"witness.json");loss=update(pos)
        if w!={"loss":loss,"state":state_hash(net),"optimizer":tensor_hash(opt.state_dict()),"rng":tensor_hash(torch.get_rng_state())}:raise ValueError("Exact next-step recovery failed")
        losses.append(loss);pos+=1;parity=True
    while pos<(STEPS if resume else MID):
        losses.append(update(pos));pos+=1
    if resume:
        if len(seen)!=len(rows) or state_hash(net)==STATE or not parity or sum(p.numel() for p in net.parameters())!=153547:raise ValueError("Incomplete compact learning")
        save("final")
    else:
        save("midpoint");loss=update(pos);write(a.out/"witness.json",{"loss":loss,"state":state_hash(net),"optimizer":tensor_hash(opt.state_dict()),"rng":tensor_hash(torch.get_rng_state())})
@torch.no_grad()
def evaluate(a):
    rows=deck(a.held);old,_=parent(a);p=a.candidate/"final.pt";m=read(a.candidate/"final-manifest.json")
    if digest(p)!=m["checkpointSha256"] or m["parent"]!=PARENT or m["position"]!=STEPS or m["exactNextStepRecovery"] is not True or m["parameters"]!=153547 or m["canExecute"] is not False or m["promotionAllowed"] is not False:raise ValueError("Changed frozen joint candidate")
    s=torch.load(p,map_location="cpu",weights_only=True);net=Intent();net.load_state_dict(s["model"],strict=True)
    if state_hash(net)!=m["stateSha256"] or tensor_hash(s["optimizer"])!=m["optimizerStateSha256"]:raise ValueError("Changed frozen learned state")
    out={}
    for name,model,inputs in (("prior-only",old,[{"lang":r["lang"],"text":r["prior"]} for r in rows]),("prior-parent-joint",old,[joint(r) for r in rows]),("new-joint",net,[joint(r) for r in rows])):
        model.eval();ps=model(*batch(inputs)).softmax(-1);result=[]
        for r,q in zip(rows,ps.tolist()):
            i=max(range(3),key=lambda k:q[k]);pred=LABELS[i] if i!=0 and q[i]>=.85 and q[0]<=.15 else "unknown"
            result.append({**r,"prediction":pred,"probabilities":q})
        out[name]={"correct":sum(r["prediction"]==r["label"] for r in result),"supportedCorrect":sum(r["prediction"]==r["label"]!="unknown" for r in result),"falseProposals":sum(r["label"]=="unknown" and r["prediction"]!="unknown" for r in result),"wrongSupported":sum(r["label"]!="unknown" and r["prediction"] not in ("unknown",r["label"]) for r in result),"rows":result}
    a.out.mkdir(parents=True,exist_ok=False);write(a.out/"comparison.json",{"synthetic":True,"canExecute":False,"promotionAllowed":False,"heldSha256":digest(a.held),"trainSha256":m["trainSha256"],"supported":sum(r["label"]!="unknown" for r in rows),"negatives":sum(r["label"]=="unknown" for r in rows),"comparison":out,"limitations":"New authored synthetic families held out from this experiment; not independent human or clinical acceptance. Existing retained safety suite still required."})
    print("OA_JOINT_INTENT_EVAL",json.dumps({k:{n:v for n,v in x.items() if n!="rows"} for k,x in out.items()}),flush=True)
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--phase",choices=("first","finish","evaluate"),required=True)
    for k in ("parent","out"):p.add_argument("--"+k,type=Path,required=True)
    for k in ("train","replay","held","candidate"):p.add_argument("--"+k,type=Path)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="evaluate":
        if a.train or a.replay:raise ValueError("Evaluation does not receive training data")
        evaluate(a)
    else:
        if a.held or a.candidate:raise ValueError("Training does not receive held inputs")
        train(a,a.phase=="finish")
if __name__=="__main__":main()
