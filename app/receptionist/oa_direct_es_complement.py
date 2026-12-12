"""Exact 5440-step direct-ASR continuation on accepted Spanish complement.
Train-only, complete originals, balanced previously accepted pilot replay.
All original feature fingerprints must match; no held audio or promotion.
"""
import argparse,copy,json,math,os,shutil
from pathlib import Path
from collections import Counter
import numpy as np
import torch
from oa_human_asr_train import Adapter,load_base,GUIDED,CHALLENGE_PIN,V4_PIN,V5_PIN,prior_exclusions
from oa_human_corpus import LANGS,ALPHABET,ids,need,normalized,symbols,public_features,telephone,canonical_hash,digest
from oa_public_feature_store import sha_array
from oa_public_joint_model import Joint,Pieces
from oa_public_expanded_model import TransferJoint,MaskedAcoustic,NeuralLM
from oa_public_lm_frozen_compare import VOCAB
from oa_public_eighth_objective import objective
from oa_public_increment78_data import CHAIN,SOURCE_CHAIN
from oa_public_expansion import TOTAL_SPEAKER_CAP,NEW_SPEAKER_CAP
from oa_whisper_pilot_learning import immutable,scan,read,tensor_hash
from oa_whisper_frontend_probe import state_hash,write
from oa_public_selected_corpus import verify_derived_report

PARENT="d46ac0dd0863d988e0ca14fdae2e0c3201be6dcca000b9e60ce66ac9bd144fce"
WEIGHTS="b38ba1e041eb4655254c39f8d99909ff6e27b5fa11e8b3d9a9d83cfe81b5264e"
MANIFEST="c7d90c205024820ea015e57bc0109ae6720f54f05a9c7759728b33005357fe72"
OLD_INDEX="6c4c6851d4ad4a70643aeb80c39b93431455ba61af1b76ef2fb0e9cb05c1090c"
OLD_CORPUS="aaf566ffa231bfe1ac77f8c18e73a41870a7583c400a741981695279181afd18"
RECEIPT="b77e66dccad49611bd6b876cb3ee728c021cd2048d0000a0bc4353f699a5b8df"
SOURCE="a881a25f20839a1fe8870cb7e842457e3148531a4ca66b87a037cbca637f2519"
START=5440
MID=256
STEPS=593
SEED=20263101

def parent(a):
    root=a.parent
    for n,pin in (("checkpoint.pt",PARENT),("weights.pt",WEIGHTS),("manifest.json",MANIFEST),("subwords.json",VOCAB),("old-index.json",OLD_INDEX),("old-corpus-manifest.json",OLD_CORPUS)):
        if digest(root/n)!=pin:raise ValueError("Changed exact direct parent "+n)
    m=read(root/"manifest.json")
    if m["step"]!=START or m["trainingPhase"]!="expanded-human-seventh-eighth-direct-acoustic-v1" or m["weightsSha256"]!=WEIGHTS or m["checkpointSha256"]!=PARENT or m["canExecute"] is not False or m["promotionAllowed"] is not False or m["testReserved"] is not True or not math.isclose(m["combinedDistinctUsedHours"]["en"],51.99805147569445) or not math.isclose(m["combinedDistinctUsedHours"]["es"],35.481103125):
        raise ValueError("Changed completed parent training")
    return m

def inputs(a):
    m=parent(a);pilot,cfg,original=immutable(a);derived=read(a.parent/"old-corpus-manifest.json")
    verify_derived_report(derived,pilot)
    root=a.receipt
    if digest(root/"manifest.json")!=RECEIPT or digest(root/"source-manifest.json")!=SOURCE:raise ValueError("Changed exact complement receipt")
    d=read(root/"manifest.json");c=read(root/"source-manifest.json")
    if d["schema"]!="oa-public-acquisition-language-increment-es-complement-v1" or c["schema"]!="oa-approved-public-source-language-increment-es-complement-v1" or d["accepted"] is not True or d["language"]!="es" or d["heldAudioDecoded"] is not False or d["testReserved"] is not True or d["canExecute"] is not False or c["canExecute"] is not False or d["sourceManifestSha256"]!=SOURCE or c["license"]!="CC-BY-4.0" or c["attribution"]!=cfg["attribution"] or c["officialHeldMetadata"]!=[s for s in cfg["sources"] if s["lang"]=="es" and s["partition"]!="train"]:
        raise ValueError("Changed complement license, split or provenance")
    chain={("eighth-en-manifest.json" if n=="manifest.json" else n):pin for n,pin in CHAIN.items()}
    sources={("eighth-en-source-manifest.json" if n=="source-manifest.json" else n):pin for n,pin in SOURCE_CHAIN.items()}
    known=set();pcm=set();texts=set();held={(r["lang"],r["speaker"]) for r in pilot["records"] if r["part"]!="train"};caps=Counter()
    for n,pin in {**chain,**sources}.items():
        if digest(root/n)!=pin:raise ValueError("Changed prior acquisition chain "+n)
        if n not in chain:continue
        for row in read(root/n)["records"]:
            k=(row["lang"],row["id"]);t=(row["lang"],row["textSha256"])
            if k in known or row["pcmSha256"] in pcm or (n!="pilot-corpus-manifest.json" and (row["part"]!="train" or t in texts)):raise ValueError("Duplicate prior original")
            known.add(k);pcm.add(row["pcmSha256"]);texts.add(t)
            if row["part"]=="train":
                sk=(row["lang"],row["speaker"])
                if sk in held:raise ValueError("Held speaker in prior training")
                caps[sk]+=row["seconds"]
    newcaps=Counter();sources_by={s["sha256"]:s for s in c["sources"]}
    if len(sources_by)!=len(c["sources"]):raise ValueError("Duplicate complement sources")
    for row in d["records"]:
        k=("es",row["id"]);t=("es",row["textSha256"]);sk=("es",row["speaker"]);src=sources_by.get(row["sourceSha256"])
        if row["lang"]!="es" or row["part"]!="train" or sk in held or k in known or t in texts or row["pcmSha256"] in pcm or src is None or src["lang"]!="es" or src["partition"]!="train" or src["repository"]!="facebook/multilingual_librispeech" or src["license"]!="CC-BY-4.0" or not 1<=row["seconds"]<=20.5:
            raise ValueError("Changed new original, duplicate or held overlap")
        known.add(k);texts.add(t);pcm.add(row["pcmSha256"]);caps[sk]+=row["seconds"];newcaps[sk]+=row["seconds"]
        if caps[sk]>TOTAL_SPEAKER_CAP+1e-5 or newcaps[sk]>NEW_SPEAKER_CAP+1e-5:raise ValueError("Changed speaker quota")
    rows=d["records"];stats=d["stats"]["es"]
    if len(rows)!=1186 or stats["newRows"]!=1186 or stats["additionalUsedHours"]!=0 or len(newcaps)!=18 or not math.isclose(math.fsum(r["seconds"] for r in rows)/3600,4.99992446180556,rel_tol=1e-10):
        raise ValueError("Changed complement coverage")
    return d,c,derived,cfg

def plan(derived,new):
    rng=np.random.default_rng(SEED)
    en=[r for r in derived["records"] if r["lang"]=="en" and r["part"]=="train"];es=[r for r in derived["records"] if r["lang"]=="es" and r["part"]=="train"]
    e=[en[int(i)] for i in rng.permutation(len(en))[:3*STEPS]];s=[es[int(i)] for i in rng.permutation(len(es))[:STEPS]]
    n=[new[int(i)] for i in rng.permutation(len(new))]
    rows=e+s+n
    schedule=[[3*i,3*i+1,3*i+2,4*STEPS+2*i,4*STEPS+2*i+1,3*STEPS+i] for i in range(STEPS)]
    if len(rows)!=6*STEPS or sorted(j for b in schedule for j in b)!=list(range(len(rows))) or len({(r["lang"],r["id"]) for r in rows})!=len(rows) or any(r["part"]!="train" for r in rows):raise ValueError("Invalid exact train-only schedule")
    return rows,schedule

def models(a):
    base,bm=load_base(a.prior);m=parent(a);pieces=Pieces(read(a.parent/"subwords.json"));adapter=Adapter(len(bm["tokens"]));retained=Joint(adapter,pieces)
    net=TransferJoint(retained,MaskedAcoustic(),[NeuralLM(len(pieces.table[l])) for l in LANGS])
    opt=torch.optim.AdamW(adapter.parameters(),lr=.00020,weight_decay=.001)
    opt.add_param_group({"params":retained.new_parameters(),"lr":.00035})
    opt.add_param_group({"params":net.new_parameters(),"lr":.0004})
    q=torch.load(a.parent/"checkpoint.pt",map_location="cpu",weights_only=True);w=torch.load(a.parent/"weights.pt",map_location="cpu",weights_only=True)
    if q["step"]!=START or q["canExecute"] is not False or q["promotionAllowed"] is not False or set(q["model"])!=set(w) or any(not torch.equal(v,q["model"][k]) for k,v in w.items()):raise ValueError("Changed exact parent optimizer")
    net.load_state_dict(w,strict=True);opt.load_state_dict(q["optimizer"])
    if len(opt.state)!=94 or tensor_hash(opt.state_dict())!=tensor_hash(q["optimizer"]):raise ValueError("Changed parent optimizer serialization")
    torch.set_rng_state(q["torchRng"])
    teacher=copy.deepcopy(net.retained).eval().requires_grad_(False);anchor=copy.deepcopy(net).eval().requires_grad_(False)
    return base,bm,pieces,net,opt,teacher,anchor

def prepare(a):
    d,c,derived,cfg=inputs(a);base,bm,pieces,net,opt,*_=models(a);del base,net,opt,pieces
    profile=read(a.profile)
    if profile["matched"] is not True or profile["parentStoreSha256"]!=OLD_INDEX or profile["trainingProbeRows"]!=3 or profile["heldProbeRows"]!=0 or any(os.environ.get(k,"")!=v for k,v in profile["environment"].items()):raise ValueError("Missing exact train-only legacy profile")
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"))
    tokens=bm["tokens"]
    if d["tokenInventorySha256"]!=canonical_hash(tokens) or d["blockedTextSha256"]!=canonical_hash(sorted(blocked[0])) or d["blockedPhoneSha256"]!=canonical_hash(sorted(blocked[1])):raise ValueError("Changed exclusions or phonetic inventory")
    tokenmap={v:i for i,v in enumerate(tokens) if i>=2}
    rows,schedule=plan(derived,d["records"]);a.out.mkdir(parents=True,exist_ok=False);a.store.mkdir(parents=True,exist_ok=False)
    shutil.copyfile(a.profile,a.out/"profile.json");sealed=[None]*len(rows)
    def consume(offset):
        def f(i,r,pcm,rate,text):
            l=r["lang"];y=ids(text)
            if (l,normalized(text)) in blocked[0]:raise ValueError("Blocked held text")
            clean=public_features(pcm,rate);weak=symbols(l,text);p=[tokenmap[v] for v in weak] if all(v in tokenmap for v in weak) else []
            if p and (l,tuple(p)) in blocked[1]:raise ValueError("Blocked held phones")
            if clean is None or not y or need(y)>(len(clean)+1)//2:raise ValueError("Changed alignment")
            if p and need(p)>(len(clean)+1)//2:p=[]
            tf=public_features(telephone(pcm,rate,int(canonical_hash([l,r["id"],"phone12db"])[:8],16)),8000)
            if tf is not None and max(need(y),need(p))>(len(tf)+1)//2:tf=None
            if bool(p)!=r["weakPhoneAvailable"] or sha_array(clean)!=r["featureSha256"] or (None if tf is None else sha_array(tf))!=r["telephoneFeatureSha256"]:raise ValueError("Exact retained/acquisition feature mismatch: "+l+":"+r["id"])
            j=offset+i;name=f"{j:05d}.npz";path=a.store/name
            np.savez(path,clean=clean,phone=np.zeros((0,clean.shape[1]),np.float32) if tf is None else tf,chars=np.asarray(y,dtype=np.int64),phones=np.asarray(p,dtype=np.int64))
            sealed[j]={"record":r,"file":name,"sha256":digest(path),"chars":y,"phones":p}
        return f
    scan(a,cfg,rows[:4*STEPS],"train",consume(0));scan(a,c,rows[4*STEPS:],"train",consume(4*STEPS))
    if any(v is None for v in sealed):raise ValueError("Incomplete exact training payload")
    write(a.out/"index.json",{"schema":"oa-direct-es-complement-v1","parent":PARENT,"receipt":RECEIPT,"source":SOURCE,"profileSha256":digest(a.out/"profile.json"),"rows":sealed,"schedule":schedule,"heldAudioDecoded":False,"canExecute":False})
    write(a.out/"prepared.json",{"indexSha256":digest(a.out/"index.json"),"rows":len(rows),"newRows":1186,"replayRows":4*STEPS,"steps":STEPS,"canExecute":False})
    print("OA_DIRECT_ES_PREPARED",read(a.out/"prepared.json"),flush=True)

def store(a):
    d,c,derived,cfg=inputs(a);rows,order=plan(derived,d["records"])
    q=read(a.out/"index.json");p=read(a.out/"prepared.json")
    if digest(a.out/"index.json")!=p["indexSha256"] or q["schema"]!="oa-direct-es-complement-v1" or q["parent"]!=PARENT or q["receipt"]!=RECEIPT or q["source"]!=SOURCE or q["profileSha256"]!=digest(a.out/"profile.json") or q["schedule"]!=order or q["heldAudioDecoded"] is not False or q["canExecute"] is not False or p["canExecute"] is not False or len(q["rows"])!=len(rows) or p["rows"]!=len(rows):raise ValueError("Changed exact sealed training plan")
    for i,(v,r) in enumerate(zip(q["rows"],rows)):
        if v["record"]!=r or v["file"]!=f"{i:05d}.npz":raise ValueError("Changed sealed row identity")
    return q,p

def batch(a,q,pos,tokens):
    from oa_public_feature_store import validate_row
    rows=[]
    for i in q["schedule"][pos]:
        v=q["rows"][i];path=a.store/v["file"]
        if digest(path)!=v["sha256"]:raise ValueError("Changed feature file")
        with np.load(path,allow_pickle=False) as d:
            f=d["clean"];tf=d["phone"];y=d["chars"].tolist();p=d["phones"].tolist()
        r=v["record"];tf=tf if len(tf) else None
        if y!=v["chars"] or p!=v["phones"]:raise ValueError("Changed sealed target")
        validate_row(f,tf,y,p,r,(r["lang"],"train"),tokens)
        rows.append((f,tf,y,p,r))
    return rows

def update(a,q,pos,base,bm,pieces,net,opt,teacher,anchor):
    net.train();net.masked.eval()
    loss,stats=objective(base,teacher,anchor,net,pieces,batch(a,q,pos,bm["tokens"]),pos)
    if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite direct update")
    opt.zero_grad(set_to_none=True);loss.backward()
    norm=torch.nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
    return {"loss":float(loss.detach()),"gradientNorm":float(norm),"learning":stats}

def snapshot(a,q,p,net,opt,pos,losses,parity,name):
    seen=[i for b in q["schedule"][:pos] for i in b]
    if len(seen)!=len(set(seen)):raise ValueError("Duplicate coverage")
    new=[i for i in seen if i>=4*STEPS]
    payload={"schema":"oa-direct-es-learning-v1","parent":PARENT,"receipt":RECEIPT,"indexSha256":p["indexSha256"],"step":START+pos,"position":pos,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"seen":seen,"losses":losses,"exactNextStepRecovery":parity,"heldTraining":False,"canExecute":False,"promotionAllowed":False}
    path=a.out/(name+".pt");tmp=path.with_suffix(".tmp");torch.save(payload,tmp);tmp.replace(path)
    report={k:v for k,v in payload.items() if k not in ("model","optimizer","torchRng","seen","losses")}
    report.update({"checkpointSha256":digest(path),"distinctRows":len(seen),"newSpanishRows":len(new),"replayedRows":len(seen)-len(new),"distinctNewSpanishHours":math.fsum(q["rows"][i]["record"]["seconds"] for i in new)/3600,"completeEpoch":pos==STEPS,"meanLoss":sum(v["loss"] for v in losses)/len(losses)})
    write(a.out/(name+"-manifest.json"),report);print("OA_DIRECT_ES_CHECKPOINT",report,flush=True);return report

def train(a,resume):
    q,p=store(a);base,bm,pieces,net,opt,teacher,anchor=models(a)
    initial=state_hash(net);masked={k:v.clone() for k,v in net.masked.state_dict().items()}
    pos=0;losses=[];parity=False
    if resume:
        report=read(a.out/"midpoint-manifest.json");path=a.out/"midpoint.pt"
        if digest(path)!=report["checkpointSha256"]:raise ValueError("Changed midpoint")
        s=torch.load(path,map_location="cpu",weights_only=True)
        if s["parent"]!=PARENT or s["receipt"]!=RECEIPT or s["indexSha256"]!=p["indexSha256"] or s["position"]!=MID or s["step"]!=START+MID or s["seen"]!=[i for b in q["schedule"][:MID] for i in b] or len(s["losses"])!=MID or tensor_hash(s["optimizer"])!=s["optimizerStateSha256"] or s["heldTraining"] is not False or s["canExecute"] is not False or s["promotionAllowed"] is not False:raise ValueError("Changed interrupted state")
        net.load_state_dict(s["model"],strict=True);opt.load_state_dict(s["optimizer"]);torch.set_rng_state(s["torchRng"])
        if state_hash(net)!=s["stateSha256"]:raise ValueError("Changed midpoint state")
        pos=MID;losses=s["losses"];w=read(a.out/"next-step-witness.json")
        z=update(a,q,pos,base,bm,pieces,net,opt,teacher,anchor)
        if w["checkpointSha256"]!=report["checkpointSha256"] or w["metrics"]!=z or w["stateSha256"]!=state_hash(net) or w["optimizerStateSha256"]!=tensor_hash(opt.state_dict()) or w["rngSha256"]!=tensor_hash(torch.get_rng_state()):raise ValueError("Exact direct recovery failed")
        losses.append(z);pos+=1;parity=True
    while pos<(STEPS if resume else MID):
        z=update(a,q,pos,base,bm,pieces,net,opt,teacher,anchor);losses.append(z);pos+=1
        if pos%64==0:print("OA_DIRECT_ES_STEP",pos,z,flush=True)
    if resume:
        if state_hash(net)==initial or any(not torch.equal(v,net.masked.state_dict()[k]) for k,v in masked.items()) or any(p.grad is not None for p in base.parameters()):raise ValueError("Invalid actual learning or frozen lineage")
        report=snapshot(a,q,p,net,opt,pos,losses,parity,"final")
        if report["newSpanishRows"]!=1186 or report["replayedRows"]!=2372 or not math.isclose(report["distinctNewSpanishHours"],4.99992446180556,rel_tol=1e-10) or not parity:raise ValueError("Incomplete actual new Spanish learning")
    else:
        report=snapshot(a,q,p,net,opt,pos,losses,False,"midpoint");z=update(a,q,pos,base,bm,pieces,net,opt,teacher,anchor)
        write(a.out/"next-step-witness.json",{"checkpointSha256":report["checkpointSha256"],"metrics":z,"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"rngSha256":tensor_hash(torch.get_rng_state())})

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--phase",choices=("prepare","first","finish"),required=True)
    for k in ("prior","guided","parent","receipt","pilot","sources","profile","cache","store","out","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="prepare":prepare(a)
    else:train(a,a.phase=="finish")
if __name__=="__main__":main()
