"""Continue both verified original-human control optimizers over exact full pilot.
Own numerical lineage, immutable source/speaker/PCM/transcript checks, no held
decoding. Preserved tokenizer and 320-position joint decoder; no forced EOS.
"""
import argparse,copy,math,os
from collections import Counter
from pathlib import Path
import numpy as np
import torch
from oa_human_corpus import ALPHABET,LANGS,ids,need,digest,canonical_hash
from oa_whisper_frontend_probe import features,sha_bytes,state_hash,write
from oa_whisper_pilot_learning import immutable,scan,schedule,read,pad,tensor_hash,TRAIN_ROWS,TRAIN_HOURS,MID
from oa_whisper_pilot_profile import KEYS,exact_match
from oa_sequence_frozen_comparison import receipt,PINS,DATA,TOKENIZER,COMPARISON
from oa_own_sequence_model import Recognizer
from oa_own_sequence_control import loss_step,silence
from oa_joint_capacity_migration import ExtendedRecognizer,expand,prefix_proof,pack,CAPACITY

def profile(a,d):
    p=read(a.out/"profile.json");env=p.get("environment")
    expected=[r["featureSha256"] for r in d["selected"]]
    if (p["schema"]!="oa-own-sequence-profile-v1" or p["dataSha256"]!=DATA or p["comparisonSha256"]!=COMPARISON or p["trainRows"]!=12 or p["heldRows"]!=0 or p["canExecute"] is not False or p["expectedHashes"]!=expected or not exact_match(expected,p["matchedHashes"] or []) or not isinstance(env,dict) or set(env)!=set(KEYS) or any(os.environ.get(k,"")!=v for k,v in env.items())):
        raise ValueError("Changed exact own-sequence profile")
    return digest(a.out/"profile.json")

def migrate(a,tok):
    pin,weight=PINS[a.kind];path=a.parent/(a.kind+"-final.pt")
    q=torch.load(path,map_location="cpu",weights_only=True)
    if digest(path)!=pin or q["kind"]!=a.kind or q["step"]!=512 or q["tokenizerSha256"]!=TOKENIZER or q["dataSha256"]!=DATA or q["canExecute"] is not False or q["promotionAllowed"] is not False or q["stateSha256"]!=weight:raise ValueError("Changed original control")
    net=Recognizer(a.kind,len(tok.pieces));opt=torch.optim.AdamW(net.parameters());net.load_state_dict(q["model"],strict=True);opt.load_state_dict(q["optimizer"])
    if state_hash(net)!=weight or tensor_hash(opt.state_dict())!=tensor_hash(q["optimizer"]):raise ValueError("Changed learned parent")
    parent_opt=tensor_hash(opt.state_dict());proof=None
    if a.kind=="joint":
        new,o=expand(net,opt,len(tok.pieces));proof=prefix_proof(net,new,len(tok.pieces));net,opt=new,o
    torch.set_rng_state(q["torchRng"])
    payload={"schema":"oa-own-pilot-capacity-v1","kind":a.kind,"capacity":CAPACITY,"parentCheckpointSha256":pin,"parentStateSha256":weight,"parentOptimizerSha256":parent_opt,"tokenizerSha256":TOKENIZER,"dataSha256":DATA,"step":512,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"prefixProof":proof,"canExecute":False,"promotionAllowed":False,"heldTraining":False}
    p=a.out/"migrated.pt";torch.save(payload,p)
    report={k:v for k,v in payload.items() if k not in ("model","optimizer","torchRng")}
    report["checkpointSha256"]=digest(p);write(a.out/"migration.json",report);print("OA_OWN_PILOT_MIGRATION",report,flush=True)

def prepare(a):
    d,tok=receipt(a);profile_pin=profile(a,d);_,cfg,original=immutable(a)
    migrate(a,tok)
    a.store.mkdir(parents=True,exist_ok=False)
    controls={(r["lang"],r["id"]):r for r in d["selected"]};seen=set();rows=[None]*len(original)
    def consume(i,r,pcm,rate,text):
        f=features(pcm,rate,"native16").numpy().astype("<f4");y=ids(text);t=tok.target(r["lang"],text)
        if not y or need(y)>(len(f)+1)//2 or len(t)>CAPACITY or not np.isfinite(f).all():raise ValueError("Invalid full original alignment or target capacity")
        h=sha_bytes(f.tobytes());key=(r["lang"],r["id"])
        if key in controls:
            c=controls[key]
            if any(c[k]!=r[k] for k in ("lang","id","speaker","pcmSha256","textSha256","seconds")) or rate!=c["originalRate"] or c["featureSha256"]!=h:raise ValueError("Changed own control feature")
            seen.add(key)
        name=f"{i:05d}.npy";p=a.store/name;np.save(p,f,allow_pickle=False)
        rows[i]={**r,"ownFeatureSha256":h,"featureFileSha256":digest(p),"featureFile":name,"frames":len(f),"target":y,"tokens":t}
    scan(a,cfg,original,"train",consume)
    if seen!=set(controls) or any(r is None for r in rows):raise ValueError("Incomplete own original reconstruction")
    order=schedule(rows);counts=Counter(r["lang"] for r in rows)
    if counts!=TRAIN_ROWS or any(not math.isclose(math.fsum(r["seconds"] for r in rows if r["lang"]==l)/3600,TRAIN_HOURS[l],rel_tol=1e-10) for l in LANGS):raise ValueError("Changed pilot hours")
    write(a.out/"index.json",{"schema":"oa-own-human-pilot-320-v1","profileSha256":profile_pin,"tokenizerSha256":TOKENIZER,"dataSha256":DATA,"capacity":CAPACITY,"heldAudioDecoded":False,"canExecute":False,"rows":rows,"schedule":order,"scheduleSha256":canonical_hash(order)})
    write(a.out/"prepared.json",{"indexSha256":digest(a.out/"index.json"),"rows":len(rows),"steps":len(order),"maximumTarget":max(len(r["tokens"]) for r in rows),"controlRowsVerified":12,"canExecute":False})
    print("OA_OWN_PILOT_PREPARED",read(a.out/"prepared.json"),flush=True)

def store(a):
    d,tok=receipt(a);profile_pin=profile(a,d);_,_,original=immutable(a)
    q=read(a.out/"index.json");p=read(a.out/"prepared.json")
    if digest(a.out/"index.json")!=p["indexSha256"] or q["schema"]!="oa-own-human-pilot-320-v1" or q["profileSha256"]!=profile_pin or q["tokenizerSha256"]!=TOKENIZER or q["dataSha256"]!=DATA or q["capacity"]!=CAPACITY or q["heldAudioDecoded"] is not False or q["canExecute"] is not False or p["canExecute"] is not False or p["controlRowsVerified"]!=12 or len(q["rows"])!=len(original) or p["rows"]!=len(original):raise ValueError("Changed own train store")
    for i,(r,o) in enumerate(zip(q["rows"],original)):
        text="".join(ALPHABET[t] for t in r["target"])
        if any(r[k]!=v for k,v in o.items()) or r["featureFile"]!=f"{i:05d}.npy" or canonical_hash(text)!=r["textSha256"] or r["tokens"]!=tok.target(r["lang"],text) or len(r["tokens"])>CAPACITY:raise ValueError("Changed original own training row")
    if q["schedule"]!=schedule(q["rows"]) or canonical_hash(q["schedule"])!=q["scheduleSha256"] or len(q["schedule"])!=p["steps"]:raise ValueError("Changed own training order")
    return q,p,tok

def batch(a,q,tok,pos):
    rows=[q["rows"][i] for i in q["schedule"][pos]];fs=[]
    for r in rows:
        p=a.store/r["featureFile"]
        if digest(p)!=r["featureFileSha256"]:raise ValueError("Changed feature file")
        f=np.load(p,allow_pickle=False)
        if f.dtype!=np.float32 or f.shape!=(r["frames"],80) or sha_bytes(f.astype("<f4",copy=False).tobytes())!=r["ownFeatureSha256"] or not np.isfinite(f).all():raise ValueError("Changed own acoustic feature")
        fs.append(torch.from_numpy(f))
    # Synthetic no-speech controls never contribute original speech hours.
    fs.extend([silence(1.),silence(2.)]);x,n=pad(fs)
    p,t=pack([r["tokens"] for r in rows]+[tok.target(None,"")]*2)
    return x,n,[r["target"] for r in rows],p,t

def update(a,q,tok,net,opt,pos):
    lr=.0003+.0007*min(1.,(pos+1)/64) if pos<64 else .001-.0005*(pos-64)/max(1,len(q["schedule"])-64)
    for group in opt.param_groups:group["lr"]=lr
    return {**loss_step(net,opt,batch(a,q,tok,pos)),"lr":lr}

def snapshot(a,q,p,net,opt,pos,losses,parity,name):
    seen=[i for b in q["schedule"][:pos] for i in b]
    if len(seen)!=len(set(seen)):raise ValueError("Duplicate original coverage")
    payload={"schema":"oa-own-human-pilot-learning-v1","kind":a.kind,"capacity":CAPACITY,"parentCheckpointSha256":PINS[a.kind][0],"migrationSha256":digest(a.out/"migrated.pt"),"indexSha256":p["indexSha256"],"tokenizerSha256":TOKENIZER,"dataSha256":DATA,"steps":512+pos,"position":pos,"seen":seen,"losses":losses,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"exactNextStepRecovery":parity,"heldTraining":False,"canExecute":False,"promotionAllowed":False}
    path=a.out/(name+".pt");tmp=path.with_suffix(".tmp");torch.save(payload,tmp);tmp.replace(path)
    report={k:v for k,v in payload.items() if k not in ("model","optimizer","torchRng","seen","losses")}
    report.update({"checkpointSha256":digest(path),"distinctRows":dict(Counter(q["rows"][i]["lang"] for i in seen)),"distinctUsedHours":{l:math.fsum(q["rows"][i]["seconds"] for i in seen if q["rows"][i]["lang"]==l)/3600 for l in LANGS},"completeEpoch":pos==len(q["schedule"]),"newGlobalUsedHours":0,"meanLoss":sum(z["loss"] for z in losses)/len(losses),"parameters":sum(v.numel() for v in net.parameters())})
    write(a.out/(name+"-manifest.json"),report);print("OA_OWN_PILOT_CHECKPOINT",report,flush=True);return report

def train(a,resume):
    q,p,tok=store(a);net=ExtendedRecognizer(a.kind,len(tok.pieces));opt=torch.optim.AdamW(net.parameters())
    pos=0;losses=[];parity=False;migration=read(a.out/"migration.json");mp=a.out/"migrated.pt"
    if digest(mp)!=migration["checkpointSha256"] or migration["parentCheckpointSha256"]!=PINS[a.kind][0] or migration["kind"]!=a.kind or migration["capacity"]!=CAPACITY:raise ValueError("Changed migrated parent")
    if resume:
        path=a.out/"midpoint.pt";m=read(a.out/"midpoint-manifest.json")
        if digest(path)!=m["checkpointSha256"] or m["position"]!=MID:raise ValueError("Changed midpoint")
        s=torch.load(path,map_location="cpu",weights_only=True);pos=s["position"];losses=s["losses"]
        if pos!=MID or s["steps"]!=512+MID or s["indexSha256"]!=p["indexSha256"] or s["migrationSha256"]!=digest(mp) or s["seen"]!=[i for b in q["schedule"][:MID] for i in b] or len(losses)!=MID:raise ValueError("Changed exact interrupted coverage")
    else:
        s=torch.load(mp,map_location="cpu",weights_only=True)
        if s["step"]!=512 or s["stateSha256"]!=migration["stateSha256"]:raise ValueError("Changed migrated checkpoint")
    if s["kind"]!=a.kind or s["capacity"]!=CAPACITY or s["parentCheckpointSha256"]!=PINS[a.kind][0] or s["tokenizerSha256"]!=TOKENIZER or s["dataSha256"]!=DATA or s["heldTraining"] is not False or s["canExecute"] is not False or s["promotionAllowed"] is not False or tensor_hash(s["optimizer"])!=s["optimizerStateSha256"]:raise ValueError("Changed optimizer or provenance")
    net.load_state_dict(s["model"],strict=True);opt.load_state_dict(s["optimizer"]);torch.set_rng_state(s["torchRng"])
    if state_hash(net)!=s["stateSha256"]:raise ValueError("Changed learned tensors")
    if resume:
        w=read(a.out/"next-step-witness.json");z=update(a,q,tok,net,opt,pos)
        if w["checkpointSha256"]!=m["checkpointSha256"] or w["position"]!=MID+1 or z!=w["metrics"] or state_hash(net)!=w["stateSha256"] or tensor_hash(opt.state_dict())!=w["optimizerStateSha256"] or tensor_hash(torch.get_rng_state())!=w["rngSha256"]:raise ValueError("Exact own sequence recovery failed")
        losses.append(z);pos+=1;parity=True
    limit=len(q["schedule"]) if resume else MID
    while pos<limit:
        z=update(a,q,tok,net,opt,pos);losses.append(z);pos+=1
        if pos%64==0:print("OA_OWN_PILOT_STEP",pos,z,flush=True)
    if resume:
        m=snapshot(a,q,p,net,opt,pos,losses,parity,"final")
        if m["distinctRows"]!=TRAIN_ROWS or m["stateSha256"]==migration["stateSha256"] or not m["completeEpoch"] or not parity:raise ValueError("Incomplete own pilot learning")
    else:
        m=snapshot(a,q,p,net,opt,pos,losses,False,"midpoint");z=update(a,q,tok,net,opt,pos)
        write(a.out/"next-step-witness.json",{"checkpointSha256":m["checkpointSha256"],"position":MID+1,"metrics":z,"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"rngSha256":tensor_hash(torch.get_rng_state())})

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--kind",choices=("ctc","joint"),required=True);p.add_argument("--phase",choices=("prepare","first","finish"),required=True)
    for k in ("pilot","sources","parent","cache","store","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="prepare":prepare(a)
    else:train(a,a.phase=="finish")
if __name__=="__main__":main()
