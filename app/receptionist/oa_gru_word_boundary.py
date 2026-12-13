"""Exact retained 40-band GRU feature capture and matched word-boundary learning.
Research only. No new neural parameters; training opens only the sealed train
archive. Frozen capture uses a predeclared train-only compatibility gate.
"""
import argparse,collections,math,os,shutil
from pathlib import Path
import numpy as np
import torch
from oa_human_corpus import ALPHABET,LANGS,canonical_hash,digest,ids,need,public_features,telephone,textnorm
from oa_human_asr_train import CHALLENGE_PIN,batch
from oa_public_selected_corpus import verify_derived_report
from oa_whisper_pilot_learning import immutable,scan,read,tensor_hash
from oa_whisper_frontend_probe import write
from oa_public_feature_store import sha_array
from oa_acoustic_first_model import Acoustic,objective,decode,valid_mask
from oa_acoustic_first_train import state_hash,new_stats,accumulate,finish,INDEX,CORPUS
from oa_compact_prefix_decode import search,exact_score,string

PARENT="ea91165eed1ef27c5f46c761fb5d705fbe3a4641023b7f946470d3e55831fafe"
WEIGHTS="98ba9257ae8caf158b20aca2c9f025f9220bfad4c58782f69119b93aa492929d"
STATE="59fa50f20f6205a8fa673ba975010d0324bfcbe1d7fbfdfe03692979a8bab64a"
OLD_EVAL="ca71373daac013b4297a2dbe330bbdf4f654e017bef2c32a533f047513d5aeb2"
DIAG="7149113d82ea2aa52dd86856a054cab92caf1b1385092e799fb90e3629f719e6"
TRAIN_INDEX="c658baf8a892ee01d80001c62f2a7a3b43308e3d6bada4b234d7b966e4c9bf75"
ES_RECEIPT="b77e66dccad49611bd6b876cb3ee728c021cd2048d0000a0bc4353f699a5b8df"
ES_SOURCE="a881a25f20839a1fe8870cb7e842457e3148531a4ca66b87a037cbca637f2519"
DIRECT_PARENT="d46ac0dd0863d988e0ca14fdae2e0c3201be6dcca000b9e60ce66ac9bd144fce"
START=3280
STEPS=128
MID=64
SPACE=ALPHABET.index(" ")
SEED=20263417

def parent(a,with_optimizer=False):
    root=a.parent/"oa-acoustic-first";m=read(root/"manifest.json")
    if digest(root/"checkpoint.pt")!=PARENT or digest(root/"weights.pt")!=WEIGHTS or m["checkpointSha256"]!=PARENT or m["stateSha256"]!=STATE or m["weightsSha256"]!=WEIGHTS or m["steps"]!=START or m["parameters"]!=1233444 or m["heldTraining"] is not False or m["canExecute"] is not False or m["promotionAllowed"] is not False or m["index"]!=INDEX or m["corpus"]!=CORPUS:raise ValueError("Changed exact GRU parent")
    q=torch.load(root/"checkpoint.pt",map_location="cpu",weights_only=True);w=torch.load(root/"weights.pt",map_location="cpu",weights_only=True)
    if q["meta"]["steps"]!=START or q["index"]!=INDEX or q["corpus"]!=CORPUS or q["canExecute"] is not False or q["promotionAllowed"] is not False or set(q["model"])!=set(w) or any(not torch.equal(x,q["model"][k]) for k,x in w.items()):raise ValueError("Changed retained optimizer")
    net=Acoustic("conv_gru");net.load_state_dict(w,strict=True)
    if state_hash(net)!=STATE or sum(p.numel() for p in net.parameters())!=1233444:raise ValueError("Changed GRU architecture")
    if not with_optimizer:return net.eval()
    opt=torch.optim.AdamW(net.parameters());opt.load_state_dict(q["optimizer"])
    if len(opt.state)!=60 or tensor_hash(opt.state_dict())!=tensor_hash(q["optimizer"]):raise ValueError("Changed exact GRU AdamW state")
    for g in opt.param_groups:g["lr"]=.0003
    torch.set_rng_state(q["torchRng"])
    return net,opt

def old_rows(a):
    p=a.parent/"oa-acoustic-first/evaluation.json"
    if digest(p)!=OLD_EVAL:raise ValueError("Changed frozen GRU report")
    d=read(p)
    if d["checkpointSha256"]!=PARENT or d["weightsSha256"]!=WEIGHTS or d["heldTraining"] is not False or d["canExecute"] is not False or d["promotionAllowed"] is not False or len(d["rows"])!=690:raise ValueError("Changed frozen GRU identities")
    rows={tuple(r[k] for k in ("cohort","lang","condition","id")):r for r in d["rows"]}
    if len(rows)!=690:raise ValueError("Duplicate frozen identities")
    return rows

def legacy(a):
    original,cfg,_=immutable(a);p=a.legacy/"old-corpus-manifest.json"
    if digest(p)!=CORPUS:raise ValueError("Changed exact derived 40-band corpus")
    d=read(p);verify_derived_report(d,original)
    return d,cfg

def capture(a):
    old=old_rows(a);d,cfg=legacy(a);p=a.diagnosis/"oa-legacy-diagnosis.json"
    if digest(p)!=DIAG:raise ValueError("Changed successful train-only numeric diagnosis")
    z=read(p)
    if z["trainRows"]!=9 or z["heldRows"]!=0 or z["parentStoreSha256"]!=INDEX or z["canExecute"] is not False or z["environment"]!={"OPENBLAS_CORETYPE":"","NPY_DISABLE_CPU_FEATURES":""} or any(os.environ.get(k,"")!=v for k,v in z["environment"].items()) or z["attempts"][0]["matchedRows"]!=9:raise ValueError("Missing exact predeclared train-only profile")
    by={(r["lang"],r["id"]):r for r in d["records"]}
    probes=z["rows"][:6];checked=set()
    for r in probes:
        if r["part"]!="train" or by[(r["lang"],r["id"])]!=r:raise ValueError("Changed train-only probe")
    def phone(r,raw,rate):
        return telephone(raw,rate,int(canonical_hash([r["lang"],r["id"],"phone12db"])[:8],16))
    def check(i,r,pcm,rate,text):
        f=public_features(pcm,rate);t=public_features(phone(r,pcm,rate),8000)
        if f is None or t is None or [sha_array(f),sha_array(t)]!=z["expectedHashes"][i] or sha_array(f)!=r["featureSha256"] or sha_array(t)!=r["telephoneFeatureSha256"]:raise ValueError("Exact train-only numeric preflight failed")
        checked.add(i)
    scan(a,cfg,probes,"train",check)
    if checked!=set(range(6)):raise ValueError("Incomplete compatibility preflight")
    print("OA_GRU_LEGACY_PREFLIGHT 12/12 exact feature hashes",flush=True)
    a.out.mkdir(parents=True,exist_ok=False);folder=a.out/"features";folder.mkdir()
    sealed={};selected=[]
    for l in LANGS:selected.extend(sorted([r for r in d["records"] if r["lang"]==l and r["part"]=="validation"],key=lambda r:canonical_hash([r["id"],"fixed-human-dev-v1"]))[:160])
    if collections.Counter(r["lang"] for r in selected)!={"en":160,"es":119}:raise ValueError("Changed human validation cohort")
    def add(k,f,text,pcm,feature_hash,extra):
        if k not in old or k in sealed or old[k]["reference"]!=text or old[k]["pcmSha256"]!=pcm or f is None or f.dtype!=np.dtype("<f4") or f.ndim!=2 or f.shape[1]!=40 or not np.isfinite(f).all() or sha_array(f)!=feature_hash or need(ids(text))>(len(f)+1)//2:raise ValueError("Changed retained feature or original reference "+str(k))
        name=f"{len(sealed):04d}.npy";path=folder/name;np.save(path,f,allow_pickle=False)
        sealed[k]={**{n:v for n,v in zip(("cohort","lang","condition","id"),k)},"reference":text,"pcmSha256":pcm,"featureSha256":feature_hash,"file":name,"fileSha256":digest(path),"frames":len(f),**extra}
    def human(i,r,raw,rate,t):
        f=public_features(raw,rate);extra={"sourceSha256":r["sourceSha256"],"speaker":r["speaker"],"textSha256":r["textSha256"],"derivedFeatureIdentity":True}
        add(("human",r["lang"],"clean",r["id"]),f,t,r["pcmSha256"],r["featureSha256"],extra)
        if r["telephoneFeatureSha256"] is not None:
            tf=public_features(phone(r,raw,rate),8000)
            add(("human",r["lang"],"telephone",r["id"]),tf,t,r["pcmSha256"],r["telephoneFeatureSha256"],extra)
    scan(a,cfg,selected,"validation",human)
    from oa_sequence import features
    for l in LANGS:
        root=getattr(a,"challenge_"+l);plan=read(root/"plan.json");prior=read(root/"results.json")
        if digest(root/"plan.json")!=CHALLENGE_PIN[l] or len(plan)!=33 or prior["failures"]:raise ValueError("Changed retained clinic plan")
        refs={(r["text"],r["condition"]):r for r in prior["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
        if len(refs)!=66:raise ValueError("Changed clinic reference")
        for chan in ("clean","phone12db"):
            for i,r in enumerate(plan):
                p=root/f"{i}-{chan}.pcm";raw=p.read_bytes();f=features(raw);stored=np.load(root/f"{i}-{chan}.npy",allow_pickle=False)
                if digest(p)!=refs[r["text"],chan]["pcmSha256"] or r["phones"]!=refs[r["text"],chan]["phones"] or f is None or not np.allclose(f,stored,atol=1e-6) or not np.allclose(f,public_features(raw,8000),atol=1e-6):raise ValueError("Changed original clinic feature control")
                # Original clinic workflow recorded PCM and a numerical
                # tolerance, not an independent exact feature digest. Seal
                # its exact current extractor bytes, report this distinction.
                add(("clinic",l,chan,str(i)),f,textnorm(r["text"]),digest(p),sha_array(f),{"derivedFeatureIdentity":False,"retainedStoredFeatureSha256":sha_array(stored),"storedBitwiseEqual":bool(np.array_equal(f,stored))})
    if set(sealed)!=set(old):raise ValueError("Incomplete exact 690 capture")
    rows=[sealed[k] for k in old]
    write(a.out/"index.json",{"schema":"oa-legacy-gru-held-v1","split":"evaluation-only","parent":PARENT,"oldEvaluationSha256":OLD_EVAL,"corpusSha256":CORPUS,"diagnosisSha256":DIAG,"rows":rows,"trainProbeRows":6,"trainFeaturePayloads":0,"heldTraining":False,"canExecute":False})
    write(a.out/"capture.json",{"indexSha256":digest(a.out/"index.json"),"humanExactFeatureRows":558,"clinicSourceVerifiedRows":132,"rows":690,"trainFeaturePayloads":0,"canExecute":False})
    print("OA_GRU_HELD_CAPTURE",read(a.out/"capture.json"),flush=True)

def held(a):
    old=old_rows(a);root=a.archive;idx=read(root/"index.json");c=read(root/"capture.json")
    if c!={"indexSha256":digest(root/"index.json"),"humanExactFeatureRows":558,"clinicSourceVerifiedRows":132,"rows":690,"trainFeaturePayloads":0,"canExecute":False} or idx["schema"]!="oa-legacy-gru-held-v1" or idx["split"]!="evaluation-only" or idx["parent"]!=PARENT or idx["oldEvaluationSha256"]!=OLD_EVAL or idx["corpusSha256"]!=CORPUS or idx["diagnosisSha256"]!=DIAG or idx["heldTraining"] is not False or idx["canExecute"] is not False or idx["trainFeaturePayloads"]!=0 or len(idx["rows"])!=690:raise ValueError("Changed held-only archive")
    if any(p.is_symlink() for p in root.rglob("*")):raise ValueError("Invalid held archive")
    names={"index.json","capture.json"};seen=set();groups=collections.defaultdict(list)
    for r in idx["rows"]:
        k=tuple(r[n] for n in ("cohort","lang","condition","id"));name=r["file"]
        if k in seen or k not in old or any(r[n]!=old[k][n] for n in ("reference","pcmSha256")) or not name.endswith(".npy") or len(name)!=8 or not name[:4].isdigit():raise ValueError("Changed held identity")
        p=root/"features"/name;names.add("features/"+name);f=np.load(p,allow_pickle=False)
        if digest(p)!=r["fileSha256"] or f.dtype!=np.dtype("<f4") or f.shape!=(r["frames"],40) or not np.isfinite(f).all() or sha_array(f)!=r["featureSha256"]:raise ValueError("Changed held feature file")
        groups[k[:3]].append((r,f,old[k]["hypothesis"]));seen.add(k)
    if seen!=set(old) or names!={p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()}:raise ValueError("Incomplete isolated held store")
    return groups,c

def locate(root,name):
    files=[p for p in root.rglob(name) if p.is_file() and not p.is_symlink()]
    if len(files)!=1:raise ValueError("Expected unique sealed file "+name)
    return files[0]

def train_store(a):
    root=a.archive
    if any(p.is_symlink() for p in root.rglob("*")):raise ValueError("Symlink in training-only archive")
    path=locate(root,"index.json");idx=read(path)
    if digest(path)!=TRAIN_INDEX or idx["schema"]!="oa-direct-es-complement-v1" or idx["parent"]!=DIRECT_PARENT or idx["receipt"]!=ES_RECEIPT or idx["source"]!=ES_SOURCE or idx["heldAudioDecoded"] is not False or idx["canExecute"] is not False or len(idx["rows"])!=3558 or digest(locate(root,"profile.json"))!=idx["profileSha256"]:raise ValueError("Changed exact training-only store")
    folder=locate(root,"00000.npz").parent;names=set();seen=set()
    for i,r in enumerate(idx["rows"]):
        rec=r["record"];k=(rec["lang"],rec["id"]);p=folder/r["file"]
        if r["file"]!=f"{i:05d}.npz" or rec["part"]!="train" or k in seen or digest(p)!=r["sha256"] or canonical_hash(string(r["chars"]))!=rec["textSha256"]:raise ValueError("Changed exact train row")
        names.add(r["file"]);seen.add(k)
    if names!={p.name for p in folder.iterdir() if p.is_file()} or collections.Counter(r["record"]["lang"] for r in idx["rows"])!={"en":1779,"es":1779}:raise ValueError("Incomplete train-only feature archive")
    print("OA_GRU_TRAIN_STORE_VERIFIED",len(seen),flush=True)
    return idx,folder

def schedule(idx):
    rows=idx["rows"];chosen={}
    for l in LANGS:
        ids=[i for i,r in enumerate(rows) if r["record"]["lang"]==l and r["record"]["telephoneFeatureSha256"] is not None]
        ids.sort(key=lambda i:(rows[i]["record"]["seconds"],len(rows[i]["chars"]),canonical_hash([rows[i]["record"]["id"],"short-full-gru-v1"])))
        chosen[l]=ids[:2*STEPS]
        if len(chosen[l])!=2*STEPS:raise ValueError("Incomplete short curriculum")
    rng=np.random.default_rng(SEED)
    for l in LANGS:chosen[l]=[chosen[l][int(i)] for i in rng.permutation(len(chosen[l]))]
    order=[chosen["en"][2*j:2*j+2]+chosen["es"][2*j:2*j+2] for j in range(STEPS)]
    if len(set(i for b in order for i in b))!=4*STEPS:raise ValueError("Repeated original in matched curriculum")
    return order

def paired_rows(idx,folder,positions):
    result=[]
    for i in positions:
        v=idx["rows"][i];r=v["record"];p=folder/v["file"]
        if digest(p)!=v["sha256"]:raise ValueError("Changed train payload")
        with np.load(p,allow_pickle=False) as z:
            f,t,y,phones=z["clean"],z["phone"],z["chars"].tolist(),z["phones"].tolist()
        if y!=v["chars"] or phones!=v["phones"] or canonical_hash(string(y))!=r["textSha256"] or not y or any(type(c) is not int or not 1<=c<len(ALPHABET) for c in y):raise ValueError("Changed train targets")
        for x,k in ((f,"featureSha256"),(t,"telephoneFeatureSha256")):
            if x.ndim!=2 or x.shape[1]!=40 or x.dtype!=np.dtype("<f4") or not np.isfinite(x).all() or sha_array(x)!=r[k] or need(y)>(len(x)+1)//2:raise ValueError("Changed train feature or alignment")
            result.append((x,None,y,phones,r))
    return result

def boundary_loss(lp,n,targets):
    # Expected number of collapsed space emissions under independent CTC
    # frame marginals. Blank separates repeats; no target at inference.
    p=lp[:,:,SPACE].exp();prior=torch.cat((torch.zeros_like(p[:,:1]),p[:,:-1]),1)
    estimate=(p*(1-prior)*valid_mask(n,p.shape[1])).sum(1)
    goal=torch.tensor([y.count(SPACE) for y in targets],device=lp.device,dtype=lp.dtype)
    return torch.nn.functional.smooth_l1_loss((estimate-goal)/(goal+1),torch.zeros_like(goal))

def update(net,opt,idx,folder,pos,order,kind):
    rr=paired_rows(idx,folder,order[pos]);net.train();f,n,_=batch(rr);lp,k=net(f,n);targets=[r[2] for r in rr]
    c=objective(lp,k,targets);b=boundary_loss(lp,k,targets);loss=c+(.15*b if kind=="boundary" else 0.*b)
    if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite matched objective")
    opt.zero_grad(set_to_none=True);loss.backward();norm=torch.nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
    return {"ctc":float(c.detach()),"wordBoundary":float(b.detach()),"loss":float(loss.detach()),"gradientNorm":float(norm)}

def snapshot(a,net,opt,kind,pos,order,history,parity):
    root=a.out;name=kind+("-final" if pos==STEPS else "-midpoint");path=root/(name+".pt")
    data={"schema":"oa-gru-word-boundary-v1","kind":kind,"parent":PARENT,"trainIndexSha256":TRAIN_INDEX,"scheduleSha256":canonical_hash(order),"position":pos,"steps":START+pos,"seen":[i for b in order[:pos] for i in b],"history":history,"model":net.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"stateSha256":state_hash(net),"optimizerSha256":tensor_hash(opt.state_dict()),"exactNextStepRecovery":parity,"heldTraining":False,"canExecute":False,"promotionAllowed":False}
    torch.save(data,path)
    report={k:v for k,v in data.items() if k not in ("model","optimizer","rng","seen","history")}
    report.update({"checkpointSha256":digest(path),"distinctRows":len(data["seen"]),"pairedPresentations":2*len(data["seen"]),"parameters":sum(p.numel() for p in net.parameters()),"meanLoss":sum(z["loss"] for z in history)/len(history)})
    write(root/(name+".json"),report);print("OA_GRU_BOUNDARY_CHECKPOINT",report,flush=True)
    return report

def train(a,resume):
    idx,folder=train_store(a);order=schedule(idx)
    if not resume:
        a.out.mkdir(parents=True,exist_ok=False)
        write(a.out/"schedule.json",{"order":order,"trainIndexSha256":TRAIN_INDEX,"scheduleSha256":canonical_hash(order),"selected":[idx["rows"][i]["record"] for b in order for i in b],"heldTraining":False,"canExecute":False})
    elif read(a.out/"schedule.json")["order"]!=order:raise ValueError("Changed matched curriculum")
    for kind in ("control","boundary"):
        net,opt=parent(a,True);pos=0;history=[];parity=False
        if resume:
            p=a.out/(kind+"-midpoint.pt");m=read(a.out/(kind+"-midpoint.json"));s=torch.load(p,map_location="cpu",weights_only=True)
            if digest(p)!=m["checkpointSha256"] or s["parent"]!=PARENT or s["kind"]!=kind or s["position"]!=MID or s["steps"]!=START+MID or s["trainIndexSha256"]!=TRAIN_INDEX or s["scheduleSha256"]!=canonical_hash(order) or s["seen"]!=[i for b in order[:MID] for i in b] or len(s["history"])!=MID or s["heldTraining"] is not False or s["canExecute"] is not False or s["promotionAllowed"] is not False or tensor_hash(s["optimizer"])!=s["optimizerSha256"]:raise ValueError("Changed exact midpoint")
            net.load_state_dict(s["model"],strict=True);opt.load_state_dict(s["optimizer"]);torch.set_rng_state(s["rng"])
            if state_hash(net)!=s["stateSha256"]:raise ValueError("Changed midpoint model")
            history=s["history"];pos=MID;w=read(a.out/(kind+"-witness.json"))
            z=update(net,opt,idx,folder,pos,order,kind)
            if w!={"metrics":z,"stateSha256":state_hash(net),"optimizerSha256":tensor_hash(opt.state_dict()),"rngSha256":tensor_hash(torch.get_rng_state()),"midpointSha256":digest(p)}:raise ValueError("Exact GRU next-update restoration failed")
            history.append(z);pos+=1;parity=True
        while pos<(STEPS if resume else MID):
            history.append(update(net,opt,idx,folder,pos,order,kind));pos+=1
            if pos%16==0:print("OA_GRU_WORD_BOUNDARY_STEP",kind,pos,history[-1],flush=True)
        m=snapshot(a,net,opt,kind,pos,order,history,parity)
        if m["stateSha256"]==STATE or m["parameters"]!=1233444 or m["distinctRows"]!=4*pos:raise ValueError("Incomplete actual same-capacity learning")
        if not resume:
            z=update(net,opt,idx,folder,pos,order,kind)
            write(a.out/(kind+"-witness.json"),{"metrics":z,"stateSha256":state_hash(net),"optimizerSha256":tensor_hash(opt.state_dict()),"rngSha256":tensor_hash(torch.get_rng_state()),"midpointSha256":m["checkpointSha256"]})

def candidate(a,kind):
    root=a.candidates;p=root/(kind+"-final.pt");m=read(root/(kind+"-final.json"));s=torch.load(p,map_location="cpu",weights_only=True)
    if digest(p)!=m["checkpointSha256"] or s["schema"]!="oa-gru-word-boundary-v1" or s["kind"]!=kind or s["parent"]!=PARENT or s["trainIndexSha256"]!=TRAIN_INDEX or s["position"]!=STEPS or s["steps"]!=START+STEPS or s["exactNextStepRecovery"] is not True or s["heldTraining"] is not False or s["canExecute"] is not False or s["promotionAllowed"] is not False or m["distinctRows"]!=512 or m["parameters"]!=1233444 or tensor_hash(s["optimizer"])!=s["optimizerSha256"]:raise ValueError("Changed completed matched arm")
    net=Acoustic("conv_gru");net.load_state_dict(s["model"],strict=True)
    if state_hash(net)!=s["stateSha256"] or state_hash(net)!=m["stateSha256"]:raise ValueError("Changed candidate model")
    return net.eval()

@torch.no_grad()
def evaluate(a):
    groups,c=held(a);net=parent(a) if a.kind=="parent" else candidate(a,a.kind);initial=state_hash(net)
    rows=[];metrics={};all_stats={k:new_stats() for k in ("greedy","beam")}
    for group,items in groups.items():
        g={k:new_stats() for k in all_stats}
        for j in range(0,len(items),8):
            b=items[j:j+8];f,n,_=batch([(f,None,[],[],r) for r,f,_ in b]);lp,k=net(f,n);greedy=decode(lp,k)
            for i,(r,_,old) in enumerate(b):
                if a.kind=="parent" and greedy[i]!=old:raise ValueError("Changed original greedy control "+r["id"])
                z=lp[i,:int(k[i])].numpy().astype(np.float64);p,_=search(z);beam=string(p)
                row={**r,"greedy":greedy[i],"beam":beam,"beamAcousticLogP":exact_score(z,p)}
                for mode in g:
                    accumulate(g[mode],r["reference"],row[mode]);accumulate(all_stats[mode],r["reference"],row[mode])
                rows.append(row)
        metrics[":".join(group)]={mode:finish(v) for mode,v in g.items()}
        print("OA_GRU_PREFIX_GROUP",a.kind,group,metrics[":".join(group)],flush=True)
    if len(rows)!=690 or state_hash(net)!=initial:raise ValueError("Incomplete frozen GRU comparison")
    a.out.mkdir(parents=True,exist_ok=False)
    write(a.out/"evaluation.json",{"schema":"oa-gru-word-boundary-frozen-v1","kind":a.kind,"stateSha256":initial,"heldIndexSha256":c["indexSha256"],"parent":PARENT,"groups":metrics,"overall":{mode:finish(v) for mode,v in all_stats.items()},"rows":rows,"heldTraining":False,"canExecute":False,"promotionAllowed":False,"limitations":"Exposed retained development cohorts, not independent blind speakers; clinic current feature bytes sealed, original clinic only recorded tolerance. No reference supplied to decoder."})

def test():
    # Perfect path with two space emissions separated by blank.
    a=torch.full((1,5,len(ALPHABET)),-30.);a[0,0,SPACE]=0;a[0,1,SPACE]=0;a[0,2,0]=0;a[0,3,SPACE]=0;a[0,4,0]=0
    a=a.log_softmax(-1).requires_grad_();v=boundary_loss(a,torch.tensor([4]),[[2,SPACE,3,SPACE,4]]);assert float(v.detach())<1e-10
    b=torch.zeros((1,5,len(ALPHABET)),requires_grad=True);loss=boundary_loss(b.log_softmax(-1),torch.tensor([4]),[[2,SPACE,3,SPACE,4]]);loss.backward();assert float(loss)>0 and torch.isfinite(b.grad).all() and float(b.grad[0,4].abs().sum())==0
    print("OA_GRU_BOUNDARY_TEST passed",flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--phase",choices=("test","capture","first","finish","evaluate"),required=True);p.add_argument("--kind",choices=("parent","control","boundary"),default="parent")
    for k in ("parent","legacy","diagnosis","pilot","sources","cache","challenge_en","challenge_es","archive","out","candidates"):p.add_argument("--"+k,type=Path)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="test":test()
    elif a.phase=="capture":capture(a)
    elif a.phase=="evaluate":evaluate(a)
    else:
        if any(getattr(a,k) is not None for k in ("legacy","diagnosis","pilot","sources","cache","challenge_en","challenge_es","candidates")):raise ValueError("Train-only job rejects held inputs")
        train(a,a.phase=="finish")
if __name__=="__main__":main()
