"""Frozen evaluation of a completed own full-human pilot, no optimization.
Train-only numeric preflight; exact old held feature, PCM, transcript and cohort
identity checked against separately pinned frozen control results.
"""
import argparse,json
from collections import Counter,defaultdict
from pathlib import Path
import torch
from oa_human_corpus import LANGS,digest,canonical_hash,telephone,textnorm
from oa_whisper_frontend_probe import features,sha_bytes,state_hash,write
from oa_whisper_pilot_learning import immutable,scan,pad,read,tensor_hash,TRAIN_ROWS
from oa_sequence_frozen_comparison import receipt,PINS,DATA,TOKENIZER
from oa_joint_full_pilot import profile
from oa_joint_capacity_migration import ExtendedRecognizer,generate,CAPACITY
from oa_own_sequence_control import scores
from oa_acoustic_first_model import decode
OLD_EVAL="53ee468fd007ca1bf3cabd94411dea759f22057c9e5b8dfda8ea49a1e7752af4"
CTC_PIN="dd55efc971efb86e4f20584a35ca6e24dc961da501610ac801776849221a56e2"
CTC_STATE="bf36e282a6706c36da6e588618e2418fdb62cda720e63192b0dcaa606f55df13"
CTC_OPT="4280f8ce5dee3a2a42665b8b34bb47e40efac092314b74303ea17fcfbbec8f15"
CTC_INDEX="4ca007162963f896c675ef1313b52aa5f1d4c6d2481ff7d80138eab8ff7f9849"

def load(a,tok):
    root=a.candidate;m=read(root/"final-manifest.json");idx=read(root/"index.json")
    p=root/"final.pt";pin=digest(p)
    if pin!=a.checkpoint_sha or m["checkpointSha256"]!=pin or m["kind"]!=a.kind or m["parentCheckpointSha256"]!=PINS[a.kind][0] or m["tokenizerSha256"]!=TOKENIZER or m["dataSha256"]!=DATA or m["capacity"]!=CAPACITY or m["steps"]!=1723 or m["position"]!=1211 or m["completeEpoch"] is not True or m["exactNextStepRecovery"] is not True or m["heldTraining"] is not False or m["canExecute"] is not False or m["promotionAllowed"] is not False or m["distinctRows"]!=TRAIN_ROWS or digest(root/"index.json")!=m["indexSha256"] or idx["heldAudioDecoded"] is not False or idx["canExecute"] is not False:
        raise ValueError("Not an exact completed frozen own pilot")
    if a.kind=="ctc" and (pin,m["stateSha256"],m["optimizerStateSha256"],m["indexSha256"])!=(CTC_PIN,CTC_STATE,CTC_OPT,CTC_INDEX):raise ValueError("Changed independently pinned CTC parent")
    if idx["tokenizerSha256"]!=TOKENIZER or idx["dataSha256"]!=DATA or len(idx["rows"])!=6152 or digest(root/"profile.json")!=idx["profileSha256"] or digest(root/"migrated.pt")!=m["migrationSha256"]:raise ValueError("Changed retained train provenance")
    _,_,original=immutable(a)
    if any(any(r.get(k)!=v for k,v in o.items()) for r,o in zip(idx["rows"],original)) or len(original)!=6152:raise ValueError("Changed original training identities")
    q=torch.load(p,map_location="cpu",weights_only=True)
    for k in ("kind","capacity","parentCheckpointSha256","migrationSha256","indexSha256","tokenizerSha256","dataSha256","steps","position","stateSha256","optimizerStateSha256","exactNextStepRecovery","heldTraining","canExecute","promotionAllowed"):
        if q[k]!=m[k]:raise ValueError("Checkpoint differs from frozen manifest: "+k)
    if sorted(q["seen"])!=list(range(6152)) or q["seen"]!=[i for b in idx["schedule"] for i in b] or len(q["losses"])!=1211 or tensor_hash(q["optimizer"])!=m["optimizerStateSha256"]:raise ValueError("Incomplete learned coverage or optimizer")
    net=ExtendedRecognizer(a.kind,len(tok.pieces));net.load_state_dict(q["model"],strict=True);net.eval()
    if state_hash(net)!=m["stateSha256"]:raise ValueError("Changed frozen weights")
    return net,m

def old_rows(a):
    p=a.baseline/"evaluation.json"
    if digest(p)!=OLD_EVAL:raise ValueError("Changed pinned frozen control evaluation")
    d=read(p)
    if d["heldTraining"] is not False or d["testReserved"] is not True or d["promotionAllowed"] is not False or len(d["rows"])!=690:raise ValueError("Changed held provenance")
    rows={(r["cohort"],r["lang"],r["condition"],r["id"]):r for r in d["rows"]}
    if len(rows)!=690:raise ValueError("Duplicate retained presentation")
    return rows

@torch.no_grad()
def score(net,tok,rows):
    out=[]
    for i in range(0,len(rows),4):
        b=rows[i:i+4];x,n=pad([r[0] for r in b]);h,v,lp,k=net.encoder(x,n)
        hyps=decode(lp,k)
        if net.kind=="joint":
            raw,done=generate(net.decoder,h,v)
            ar=[tok.interpret(a,b) for a,b in zip(raw,done)]
        else:ar=[None]*len(b)
        for row,hyp,ar0 in zip(b,hyps,ar):
            item={**row[2],"reference":row[1],"ctc":hyp}
            if ar0 is not None:item.update({"autoregressive":ar0["text"],"naturalEos":ar0["finished"],"valid":ar0["valid"],"predictedLanguage":ar0["language"],"noSpeech":ar0["noSpeech"]})
            out.append(item)
    result={"ctc":scores([r["reference"] for r in out],[r["ctc"] for r in out])}
    if net.kind=="joint":
        result["autoregressive"]=scores([r["reference"] for r in out],[r["autoregressive"] for r in out])
        result.update({"unfinished":sum(not r["naturalEos"] for r in out),"invalid":sum(not r["valid"] for r in out),"wrongLanguage":sum(r["predictedLanguage"]!=r["lang"] for r in out),"speechMisclassifiedAsNoSpeech":sum(r["noSpeech"] for r in out)})
    return result,out

def evaluate(a):
    from oa_human_asr_train import CHALLENGE_PIN
    d,tok=receipt(a);profile(a,d);net,m=load(a,tok);previous=old_rows(a);seen=set();groups={};rows=[];held=defaultdict(list)
    def add(key,raw,sr,text):
        if key in seen or key not in previous:raise ValueError("Changed exact evaluation cohort")
        old=previous[key];f=features(raw,sr,"native16")
        pcm=sha_bytes(raw);fh=sha_bytes(f.numpy().astype("<f4").tobytes())
        if old["reference"]!=text or old["inputPcmSha256"]!=pcm or old["featureSha256"]!=fh:raise ValueError("Frozen presentation identity mismatch; no held-driven numerical selection")
        seen.add(key);cohort,l,condition,id0=key
        held[":".join(key[:3])].append((f,text,{"cohort":cohort,"lang":l,"condition":condition,"id":id0,"inputPcmSha256":pcm,"featureSha256":fh}))
    pilot,cfg,_=immutable(a);selected=[]
    for l in LANGS:selected.extend(sorted([r for r in pilot["records"] if r["lang"]==l and r["part"]=="validation"],key=lambda r:canonical_hash([r["id"],"fixed-human-dev-v1"]))[:160])
    if Counter(r["lang"] for r in selected)!={"en":160,"es":119}:raise ValueError("Changed human validation cohort")
    def consume(i,r,pcm,rate,text):
        add(("human",r["lang"],"clean",r["id"]),pcm,rate,text)
        if r["telephoneFeatureSha256"] is not None:
            raw=telephone(pcm,rate,int(canonical_hash([r["lang"],r["id"],"phone12db"])[:8],16))
            add(("human",r["lang"],"telephone",r["id"]),raw,8000,text)
    scan(a,cfg,selected,"validation",consume)
    for l in LANGS:
        root=getattr(a,"challenge_"+l);plan=read(root/"plan.json");old=read(root/"results.json")
        if digest(root/"plan.json")!=CHALLENGE_PIN[l] or len(plan)!=33 or old["failures"]:raise ValueError("Changed clinic plan")
        refs={(r["text"],r["condition"]):r for r in old["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
        if len(refs)!=66:raise ValueError("Changed clinic references")
        for condition in ("clean","phone12db"):
            for i,r in enumerate(plan):
                raw=(root/f"{i}-{condition}.pcm").read_bytes();ref=refs[r["text"],condition]
                if sha_bytes(raw)!=ref["pcmSha256"] or ref["phones"]!=r["phones"]:raise ValueError("Changed clinic PCM")
                add(("clinic",l,condition,str(i)),raw,8000,textnorm(r["text"]))
    if seen!=set(previous):raise ValueError("Incomplete exact frozen cohort")
    for key,b in held.items():groups[key],z=score(net,tok,b);rows+=z
    if len(rows)!=690 or sum(v["ctc"]["words"] for v in groups.values())!=15336 or state_hash(net)!=m["stateSha256"]:raise ValueError("Incomplete immutable evaluation")
    write(a.out/"evaluation.json",{"schema":"oa-own-full-pilot-frozen-v1","kind":a.kind,"checkpointSha256":a.checkpoint_sha,"stateSha256":m["stateSha256"],"baselineSha256":OLD_EVAL,"profileSha256":digest(a.out/"profile.json"),"tokenizerSha256":TOKENIZER,"groups":groups,"rows":rows,"heldTraining":False,"testReserved":True,"canExecute":False,"promotionAllowed":False,"limitations":"Retained frozen development cohort; no caller acceptance or held-driven tuning. Natural EOS only, guard is failure not termination."})
    print("OA_OWN_FULL_PILOT_FROZEN",json.dumps(groups),flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--kind",choices=("ctc","joint"),required=True);p.add_argument("--checkpoint-sha",required=True)
    for k in ("pilot","sources","parent","cache","out","candidate","baseline","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True);evaluate(a)
if __name__=="__main__":main()
