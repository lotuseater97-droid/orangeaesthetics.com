"""Exact sealed-feature continuation. No source audio is decoded by either consumer.
Training and evaluation use disjoint jobs and exact separately pinned archives.
"""
import argparse,math,shutil,json
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np
import torch
from oa_human_corpus import ALPHABET,LANGS,ids,need,digest,canonical_hash
from oa_whisper_frontend_probe import sha_bytes,state_hash,write
from oa_whisper_pilot_learning import immutable,schedule,read,tensor_hash,TRAIN_ROWS,TRAIN_HOURS,MID
from oa_sequence_frozen_comparison import receipt,PINS,DATA,TOKENIZER,COMPARISON
from oa_joint_capacity_migration import ExtendedRecognizer,CAPACITY
from oa_joint_full_pilot import migrate,update,snapshot
from oa_full_human_frozen_eval import load,old_rows,score,OLD_EVAL,CTC_PIN,CTC_INDEX
HELD_INDEX="7a611852967cee44f929121d3fad06f31deb1a91cd55cb9249a400443669ef2b"
DIAGNOSIS="fc61b0679bfcf3b45599ecd4e8a098050b1a9d612158799448722a6dbfd6d20a"

def check_files(root,names):
    if root.is_symlink() or not root.is_dir():raise ValueError("Invalid sealed root")
    found=set()
    for p in root.rglob("*"):
        if p.is_symlink():raise ValueError("Symlink forbidden in sealed store")
        if p.is_file():found.add(p.relative_to(root).as_posix())
    if found!=set(names):raise ValueError("Unexpected or missing sealed store files")

def exact_feature(path,row,held=False):
    if path.is_symlink() or digest(path)!=row["fileSha256" if held else "featureFileSha256"]:raise ValueError("Changed sealed feature file")
    f=np.load(path,allow_pickle=False)
    if f.dtype!=np.dtype("<f4") or f.shape!=(row["frames"],80) or not np.isfinite(f).all() or sha_bytes(f.tobytes(order="C"))!=row["featureSha256" if held else "ownFeatureSha256"]:raise ValueError("Changed sealed feature tensor")
    return f

def store(a,full=False):
    d,tok=receipt(a);_,_,original=immutable(a)
    root=a.archive;q=read(root/"index.json");p=read(root/"prepared.json");c=read(root/"capture.json")
    if digest(root/"index.json")!=CTC_INDEX or p["indexSha256"]!=CTC_INDEX or q["schema"]!="oa-own-human-pilot-320-v1" or q["profileSha256"]!=digest(root/"profile.json") or q["tokenizerSha256"]!=TOKENIZER or q["dataSha256"]!=DATA or q["capacity"]!=CAPACITY or q["heldAudioDecoded"] is not False or q["canExecute"] is not False or p["canExecute"] is not False or p["controlRowsVerified"]!=12 or len(q["rows"])!=6152 or len(original)!=6152 or p["rows"]!=6152:raise ValueError("Changed exact captured training index")
    if c!={"schema":"oa-own-feature-store-capture-v1","split":"train","indexSha256":CTC_INDEX,"diagnosisSha256":DIAGNOSIS,"rows":6152,"heldRows":0,"rawAudioIncluded":False,"canExecute":False}:raise ValueError("Changed training capture")
    controls={(r["lang"],r["id"]):r for r in d["selected"]};seen=set()
    names=["index.json","profile.json","prepared.json","capture.json"]
    for i,(r,o) in enumerate(zip(q["rows"],original)):
        text="".join(ALPHABET[t] for t in r["target"])
        if any(r.get(k)!=v for k,v in o.items()) or r["part"]!="train" or r["featureFile"]!=f"{i:05d}.npy" or canonical_hash(text)!=r["textSha256"] or r["target"]!=ids(text) or r["tokens"]!=tok.target(r["lang"],text) or len(r["tokens"])>CAPACITY or need(r["target"])>(r["frames"]+1)//2:raise ValueError("Changed original row or target")
        key=(r["lang"],r["id"])
        if key in controls:
            z=controls[key]
            if any(r[k]!=z[k] for k in ("lang","id","speaker","pcmSha256","textSha256","seconds")) or r["ownFeatureSha256"]!=z["featureSha256"]:raise ValueError("Changed exact control feature")
            seen.add(key)
        name="features/"+r["featureFile"];names.append(name)
        if full:exact_feature(root/name,r)
    check_files(root,names)
    if seen!=set(controls) or len(seen)!=12 or q["schedule"]!=schedule(q["rows"]) or canonical_hash(q["schedule"])!=q["scheduleSha256"] or len(q["schedule"])!=p["steps"] or p["steps"]!=1211 or p["maximumTarget"]!=268:raise ValueError("Changed controls or complete schedule")
    if Counter(r["lang"] for r in q["rows"])!=TRAIN_ROWS or any(not math.isclose(math.fsum(r["seconds"] for r in q["rows"] if r["lang"]==l)/3600,TRAIN_HOURS[l],rel_tol=1e-10) for l in LANGS):raise ValueError("Changed original hours")
    a.store=root/"features"
    if full:print("OA_SEALED_TRAIN_VERIFIED 6152",flush=True)
    return q,p,tok

def prepare(a):
    q,p,tok=store(a,True)
    a.out.mkdir(parents=True,exist_ok=False)
    for n in ("index.json","prepared.json","profile.json","capture.json"):shutil.copyfile(a.archive/n,a.out/n)
    migrate(a,tok)
    write(a.out/"sealed-verification.json",{"schema":"oa-sealed-train-verification-v1","indexSha256":CTC_INDEX,"diagnosisSha256":DIAGNOSIS,"filesVerified":6152,"heldFeaturesOpened":0,"migrationSha256":digest(a.out/"migrated.pt"),"canExecute":False})

def train(a,resume):
    q,p,tok=store(a,True);verification=read(a.out/"sealed-verification.json")
    if verification!={"schema":"oa-sealed-train-verification-v1","indexSha256":CTC_INDEX,"diagnosisSha256":DIAGNOSIS,"filesVerified":6152,"heldFeaturesOpened":0,"migrationSha256":digest(a.out/"migrated.pt"),"canExecute":False}:raise ValueError("Missing verified sealed training evidence")
    if any(digest(a.out/n)!=digest(a.archive/n) for n in ("index.json","profile.json","prepared.json","capture.json")):raise ValueError("Changed output lineage")
    net=ExtendedRecognizer(a.kind,len(tok.pieces));opt=torch.optim.AdamW(net.parameters())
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



def evaluation_rows(a):
    root=a.archive;idx=read(root/"index.json");c=read(root/"capture.json");previous=old_rows(a)
    if digest(root/"index.json")!=HELD_INDEX or idx["schema"]!="oa-own-frozen-feature-store-v1" or idx["split"]!="evaluation-only" or idx["baselineSha256"]!=OLD_EVAL or idx["diagnosisSha256"]!=DIAGNOSIS or idx["heldTraining"] is not False or idx["canExecute"] is not False or len(idx["rows"])!=690:raise ValueError("Changed pinned evaluation store")
    if c!={"schema":"oa-own-feature-store-capture-v1","split":"evaluation-only","indexSha256":HELD_INDEX,"rows":690,"trainRows":0,"rawAudioIncluded":False,"canExecute":False}:raise ValueError("Changed evaluation-only capture")
    keys=set();groups=defaultdict(list);names=["index.json","capture.json"]
    for i,r in enumerate(idx["rows"]):
        k=tuple(r[n] for n in ("cohort","lang","condition","id"))
        if k in keys or k not in previous or any(r[n]!=previous[k][n] for n in ("reference","inputPcmSha256","featureSha256")) or r["file"]!=f"{i:04d}.npy":raise ValueError("Changed frozen presentation identity")
        name="features/"+r["file"];names.append(name);f=exact_feature(root/name,r,True);keys.add(k)
        groups[":".join(k[:3])].append((torch.from_numpy(f),r["reference"],{n:r[n] for n in ("cohort","lang","condition","id","inputPcmSha256","featureSha256")}))
    check_files(root,names)
    if keys!=set(previous):raise ValueError("Incomplete frozen cohort")
    return groups

def evaluate(a):
    d,tok=receipt(a);net,m=load(a,tok)
    if m["indexSha256"]!=CTC_INDEX:raise ValueError("Different training lineage")
    held=evaluation_rows(a);groups={};rows=[]
    for key,b in held.items():groups[key],z=score(net,tok,b);rows+=z
    if len(rows)!=690 or sum(v["ctc"]["words"] for v in groups.values())!=15336 or state_hash(net)!=m["stateSha256"]:raise ValueError("Incomplete immutable scoring")
    a.out.mkdir(parents=True,exist_ok=False)
    write(a.out/"evaluation.json",{"schema":"oa-own-sealed-frozen-v1","kind":a.kind,"checkpointSha256":a.checkpoint_sha,"stateSha256":m["stateSha256"],"baselineSha256":OLD_EVAL,"heldIndexSha256":HELD_INDEX,"tokenizerSha256":TOKENIZER,"groups":groups,"rows":rows,"heldTraining":False,"testReserved":True,"canExecute":False,"promotionAllowed":False,"limitations":"Frozen development evaluation, no caller acceptance; no held-driven numeric selection or forced EOS."})
    print("OA_SEALED_FROZEN",json.dumps(groups),flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--kind",choices=("ctc","joint"),required=True);p.add_argument("--phase",choices=("prepare","first","finish","evaluate"),required=True)
    for k in ("pilot","sources","parent","archive","out"):p.add_argument("--"+k,type=Path,required=True)
    for k in ("candidate","baseline"):p.add_argument("--"+k,type=Path)
    p.add_argument("--checkpoint-sha")
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="evaluate":evaluate(a)
    elif a.kind!="joint" or a.candidate or a.baseline or a.checkpoint_sha:raise ValueError("Train-only joint continuation; no evaluation input")
    elif a.phase=="prepare":prepare(a)
    else:train(a,a.phase=="finish")
if __name__=="__main__":main()
