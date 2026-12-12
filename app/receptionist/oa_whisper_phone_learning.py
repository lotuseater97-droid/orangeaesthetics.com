"""Continue the completed native16 pilot on paired clean and telephone speech.
All original clean feature bytes, parent optimizer, original identities and
schedule remain pinned. Telephone features have a new independent index.
Training-only preparation; separate frozen evaluation; no promotion.
"""
import argparse,math,shutil
from collections import Counter
from pathlib import Path
import numpy as np
import torch
from oa_human_corpus import LANGS,digest,canonical_hash,ids,need,telephone
from oa_whisper_frontend_probe import Encoder,features,sha_bytes,state_hash,write
from oa_acoustic_first_model import objective
from oa_whisper_pilot_learning import immutable,control,scan,store,training_batch,pad,tensor_hash,read,evaluation,TRAIN_ROWS,TRAIN_HOURS,MID

PARENT="64c6cfa6881ad4b9f31611d9eb0db7fe915d97e1ad286070e616885fc1f9cb58"
PARENT_STATE="a09a23225a1cdf391e16dae195532d45ae8b122e5cab1d76d28bebc1d91497f8"
PARENT_OPT="274877f14ad27c350bdc66c10252ae6924618446858d6d6dfa3b4da10bfaa91f"
PARENT_REPORT="52a0eefb4005897c0a1b91aa9b43e8e0558dc29662f21fd60adbe60cc99c84d6"
INDEX="39fe697c0b73a427b495bcaabc227d17c839113a7f5b57b0089484c11e583901"
PROFILE="78d21af9e128393adb6a0c04050aa1746b5c4d5dfe567a733025fffe69eb4c08"
STEPS=1723

def parent(a):
    p=a.parent/"final.pt";m=a.parent/"final-manifest.json"
    for f,pin in ((p,PARENT),(m,PARENT_REPORT),(a.parent/"train-index.json",INDEX),(a.parent/"frontend-profile.json",PROFILE)):
        if digest(f)!=pin:raise ValueError("Changed exact native16 pilot parent")
    m=read(m)
    if (m["mode"]!="native16" or m["stateSha256"]!=PARENT_STATE or m["optimizerStateSha256"]!=PARENT_OPT or
        m["steps"]!=STEPS or m["position"]!=1211 or m["distinctRows"]!=TRAIN_ROWS or
        m["completeEpoch"] is not True or m["exactNextStepRecovery"] is not True or m["heldTraining"] is not False or
        m["canExecute"] is not False or m["promotionAllowed"] is not False or m["trainIndexSha256"]!=INDEX):
        raise ValueError("Incomplete native16 learning parent")
    return m

def prepare(a):
    parent(a);_,cfg,original=immutable(a)
    control(a);a.out.mkdir(parents=True,exist_ok=False);a.store.mkdir(parents=True,exist_ok=False)
    for n in ("train-index.json","prepared.json","frontend-profile.json"):shutil.copyfile(a.parent/n,a.out/n)
    index,_=store(a);phone=[None]*len(original)
    def consume(i,r,pcm,rate,text):
        row=index["rows"][i];clean=features(pcm,rate,"native16").numpy().astype("<f4")
        if rate!=row["originalRate"] or ids(text)!=row["target"] or sha_bytes(clean.tobytes())!=row["newFeatureSha256"]:
            raise ValueError("Exact previously learned clean features not reproduced: "+r["lang"]+":"+r["id"])
        p=a.store/row["featureFile"];np.save(p,clean,allow_pickle=False)
        if digest(p)!=row["featureFileSha256"]:raise ValueError("Changed sealed clean feature file")
        if r["telephoneFeatureSha256"] is None:raise ValueError("Missing accepted telephone original")
        seed=int(canonical_hash([r["lang"],r["id"],"phone12db"])[:8],16)
        raw=telephone(pcm,rate,seed);f=features(raw,8000,"native16").numpy().astype("<f4")
        if need(row["target"])>(len(f)+1)//2 or not np.isfinite(f).all():raise ValueError("Telephone alignment failure")
        n=f"phone-{i:05d}.npy";p=a.store/n;np.save(p,f,allow_pickle=False)
        phone[i]={"lang":r["lang"],"id":r["id"],"originalPcmSha256":r["pcmSha256"],"pcmSha256":sha_bytes(raw),"featureSha256":sha_bytes(f.tobytes()),"featureFileSha256":digest(p),"file":n,"frames":len(f)}
    scan(a,cfg,original,"train",consume)
    if any(r is None for r in phone):raise ValueError("Incomplete paired training store")
    write(a.out/"phone-index.json",{"schema":"oa-native16-paired-phone-v1","parent":PARENT,"cleanIndex":INDEX,"profile":PROFILE,"condition":"8k-mulaw-12db","heldAudioDecoded":False,"canExecute":False,"rows":phone})
    write(a.out/"phone-prepared.json",{"indexSha256":digest(a.out/"phone-index.json"),"rows":len(phone),"steps":len(index["schedule"]),"cleanReplay":True,"canExecute":False})

def get_store(a):
    parent(a);index,prep=store(a);q=read(a.out/"phone-index.json");m=read(a.out/"phone-prepared.json")
    if (digest(a.out/"phone-index.json")!=m["indexSha256"] or q["schema"]!="oa-native16-paired-phone-v1" or q["parent"]!=PARENT or q["cleanIndex"]!=INDEX or q["profile"]!=PROFILE or
        q["heldAudioDecoded"] is not False or q["canExecute"] is not False or q["condition"]!="8k-mulaw-12db" or m["cleanReplay"] is not True or
        len(q["rows"])!=len(index["rows"]) or m["rows"]!=len(index["rows"]) or m["steps"]!=len(index["schedule"])):
        raise ValueError("Changed paired store")
    for i,(p,r) in enumerate(zip(q["rows"],index["rows"])):
        if p["lang"]!=r["lang"] or p["id"]!=r["id"] or p["originalPcmSha256"]!=r["pcmSha256"] or p["file"]!=f"phone-{i:05d}.npy":raise ValueError("Changed paired original")
    return index,prep,q,m

def phone_batch(a,q,loc):
    fs=[]
    for i in loc:
        r=q["rows"][i];p=a.store/r["file"]
        if digest(p)!=r["featureFileSha256"]:raise ValueError("Changed phone feature file")
        f=np.load(p,allow_pickle=False)
        if f.dtype!=np.float32 or f.shape!=(r["frames"],80) or sha_bytes(f.astype("<f4",copy=False).tobytes())!=r["featureSha256"] or not np.isfinite(f).all():raise ValueError("Changed phone feature payload")
        fs.append(torch.from_numpy(f))
    return pad(fs)

def paired_update(net,opt,clean,phone,lr):
    # Equal original-level clean/telephone exposure. Accumulate two gradients
    # without retaining two activation graphs. One actual update per batch.
    for group in opt.param_groups:group["lr"]=lr
    net.train();opt.zero_grad(set_to_none=True)
    x,n,y=clean;v,k=phone
    lp,no=net(x,n);c=objective(lp,no,y);(.5*c).backward()
    lp,no=net(v,k);p=objective(lp,no,y);(.5*p).backward()
    norm=torch.nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
    return {"cleanLoss":float(c.detach()),"phoneLoss":float(p.detach()),"gradientNorm":float(norm),"lr":lr}

def update(a,index,q,net,opt,pos):
    loc=index["schedule"][pos]
    lr=.0005+.00025*min(1.,(pos+1)/64) if pos<64 else .00075-.00035*(pos-64)/max(1,len(index["schedule"])-64)
    return paired_update(net,opt,training_batch(a,index,loc),phone_batch(a,q,loc),lr)

def snapshot(a,index,m,net,opt,pos,losses,parity,name):
    seen=[i for loc in index["schedule"][:pos] for i in loc]
    if len(seen)!=len(set(seen)):raise ValueError("Repeated original")
    q={"schema":"oa-native16-paired-phone-learning-v1","mode":"native16","parentCheckpointSha256":PARENT,"parentStateSha256":PARENT_STATE,"trainIndexSha256":INDEX,"phoneIndexSha256":m["indexSha256"],"position":pos,"steps":STEPS+pos,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"seen":seen,"losses":losses,"exactNextStepRecovery":parity,"heldTraining":False,"canExecute":False,"promotionAllowed":False}
    path=a.out/(name+".pt");tmp=path.with_suffix(".tmp");torch.save(q,tmp);tmp.replace(path)
    report={k:v for k,v in q.items() if k not in ("model","optimizer","torchRng","seen","losses")}
    report.update({"checkpointSha256":digest(path),"distinctRows":dict(Counter(index["rows"][i]["lang"] for i in seen)),"distinctUsedHours":{l:math.fsum(index["rows"][i]["seconds"] for i in seen if index["rows"][i]["lang"]==l)/3600 for l in LANGS},"pairedPresentations":2*len(seen),"completeEpoch":pos==len(index["schedule"]),"meanCleanLoss":sum(z["cleanLoss"] for z in losses)/len(losses),"meanPhoneLoss":sum(z["phoneLoss"] for z in losses)/len(losses),"newGlobalUsedHours":0})
    write(a.out/(name+"-manifest.json"),report);print("OA_NATIVE_PHONE_CHECKPOINT",report,flush=True);return report

def train(a,resume):
    index,prep,q,m=get_store(a);net=Encoder();opt=torch.optim.AdamW(net.parameters())
    pos=0;losses=[];parity=False
    if resume:
        p=a.out/"midpoint.pt";report=read(a.out/"midpoint-manifest.json")
        if digest(p)!=report["checkpointSha256"] or report["position"]!=MID:raise ValueError("Changed interrupted phone checkpoint")
        s=torch.load(p,map_location="cpu",weights_only=True);pos=s["position"];losses=s["losses"]
        if pos!=MID or s["steps"]!=STEPS+MID or s["parentCheckpointSha256"]!=PARENT or s["phoneIndexSha256"]!=m["indexSha256"] or s["seen"]!=[i for loc in index["schedule"][:MID] for i in loc] or len(losses)!=MID:
            raise ValueError("Changed exact interrupted coverage")
    else:
        s=torch.load(a.parent/"final.pt",map_location="cpu",weights_only=True)
        if s["steps"]!=STEPS or s["stateSha256"]!=PARENT_STATE or s["optimizerStateSha256"]!=PARENT_OPT or s["seen"]!=[i for loc in index["schedule"] for i in loc]:raise ValueError("Changed final native optimizer")
    if s["heldTraining"] is not False or s["canExecute"] is not False or s["promotionAllowed"] is not False or tensor_hash(s["optimizer"])!=s["optimizerStateSha256"]:raise ValueError("Invalid saved optimizer")
    net.load_state_dict(s["model"],strict=True);opt.load_state_dict(s["optimizer"]);torch.set_rng_state(s["torchRng"])
    if state_hash(net)!=s["stateSha256"]:raise ValueError("Changed learned tensors")
    if resume:
        w=read(a.out/"next-step-witness.json");z=update(a,index,q,net,opt,pos)
        if w["checkpointSha256"]!=report["checkpointSha256"] or w["position"]!=MID+1 or z!=w["metrics"] or state_hash(net)!=w["stateSha256"] or tensor_hash(opt.state_dict())!=w["optimizerStateSha256"] or tensor_hash(torch.get_rng_state())!=w["rngSha256"]:raise ValueError("Exact paired optimizer recovery failed")
        losses.append(z);pos+=1;parity=True
    limit=len(index["schedule"]) if resume else MID
    while pos<limit:
        z=update(a,index,q,net,opt,pos);losses.append(z);pos+=1
        if pos%64==0:print("OA_NATIVE_PHONE_STEP",pos,z,flush=True)
    if resume:
        final=snapshot(a,index,m,net,opt,pos,losses,parity,"final")
        if final["distinctRows"]!=TRAIN_ROWS or final["pairedPresentations"]!=2*sum(TRAIN_ROWS.values()) or final["stateSha256"]==PARENT_STATE or not final["completeEpoch"] or not parity:raise ValueError("Incomplete paired epoch")
    else:
        mid=snapshot(a,index,m,net,opt,pos,losses,False,"midpoint");z=update(a,index,q,net,opt,pos)
        write(a.out/"next-step-witness.json",{"checkpointSha256":mid["checkpointSha256"],"position":MID+1,"metrics":z,"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"rngSha256":tensor_hash(torch.get_rng_state())})

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--phase",choices=("prepare","first","finish","evaluate"),required=True)
    for k in ("pilot","sources","control","parent","cache","store","out"):p.add_argument("--"+k,type=Path,required=True)
    for k in ("challenge_en","challenge_es"):p.add_argument("--"+k,type=Path)
    a=p.parse_args();a.mode="native16";torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="prepare":prepare(a)
    elif a.phase=="first":train(a,False)
    elif a.phase=="finish":train(a,True)
    else:
        get_store(a)
        if a.challenge_en is None or a.challenge_es is None:raise ValueError("Separate evaluation artifacts required")
        evaluation(a)
if __name__=="__main__":main()
