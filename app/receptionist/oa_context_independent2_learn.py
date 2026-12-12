"""Exact independent classifier optimizer continuation.
No held data enters training. Three-class log-odds margin, contrast replay and
correct-parent train-only posterior retention. No executable action authority.
"""
import argparse,copy,json,time,math
from pathlib import Path
import numpy as np
import torch
from torch import nn
from oa_context_intent_learn import Intent,batch,state_hash,sha,write,TRAIN,PAIRS,LABELS,SEED
PARENT="ddb5b693788e27910d38ce0bd259ed10e4f32ec8675836b328d81c518d4f42e9"
CHECK="094cf6e0f8b6ec86729597c27abe0719a05afa3d86c5ecb17e52808e1ccea8e1"
EPOCHS=4
def read(p):return json.loads(p.read_text(encoding="utf8"))
def canonical(x):return sha(json.dumps(x,ensure_ascii=False,separators=(",",":")).encode())
def parent(root):
    m=read(root/"manifest.json");ck=root/"checkpoint.pt"
    if m["weightsSha256"]!=PARENT or m["checkpointSha256"]!=CHECK or sha(ck.read_bytes())!=CHECK or m["steps"]!=630 or m["trainSha256"]!=TRAIN or m["pairsSha256"]!=PAIRS or m["canExecute"] is not False:raise ValueError("Changed exact independent parent")
    saved=torch.load(ck,map_location="cpu",weights_only=True)
    if saved["steps"]!=630 or saved["canExecute"] is not False or saved["trainSha256"]!=TRAIN or saved["pairsSha256"]!=PAIRS:raise ValueError("Changed parent optimizer")
    net=Intent();net.load_state_dict(saved["model"],strict=True)
    if state_hash(net)!=PARENT:raise ValueError("Changed parent learned tensors")
    return net,saved

def class_margin(z,target):
    correct=z.gather(1,target[:,None]).squeeze(1)
    others=z.masked_fill(torch.nn.functional.one_hot(target,3).bool(),-torch.inf).logsumexp(-1)
    return nn.functional.softplus(math.log(.85/.15)+.35-correct+others).mean()

def train(a):
    m=read(a.data/"manifest.json");raw=(a.data/"train.json").read_bytes();pr=(a.data/"pairs.json").read_bytes()
    if m["canExecute"] is not False or m["baseTrainSha256"]!=TRAIN or m["basePairsSha256"]!=PAIRS or sha(raw)!=m["trainSha256"] or sha(pr)!=m["pairsSha256"]:raise ValueError("Changed prepared train data")
    rows=json.loads(raw);pairs=json.loads(pr);families=read(a.data/"families.json")
    if canonical(rows[:24078])!=TRAIN or canonical(pairs[:1083])!=PAIRS or len(rows)!=m["trainRows"] or len(pairs)!=m["pairs"] or canonical(families)!=m["trainingFamiliesSha256"] or len(families)<28 or len(pairs)<1123 or len(rows)-24078!=2*(len(pairs)-1083):raise ValueError("Incomplete exact replay or new contrast deck")
    if any(len(r["labels"])!=1 or r["labels"][0] not in LABELS for r in rows):raise ValueError("Invalid train label")
    xs=batch(rows);y=torch.tensor([LABELS.index(r["labels"][0]) for r in rows])
    pos=[];neg=[];intent=[]
    for p in pairs:
        i,j=p["positive"],p["negative"];k=LABELS.index(p["intent"])
        if int(y[i])!=k or int(y[j])!=0 or rows[i]["lang"]!=rows[j]["lang"] or rows[i]["lang"]!=p["lang"]:raise ValueError("Invalid contrast lineage")
        pos.append(i);neg.append(j);intent.append(k)
    pos,neg,intent=map(torch.tensor,(pos,neg,intent))
    net,saved=parent(a.parent);teacher=copy.deepcopy(net).eval();teacher.requires_grad_(False)
    opt=torch.optim.AdamW(net.parameters());opt.load_state_dict(saved["optimizer"])
    for group in opt.param_groups:group["lr"]=.0009
    rng=np.random.default_rng();rng.bit_generator.state=saved["numpyRng"];torch.set_rng_state(saved["torchRng"])
    seen=set();seenPairs=set();steps=saved["steps"];pairCount=0;retained=0;start=time.perf_counter()
    a.out.mkdir(parents=True,exist_ok=False)
    def predict(ix):return net(*(x[ix] for x in xs))
    for epoch in range(EPOCHS):
        parts=np.array_split(rng.permutation(len(rows)),(len(rows)+191)//192);pp=np.array_split(rng.permutation(len(pairs)),len(parts));losses=[]
        for ix,pi in zip(parts,pp):
            seen.update(map(int,ix));z=predict(ix)
            loss=nn.functional.cross_entropy(z,y[ix],weight=torch.tensor([1.25,1.,1.]))+.20*class_margin(z,y[ix])
            with torch.no_grad():old=teacher(*(x[ix] for x in xs));pold=old.softmax(-1);mask=(pold.argmax(-1)==y[ix])&(pold.amax(-1)>=.85)&torch.tensor(ix<24078)
            if bool(mask.any()):
                loss=loss+.35*nn.functional.kl_div(z[mask].log_softmax(-1),pold[mask],reduction="batchmean");retained+=int(mask.sum())
            if len(pi):
                p=predict(pos[pi]);n=predict(neg[pi]);i=intent[pi]
                loss=loss+.30*(class_margin(p,i)+class_margin(n,torch.zeros_like(i)))
                pairCount+=len(pi);seenPairs.update(map(int,pi))
            if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite intent objective")
            opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step();steps+=1;losses.append(float(loss.detach()))
        print("OA_CONTEXT_INDEPENDENT2_EPOCH "+json.dumps({"epoch":epoch+1,"step":steps,"loss":float(np.mean(losses)),"rows":len(seen),"pairs":len(seenPairs)}),flush=True)
    learned=state_hash(net)
    if learned==PARENT or len(seen)!=len(rows) or len(seenPairs)!=len(pairs) or pairCount!=EPOCHS*len(pairs) or retained<=0 or state_hash(teacher)!=PARENT:raise ValueError("Incomplete genuine continuation")
    ck=a.out/"checkpoint.pt";torch.save({"model":net.state_dict(),"optimizer":opt.state_dict(),"steps":steps,"numpyRng":rng.bit_generator.state,"torchRng":torch.get_rng_state(),"trainSha256":m["trainSha256"],"pairsSha256":m["pairsSha256"],"canExecute":False},ck)
    report={"schema":"oa-independent-context-intent-v2","synthetic":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"trainSha256":m["trainSha256"],"pairsSha256":m["pairsSha256"],"parentWeightsSha256":PARENT,"parentCheckpointSha256":CHECK,"confidence":.85,"unknownMaximum":.15,"steps":steps,"additionalSteps":steps-630,"distinctRows":len(seen),"newRows":len(rows)-24078,"distinctPairs":len(seenPairs),"pairPresentations":pairCount,"correctParentRetentionPresentations":retained,"weightsSha256":learned,"checkpointSha256":sha(ck.read_bytes()),"parameters":sum(p.numel() for p in net.parameters()),"elapsedSeconds":round(time.perf_counter()-start,2)}
    write(a.out/"manifest.json",report);print("OA_CONTEXT_INDEPENDENT2_TRAIN "+json.dumps(report),flush=True)

def score(a):
    hm=read(a.held/"manifest.json");raw=(a.held/"inventory.json").read_bytes();m=read(a.out/"manifest.json");ck=a.out/"checkpoint.pt"
    if sha(raw)!=hm["inventorySha256"] or hm["trainSha256"]!=m["trainSha256"] or hm["pairsSha256"]!=m["pairsSha256"] or m["canExecute"] is not False or m["promotionAllowed"] is not False or sha(ck.read_bytes())!=m["checkpointSha256"]:raise ValueError("Changed frozen comparison inputs")
    net=Intent();saved=torch.load(ck,map_location="cpu",weights_only=True);net.load_state_dict(saved["model"],strict=True);net.eval()
    if state_hash(net)!=m["weightsSha256"] or saved["steps"]!=m["steps"]:raise ValueError("Changed learned state")
    prior,_=parent(a.parent);prior.eval()
    unique=sorted({(r["lang"],r["prior"]) for r in json.loads(raw)})
    for name,model,w,c in (("probabilities.json",net,m["weightsSha256"],m["checkpointSha256"]),("parent-probabilities.json",prior,PARENT,CHECK)):
        rows=[]
        with torch.no_grad():
            for i in range(0,len(unique),128):
                chunk=unique[i:i+128];p=model(*batch([{"lang":l,"prior":t} for l,t in chunk])).softmax(-1)
                rows.extend({"lang":l,"prior":t,"probabilities":q.tolist()} for (l,t),q in zip(chunk,p))
        write(a.out/name,{"synthetic":True,"canExecute":False,"weightsSha256":w,"checkpointSha256":c,"inventorySha256":hm["inventorySha256"],"rows":rows})
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--mode",choices=("train","score"),required=True);p.add_argument("--data",type=Path);p.add_argument("--held",type=Path);p.add_argument("--parent",type=Path,required=True);p.add_argument("--out",type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    if a.mode=="train":
        if a.data is None or a.held is not None:raise ValueError("No held input during training")
        train(a)
    else:
        if a.held is None or a.data is not None:raise ValueError("Evaluation only")
        score(a)
if __name__=="__main__":main()
