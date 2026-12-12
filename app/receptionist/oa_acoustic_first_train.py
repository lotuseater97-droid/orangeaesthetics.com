"""Independent randomly initialized acoustic-first experiment on exact retained
24 h public pilot. Train-only memorization gate, then full clean and telephone
epochs, with exact checkpoint restoration. No held-driven tuning/promotion.
"""
import argparse,hashlib,json,math,time
from pathlib import Path
from collections import Counter
import numpy as np
import torch
from oa_acoustic_first_model import Acoustic,objective,decode,edits
from oa_human_asr_train import load_base,batch,GUIDED,CHALLENGE_PIN,V4_PIN,V5_PIN
from oa_human_corpus import ALPHABET,LANGS,prior_exclusions,digest,canonical_hash,textnorm,ids,public_features
from oa_public_selected_corpus import build_selected,PILOT_CORPUS,PILOT_SOURCE
from oa_public_next_reuse import reusable,reopen
from oa_sequence import features
INDEX="6c4c6851d4ad4a70643aeb80c39b93431455ba61af1b76ef2fb0e9cb05c1090c"
CORPUS="aaf566ffa231bfe1ac77f8c18e73a41870a7583c400a741981695279181afd18"
SEED=20262201
CONTROL_STEPS=512
ROWS={"en":3327,"es":2825}

def write(path,x):path.write_text(json.dumps(x,ensure_ascii=False,indent=2,allow_nan=False),encoding="utf8")
def state_hash(net):
    h=hashlib.sha256()
    for k,v in net.state_dict().items():
        h.update(k.encode());h.update(v.detach().cpu().contiguous().numpy().tobytes())
    return h.hexdigest()
def new_stats():
    return {"rows":0,"words":0,"wordEdits":0,"substitutions":0,"deletions":0,"insertions":0,"chars":0,"charEdits":0,"exact":0,"empty":0}
def accumulate(g,ref,hyp):
    e,s,d,i=edits(ref.split(),hyp.split());g["rows"]+=1;g["words"]+=len(ref.split());g["wordEdits"]+=e;g["substitutions"]+=s;g["deletions"]+=d;g["insertions"]+=i
    g["chars"]+=len(ref);g["charEdits"]+=edits(ref,hyp)[0];g["exact"]+=int(ref==hyp);g["empty"]+=int(not hyp.strip())
def finish(g):
    if not g["words"] or not g["chars"]:raise ValueError("Missing reference")
    return {**g,"WER":g["wordEdits"]/g["words"],"CER":g["charEdits"]/g["chars"]}
def compare(net,rows,phone):
    net.eval();g=new_stats();out=[]
    with torch.no_grad():
        for j in range(0,len(rows),8):
            rr=rows[j:j+8];f,n,l=batch(rr,phone);z,n=net(f,n);hyp=decode(z,n)
            for r,h in zip(rr,hyp):
                t="".join(ALPHABET[c] for c in r[2]);accumulate(g,t,h)
                out.append({"lang":r[4]["lang"],"id":r[4]["id"],"pcmSha256":r[4]["pcmSha256"],"reference":t,"hypothesis":h})
    return finish(g),out

def control_locations(pools):
    # All twelve controls are already accepted train recordings. Deterministic
    # short utterances from six source-distinct speakers per language.
    result={}
    for l,pool in pools.items():
        candidates=sorted(range(len(pool)),key=lambda i:(pool[i][4]["seconds"],canonical_hash([pool[i][4]["id"],"acoustic-control-v1"])))
        speakers=set();chosen=[]
        for i in candidates:
            r=pool[i]
            if r[4]["part"]!="train":raise ValueError("Nontraining row")
            if r[4]["speaker"] in speakers or len(r[2])<3:continue
            chosen.append(i);speakers.add(r[4]["speaker"])
            if len(chosen)==6:break
        if len(chosen)!=6:raise ValueError("Incomplete train-only control")
        result[l]=chosen
    return result
def train_step(net,opt,rows,phone):
    net.train();f,n,l=batch(rows,phone);z,n=net(f,n);loss=objective(z,n,[r[2] for r in rows])
    opt.zero_grad(set_to_none=True);loss.backward()
    norm=torch.nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True)
    opt.step()
    return float(loss.detach()),float(norm)
def make_batches(pools,rng):
    # Every accepted pilot training row once per epoch. Randomize order within
    # duration buckets to limit padded-frame compute without excluding speakers.
    pairs=[(l,i,r[4]["seconds"]) for l,p in pools.items() for i,r in enumerate(p)]
    buckets={}
    for l,i,sec in pairs:buckets.setdefault(int(sec//2),[]).append((l,i))
    result=[]
    for k in sorted(buckets):
        a=buckets[k];order=rng.permutation(len(a));size=8 if k<5 else 4
        result.extend([[a[int(i)] for i in order[j:j+size]] for j in range(0,len(a),size)])
    return [result[int(i)] for i in rng.permutation(len(result))]
def save(a,net,opt,rng,meta):
    tmp=a.out/"checkpoint.tmp";path=a.out/"checkpoint.pt"
    torch.save({"schema":"oa-acoustic-first-v1","kind":a.kind,"canExecute":False,"promotionAllowed":False,"index":INDEX,"corpus":CORPUS,"model":net.state_dict(),"optimizer":opt.state_dict(),"rng":rng.bit_generator.state,"torchRng":torch.get_rng_state(),"meta":meta},tmp);tmp.replace(path)
    torch.save(net.state_dict(),a.out/"weights.pt")
    report={**meta,"schema":"oa-acoustic-first-v1","kind":a.kind,"diagnosticOnly":True,"publicHumanASROnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"heldTraining":False,"noPretrainedModel":True,"index":INDEX,"corpus":CORPUS,"parameters":sum(p.numel() for p in net.parameters()),"weightsSha256":digest(a.out/"weights.pt"),"stateSha256":state_hash(net),"checkpointSha256":digest(path)}
    write(a.out/"manifest.json",report)
    print("OA_ACOUSTIC_FIRST_CHECKPOINT "+json.dumps(report,allow_nan=False),flush=True)
def load(a,net,opt,rng):
    m=json.loads((a.out/"manifest.json").read_text())
    path=a.out/"checkpoint.pt"
    if digest(path)!=a.resume_sha or m["checkpointSha256"]!=a.resume_sha or m["weightsSha256"]!=digest(a.out/"weights.pt"):raise ValueError("Changed checkpoint bytes")
    q=torch.load(path,map_location="cpu",weights_only=True)
    if q["kind"]!=a.kind or q["schema"]!="oa-acoustic-first-v1" or q["index"]!=INDEX or q["corpus"]!=CORPUS or q["canExecute"] is not False or q["promotionAllowed"] is not False:raise ValueError("Changed training lineage")
    w=torch.load(a.out/"weights.pt",map_location="cpu",weights_only=True)
    if set(w)!=set(q["model"]) or any(not torch.equal(x,q["model"][k]) for k,x in w.items()):raise ValueError("Changed checkpoint weights")
    net.load_state_dict(q["model"],strict=True);opt.load_state_dict(q["optimizer"]);torch.set_rng_state(q["torchRng"]);rng.bit_generator.state=q["rng"]
    if state_hash(net)!=m["stateSha256"]:raise ValueError("Changed recovered state")
    print("OA_ACOUSTIC_FIRST_RESTORED "+json.dumps({"sha256":a.resume_sha,"step":q["meta"]["steps"],"epoch":q["meta"]["epochs"]}),flush=True)
    return q["meta"]
def setup(a):
    # Load only to validate retained exclusion and token lineage, then discard
    # all previous learned weights before constructing a fresh acoustic model.
    old,bm=load_base(a.prior);del old
    if digest(a.guided/"split.json")!=GUIDED or digest(a.pilot/"corpus-manifest.json")!=PILOT_CORPUS or digest(a.sources)!=PILOT_SOURCE:raise ValueError("Changed approved pilot")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"))
    store=reusable(a.store,bm["tokens"],a.reference,"old",INDEX,lambda:build_selected(a.pilot,a.sources,a.cache,a.store,bm["tokens"],blocked))
    if digest(store.root/"corpus-manifest.json")!=CORPUS:raise ValueError("Changed exact retained corpus")
    return store
def training(a,store):
    pools={l:store.groups[(l,"train")] for l in LANGS}
    if {l:len(p) for l,p in pools.items()}!=ROWS:raise ValueError("Changed pilot train rows")
    net=Acoustic(a.kind);opt=torch.optim.AdamW(net.parameters(),lr=.0015,weight_decay=.001)
    rng=np.random.default_rng(SEED)
    loc=control_locations(pools);controls={l:[pools[l][i] for i in loc[l]] for l in LANGS}
    control_ids={l:[r[4]["id"] for r in v] for l,v in controls.items()}
    if a.resume_sha:
        meta=load(a,net,opt,rng)
        if meta["controlIds"]!=control_ids or meta["epochs"]!=1 or meta["controlGate"] is not True:raise ValueError("Unexpected resume phase")
    else:
        a.out.mkdir(parents=True,exist_ok=False)
        initial=state_hash(net);steps=0;results={}
        before={l:compare(net,rows,False)[0] for l,rows in controls.items()}
        for i in range(CONTROL_STEPS):
            rows=controls["en"]+controls["es"]
            loss,norm=train_step(net,opt,rows,False);steps+=1
            if steps%64==0:
                results={l:compare(net,v,False)[0] for l,v in controls.items()}
                print("OA_ACOUSTIC_FIRST_CONTROL "+json.dumps({"steps":steps,"loss":loss,"gradientNorm":norm,"scores":results}),flush=True)
                if all(g["CER"]<=.05 and g["WER"]<=.20 and g["empty"]==0 and g["exact"]>=3 for g in results.values()):break
        gate=bool(results) and all(g["CER"]<=.05 and g["WER"]<=.20 and g["empty"]==0 and g["exact"]>=3 for g in results.values())
        if initial==state_hash(net):raise ValueError("No actual control learning")
        meta={"initialStateSha256":initial,"controlIds":control_ids,"controlSteps":steps,"controlBefore":before,"controlAfter":results,"controlGate":gate,"steps":steps,"epochs":0,"epochCoverage":[],"distinctUsedHours":{l:sum(r[4]["seconds"] for r in v)/3600 for l,v in controls.items()}}
        save(a,net,opt,rng,meta)
        if not gate:return
    # Exact same coverage curriculum for both candidates: first clean then
    # telephone. Every row gets the primary CTC objective; no first-row-only
    # auxiliary losses. Phone augmentation does not count as additional hours.
    epoch=meta["epochs"];phone=bool(epoch);seen={l:set() for l in LANGS};losses=[];start=time.perf_counter()
    for locs in make_batches(pools,rng):
        rr=[pools[l][i] for l,i in locs]
        if any(r[4]["part"]!="train" or phone and r[1] is None for r in rr):raise ValueError("Invalid epoch train channel")
        loss,norm=train_step(net,opt,rr,phone);losses.append(loss);meta["steps"]+=1
        for l,i in locs:
            if i in seen[l]:raise ValueError("Duplicate epoch row")
            seen[l].add(i)
        if len(losses)%128==0:print("OA_ACOUSTIC_FIRST_EPOCH_PROGRESS "+json.dumps({"epoch":epoch+1,"steps":meta["steps"],"loss":loss,"rows":{l:len(v) for l,v in seen.items()}}),flush=True)
    if any(len(seen[l])!=ROWS[l] for l in LANGS):raise ValueError("Incomplete epoch coverage")
    coverage={l:{"rows":len(seen[l]),"idsSha256":canonical_hash([pools[l][i][4]["id"] for i in sorted(seen[l])]),"hours":sum(pools[l][i][4]["seconds"] for i in seen[l])/3600} for l in LANGS}
    meta["epochCoverage"].append({"epoch":epoch+1,"channel":"telephone" if phone else "clean","pools":coverage,"meanLoss":float(np.mean(losses)),"elapsedSeconds":round(time.perf_counter()-start,2)})
    meta["epochs"]+=1;meta["distinctUsedHours"]={l:v["hours"] for l,v in coverage.items()}
    save(a,net,opt,rng,meta)
def evaluation(a,store):
    net=Acoustic(a.kind);opt=torch.optim.AdamW(net.parameters());rng=np.random.default_rng(SEED)
    meta=load(a,net,opt,rng)
    if meta["controlGate"] is not True or meta["epochs"]!=2:raise ValueError("Evaluation requires completed two-channel training")
    report={};pred=[]
    for l in LANGS:
        pool=sorted(store.groups[(l,"validation")],key=lambda r:canonical_hash([r[4]["id"],"fixed-human-dev-v1"]))[:160]
        for chan in ("clean","telephone"):
            rows=[r for r in pool if chan=="clean" or r[1] is not None]
            report[l+":"+chan],p=compare(net,rows,chan=="telephone");pred.extend({**r,"condition":chan,"cohort":"human"} for r in p)
    for l in LANGS:
        root=getattr(a,"challenge_"+l)
        plan=json.loads((root/"plan.json").read_text());old=json.loads((root/"results.json").read_text())
        if digest(root/"plan.json")!=CHALLENGE_PIN[l] or len(plan)!=33 or old["failures"]:raise ValueError("Changed clinic plan")
        ref={(r["text"],r["condition"]):r for r in old["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
        if len(ref)!=66:raise ValueError("Changed clinic reference")
        for chan in ("clean","phone12db"):
            rows=[]
            for i,r in enumerate(plan):
                p=root/f"{i}-{chan}.pcm";pcm=p.read_bytes();f=features(pcm);stored=np.load(root/f"{i}-{chan}.npy",allow_pickle=False)
                if digest(p)!=ref[r["text"],chan]["pcmSha256"] or r["phones"]!=ref[r["text"],chan]["phones"] or f is None or not np.allclose(f,stored,atol=1e-6) or not np.allclose(f,public_features(pcm,8000),atol=1e-6):raise ValueError("Changed clinic feature identity")
                rows.append((f,None,ids(textnorm(r["text"])),[],{"lang":l,"id":str(i),"pcmSha256":digest(p)}))
            report["clinic:"+l+":"+chan],p=compare(net,rows,False);pred.extend({**r,"condition":chan,"cohort":"clinic"} for r in p)
    if len(pred)!=690:raise ValueError("Incomplete identical evaluation")
    write(a.out/"evaluation.json",{"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"heldTraining":False,"weightsSha256":digest(a.out/"weights.pt"),"checkpointSha256":a.resume_sha,"groups":report,"rows":pred,"limitations":"CTC consumes a bounded recording, no AR EOS metric. This is not proof of streaming endpoint detection or conversational readiness. Retained development cohorts are not blind tests."})
    print("OA_ACOUSTIC_FIRST_EVALUATION "+json.dumps(report,allow_nan=False),flush=True)
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    p.add_argument("--kind",choices=("conformer","conv_gru"),required=True);p.add_argument("--mode",choices=("train","evaluate"),required=True);p.add_argument("--resume_sha")
    for k in ("prior","guided","sources","cache","store","pilot","reference","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    store=setup(a)
    if a.mode=="train":training(a,store)
    else:
        if not a.resume_sha:raise ValueError("Exact frozen model digest required")
        evaluation(a,store)
if __name__=="__main__":main()
