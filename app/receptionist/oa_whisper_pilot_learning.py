"""Expand the two exact passed train-only acoustic controls to one full pilot epoch.
Immutable original PCM/transcript identities, independent 80-band feature store,
same duration-bucket schedule, exact interrupted next-step recovery. No held
audio is decoded until the separate frozen evaluation phase. No promotion.
"""
import argparse,hashlib,io,json,math,time
from pathlib import Path
from collections import Counter,defaultdict
import numpy as np
import torch
from oa_human_corpus import ALPHABET,LANGS,ids,need,textnorm,canonical_hash,digest,download,transcript_column,telephone
from oa_whisper_frontend_probe import Encoder,features,state_hash,write,sha_bytes,PILOT_CORPUS,PILOT_SOURCE,MODES
from oa_acoustic_first_model import objective,decode
from oa_own_sequence_control import scores
CONTROL_COMPARISON="7ddd4f59b621c5223760c6430812690d6ce7167bc5204a8cb6ae38837686b10a"
CONTROL_DATA="0262353739fc4d939fa2a81e00e8b1396acfa5ae7b75d44710be758ea18db16d"
CONTROL={
 "native16":("97c8c0461550b0d126f2b4660db10d8637599067f271a55d59be700809c9ac41","f3e26c1586c6df50a462efc4151fa97aee7ef0f2f4e4b9c39b6fed0c330ee52f"),
 "bandlimited8":("988f35257b4174534aa50de72102734398a4a94112ce27266f273be8118906fb","32aaec2a10b0dd05fbd287da4ef18fd2a94f6e548ee950f9a62411c7bb6475ff")}
TRAIN_ROWS={"en":3327,"es":2825}
TRAIN_HOURS={"en":11.999536215277772,"es":11.999378368055542}
MID=256
SEED=20262601

def read(p):return json.loads(p.read_text(encoding="utf8"))
def tensor_hash(value):
    h=hashlib.sha256()
    def add(x):
        if torch.is_tensor(x):
            a=x.detach().cpu().contiguous().numpy();h.update(("tensor:"+str(a.dtype)+":"+str(a.shape)+":").encode());h.update(a.tobytes())
        elif isinstance(x,dict):
            h.update(b"{")
            for k in sorted(x,key=lambda v:(type(v).__name__,str(v))):add(k);add(x[k])
            h.update(b"}")
        elif isinstance(x,(list,tuple)):
            h.update(b"[")
            for v in x:add(v)
            h.update(b"]")
        else:h.update(json.dumps(x,sort_keys=True,allow_nan=False).encode()+b";")
    add(value);return h.hexdigest()

def immutable(a):
    p=a.pilot/"corpus-manifest.json"
    if digest(p)!=PILOT_CORPUS or digest(a.sources)!=PILOT_SOURCE:raise ValueError("Changed immutable pilot")
    m=read(p);cfg=read(a.sources)
    if m["sources"]!=cfg or m["sourceManifestSha256"]!=PILOT_SOURCE or m["testAudioDecoded"] is not False or m["testReserved"] is not True or cfg["license"]!="CC-BY-4.0":raise ValueError("Changed source or split rules")
    train=[r for r in m["records"] if r["part"]=="train"]
    held={(r["lang"],r["speaker"]) for r in m["records"] if r["part"]!="train"}
    if Counter(r["lang"] for r in train)!=TRAIN_ROWS or len({(r["lang"],r["id"]) for r in m["records"]})!=len(m["records"]) or len({r["pcmSha256"] for r in m["records"]})!=len(m["records"]) or any((r["lang"],r["speaker"]) in held for r in train):raise ValueError("Changed original training pool")
    return m,cfg,train

def validate_control_metadata(c,d):
    # The immutable comparison summarizes models; the separately pinned data
    # manifest carries the actual training split and provenance declarations.
    if (c.get("dataManifestSha256")!=CONTROL_DATA or
        c.get("diagnosticOnly") is not True or c.get("canExecute") is not False or
        c.get("promotionAllowed") is not False or
        d.get("schema")!="oa-whisper-inspired-logmel-control-v1" or
        d.get("diagnosticOnly") is not True or d.get("canExecute") is not False or
        d.get("heldTraining") is not False or d.get("heldAudioDecoded") is not False or
        d.get("testReserved") is not True or d.get("noExternalPretrainedModel") is not True or
        d.get("pilotCorpusSha256")!=PILOT_CORPUS or d.get("sourceSha256")!=PILOT_SOURCE or
        d.get("sampleRate")!=16000 or d.get("melBands")!=80):
        raise ValueError("Control split, provenance or promotion gate not established")
    # A contradictory optional report flag is also inadmissible.
    if "heldTraining" in c and c["heldTraining"] is not False:
        raise ValueError("Comparison contradicts train-only manifest")

def control(a):
    if digest(a.control/"comparison.json")!=CONTROL_COMPARISON or digest(a.control/"data-manifest.json")!=CONTROL_DATA:raise ValueError("Changed completed learning control")
    c=read(a.control/"comparison.json");d=read(a.control/"data-manifest.json")
    match=[m for m in c["models"] if m["mode"]==a.mode]
    validate_control_metadata(c,d)
    if len(match)!=1 or match[0]["controlGate"] is not True or match[0]["steps"]!=512 or match[0]["rows"]!=12 or len(d["selected"])!=12:raise ValueError("Control gate not established")
    pin,weight=CONTROL[a.mode];m=match[0];path=a.control/(a.mode+"-final.pt")
    if m["checkpointSha256"]!=pin or m["weightsSha256"]!=weight or digest(path)!=pin:raise ValueError("Changed exact successful parent")
    return d,path,pin,weight

def scan(a,cfg,selected,part,consume):
    import pyarrow.parquet as pq
    import soundfile as sf
    wanted=defaultdict(dict)
    for i,r in enumerate(selected):
        if r["part"]!=part or r["row"] in wanted[r["sourceSha256"]]:raise ValueError("Changed selected source row")
        wanted[r["sourceSha256"]][r["row"]]=(i,r)
    found=set();a.cache.mkdir(parents=True,exist_ok=True)
    for s in cfg["sources"]:
        todo=wanted.get(s["sha256"])
        if not todo:continue
        if s["partition"]!=part or part not in ("train","validation"):raise ValueError("Wrong partition; test audio prohibited")
        path=download(s,a.cache);pf=pq.ParquetFile(path);col=transcript_column(pf,s["lang"]);offset=-1;count=0
        for b in pf.iter_batches(batch_size=24,columns=["id","speaker_id",col,"audio"]):
            for row in b.to_pylist():
                offset+=1
                if offset not in todo:continue
                i,r=todo[offset];l=s["lang"];t=textnorm(str(row[col]))
                if i in found or r["lang"]!=l or r["id"]!=str(row["id"]) or r["speaker"]!=sha_bytes((l+":"+str(row["speaker_id"])).encode()) or r["textSha256"]!=canonical_hash(t):raise ValueError("Changed original text or speaker identity")
                x,rate=sf.read(io.BytesIO(row["audio"]["bytes"]),dtype="float32",always_2d=True)
                if x.shape[1]!=1 or len(x)/rate!=r["seconds"]:raise ValueError("Changed original duration")
                pcm=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes()
                if sha_bytes(pcm)!=r["pcmSha256"]:raise ValueError("Changed original PCM")
                consume(i,r,pcm,rate,t);found.add(i);count+=1
            if count==len(todo):break
        if count!=len(todo):raise ValueError("Incomplete source coverage")
        path.unlink();print("OA_WHISPER_PILOT_SOURCE "+json.dumps({"part":part,"source":s["sha256"],"covered":len(found),"total":len(selected)}),flush=True)
    if found!=set(range(len(selected))):raise ValueError("Incomplete exact source reconstruction")

def schedule(rows):
    rng=np.random.default_rng(SEED);buckets=defaultdict(list)
    for i,r in enumerate(rows):buckets[int(r["seconds"]//2)].append(i)
    batch=[]
    for k in sorted(buckets):
        a=buckets[k];order=rng.permutation(len(a));size=8 if k<7 else 4
        batch.extend([[a[int(i)] for i in order[j:j+size]] for j in range(0,len(a),size)])
    result=[batch[int(i)] for i in rng.permutation(len(batch))]
    flat=[i for x in result for i in x]
    if len(flat)!=len(rows) or set(flat)!=set(range(len(rows))) or len(result)<=MID:raise ValueError("Incomplete deterministic epoch schedule")
    return result

def verified_profile(a,d,path):
    import os
    from oa_whisper_pilot_profile import KEYS,exact_match
    q=read(path)
    expected=[r["features"][a.mode] for r in d["selected"]]
    env=q.get("environment")
    if (q.get("schema")!="oa-whisper-pilot-profile-v1" or q.get("mode")!=a.mode or
        q.get("controlDataSha256")!=CONTROL_DATA or q.get("controlComparisonSha256")!=CONTROL_COMPARISON or
        q.get("trainingProbeRows")!=12 or q.get("heldProbeRows")!=0 or q.get("canExecute") is not False or
        q.get("expectedHashes")!=expected or not exact_match(expected,q.get("matchedHashes") or []) or
        not isinstance(env,dict) or set(env)!=set(KEYS) or
        any(os.environ.get(k,"")!=v for k,v in env.items())):
        raise ValueError("Missing or changed exact train-only frontend profile")
    return q

def prepare(a):
    m,cfg,train=immutable(a);d,*_=control(a)
    if a.profile is None:raise ValueError("Explicit exact frontend profile required")
    verified_profile(a,d,a.profile)
    a.store.mkdir(parents=True,exist_ok=False);a.out.mkdir(parents=True,exist_ok=False)
    (a.out/"frontend-profile.json").write_bytes(a.profile.read_bytes())
    controls={(r["lang"],r["id"]):r for r in d["selected"]};seen=set();new=[None]*len(train)
    def consume(i,r,pcm,rate,t):
        f=features(pcm,rate,a.mode);y=ids(t)
        if not y or need(y)>(len(f)+1)//2:raise ValueError("New frontend alignment failed")
        f=f.numpy().astype("<f4");h=sha_bytes(f.tobytes());key=(r["lang"],r["id"])
        if key in controls:
            c=controls[key]
            if c["pcmSha256"]!=r["pcmSha256"] or c["textSha256"]!=r["textSha256"] or c["originalRate"]!=rate:raise ValueError("Changed original control identity")
            if c["features"][a.mode]!=h:raise ValueError("Exact feature profile failed on "+r["lang"]+":"+r["id"]+" expected="+c["features"][a.mode]+" observed="+h)
            seen.add(key)
        name=f"{i:05d}.npy";p=a.store/name;np.save(p,f,allow_pickle=False)
        new[i]={**r,"originalFeatureSha256":r["featureSha256"],"newFeatureSha256":h,"featureFileSha256":digest(p),"originalRate":rate,"frames":len(f),"target":y,"featureFile":name}
    scan(a,cfg,train,"train",consume)
    if seen!=set(controls):raise ValueError("Incomplete exact prior control feature replay")
    for l in LANGS:
        if not math.isclose(math.fsum(r["seconds"] for r in new if r["lang"]==l)/3600,TRAIN_HOURS[l],rel_tol=1e-10):raise ValueError("Changed original training duration")
    order=schedule(new)
    index={"schema":"oa-whisper-pilot-store-v1","mode":a.mode,"sampleRate":16000,"melBands":80,"pilotSha256":PILOT_CORPUS,"sourceSha256":PILOT_SOURCE,"controlDataSha256":CONTROL_DATA,"controlComparisonSha256":CONTROL_COMPARISON,"controlRowsVerified":12,"frontendProfileSha256":digest(a.out/"frontend-profile.json"),"heldAudioDecoded":False,"testReserved":True,"canExecute":False,"rows":new,"schedule":order,"scheduleSha256":canonical_hash(order)}
    write(a.out/"train-index.json",index)
    write(a.out/"prepared.json",{"mode":a.mode,"rows":len(new),"stepsInEpoch":len(order),"trainIndexSha256":digest(a.out/"train-index.json"),"scheduleSha256":index["scheduleSha256"],"canExecute":False,"heldAudioDecoded":False})
    print("OA_WHISPER_PILOT_PREPARED "+json.dumps(read(a.out/"prepared.json")),flush=True)

def store(a):
    m,cfg,original=immutable(a);q=read(a.out/"train-index.json");p=read(a.out/"prepared.json")
    d,*_=control(a);profile=a.out/"frontend-profile.json"
    if digest(profile)!=q.get("frontendProfileSha256"):raise ValueError("Changed stored frontend profile")
    verified_profile(a,d,profile)
    if digest(a.out/"train-index.json")!=p["trainIndexSha256"] or q["mode"]!=a.mode or q["pilotSha256"]!=PILOT_CORPUS or q["sourceSha256"]!=PILOT_SOURCE or q["controlDataSha256"]!=CONTROL_DATA or q["controlRowsVerified"]!=12 or q["heldAudioDecoded"] is not False or q["canExecute"] is not False or q["testReserved"] is not True or len(q["rows"])!=len(original):raise ValueError("Changed train-only store")
    rows=q["rows"]
    for i,(r,o) in enumerate(zip(rows,original)):
        if any(r[k]!=v for k,v in o.items()) or r["featureFile"]!=f"{i:05d}.npy" or canonical_hash("".join(ALPHABET[t] for t in r["target"]))!=r["textSha256"]:raise ValueError("Changed original training row")
    batches=schedule(rows)
    if batches!=q["schedule"] or canonical_hash(batches)!=q["scheduleSha256"] or q["scheduleSha256"]!=p["scheduleSha256"]:raise ValueError("Changed exact epoch order")
    return q,p

def pad(fs):
    n=torch.tensor([len(f) for f in fs]);x=torch.zeros(len(fs),int(n.max()),80)
    for i,f in enumerate(fs):x[i,:len(f)]=f
    return x,n
def training_batch(a,index,loc):
    rr=[index["rows"][i] for i in loc];fs=[]
    for r in rr:
        path=a.store/r["featureFile"]
        if digest(path)!=r["featureFileSha256"]:raise ValueError("Changed local feature file")
        f=np.load(path,allow_pickle=False)
        if f.dtype!=np.float32 or f.shape!=(r["frames"],80) or sha_bytes(f.astype("<f4",copy=False).tobytes())!=r["newFeatureSha256"] or not np.isfinite(f).all():raise ValueError("Changed new feature payload")
        fs.append(torch.from_numpy(f))
    return *pad(fs),[r["target"] for r in rr]

def update(a,index,net,opt,position):
    # Predeclared identical continuation schedule, no held-driven tuning.
    lr=.0003+.0007*min(1.,(position+1)/64) if position<64 else .001-.0005*(position-64)/max(1,len(index["schedule"])-64)
    for group in opt.param_groups:group["lr"]=lr
    x,n,y=training_batch(a,index,index["schedule"][position]);net.train();p,k=net(x,n);loss=objective(p,k,y)
    opt.zero_grad(set_to_none=True);loss.backward();norm=torch.nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
    return {"loss":float(loss.detach()),"gradientNorm":float(norm),"lr":lr}

def snapshot(a,index,prep,net,opt,position,name,losses,parity):
    seen=[i for loc in index["schedule"][:position] for i in loc]
    if len(seen)!=len(set(seen)):raise ValueError("Repeated original row in full epoch")
    q={"schema":"oa-whisper-pilot-learning-v1","mode":a.mode,"parentCheckpointSha256":CONTROL[a.mode][0],"parentStateSha256":CONTROL[a.mode][1],"trainIndexSha256":prep["trainIndexSha256"],"scheduleSha256":index["scheduleSha256"],"position":position,"steps":512+position,"model":net.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"seen":seen,"losses":losses,"exactNextStepRecovery":parity,"heldTraining":False,"canExecute":False,"promotionAllowed":False}
    path=a.out/(name+".pt");temp=path.with_suffix(".tmp");torch.save(q,temp);temp.replace(path)
    report={k:v for k,v in q.items() if k not in ("model","optimizer","torchRng","seen","losses")}
    report.update({"checkpointSha256":digest(path),"distinctRows":dict(Counter(index["rows"][i]["lang"] for i in seen)),"distinctUsedHours":{l:math.fsum(index["rows"][i]["seconds"] for i in seen if index["rows"][i]["lang"]==l)/3600 for l in LANGS},"completeEpoch":position==len(index["schedule"]),"meanLoss":float(np.mean(losses)),"parameters":sum(x.numel() for x in net.parameters()),"newGlobalUsedHours":0})
    write(a.out/(name+"-manifest.json"),report)
    print("OA_WHISPER_PILOT_CHECKPOINT "+json.dumps(report),flush=True)
    return report

def train(a,resume):
    index,prep=store(a);d,parent,pin,w=control(a)
    net=Encoder();opt=torch.optim.AdamW(net.parameters());position=0;losses=[];parity=False
    if not resume:
        q=torch.load(parent,map_location="cpu",weights_only=True)
        if q["step"]!=512 or q["mode"]!=a.mode or q["stateSha256"]!=w or q["canExecute"] is not False:raise ValueError("Changed successful control checkpoint")
    else:
        mid=a.out/"midpoint.pt";m=read(a.out/"midpoint-manifest.json")
        if digest(mid)!=m["checkpointSha256"] or m["position"]!=MID or m["trainIndexSha256"]!=prep["trainIndexSha256"] or m["scheduleSha256"]!=index["scheduleSha256"] or m["parentCheckpointSha256"]!=pin:raise ValueError("Changed interrupted pilot checkpoint")
        q=torch.load(mid,map_location="cpu",weights_only=True)
        position=q["position"];losses=q["losses"]
        if q["mode"]!=a.mode or q["steps"]!=512+MID or q["seen"]!=[i for loc in index["schedule"][:MID] for i in loc] or len(losses)!=MID or q["optimizerStateSha256"]!=tensor_hash(q["optimizer"]) or q["canExecute"] is not False or q["promotionAllowed"] is not False:raise ValueError("Changed interrupted optimizer or coverage")
    net.load_state_dict(q["model"],strict=True);opt.load_state_dict(q["optimizer"]);torch.set_rng_state(q["torchRng"])
    if state_hash(net)!=q["stateSha256"]:raise ValueError("Changed learned tensors")
    if resume:
        witness=read(a.out/"next-step-witness.json")
        if witness["checkpointSha256"]!=m["checkpointSha256"] or witness["position"]!=MID+1 or witness["canExecute"] is not False:raise ValueError("Changed next step witness")
        z=update(a,index,net,opt,position)
        if z!=witness["metrics"] or state_hash(net)!=witness["stateSha256"] or tensor_hash(opt.state_dict())!=witness["optimizerStateSha256"] or tensor_hash(torch.get_rng_state())!=witness["rngSha256"]:raise ValueError("Interrupted next optimizer step differs")
        losses.append(z["loss"]);position+=1;parity=True
        print("OA_WHISPER_PILOT_EXACT_RESUME "+json.dumps({"position":position,"exactNextStep":True}),flush=True)
    limit=len(index["schedule"]) if resume else MID
    while position<limit:
        z=update(a,index,net,opt,position);losses.append(z["loss"]);position+=1
        if position%64==0:print("OA_WHISPER_PILOT_STEP "+json.dumps({"position":position,"total":len(index["schedule"]),**z}),flush=True)
    if not resume:
        mid=snapshot(a,index,prep,net,opt,position,"midpoint",losses,False)
        # A counterfactual one-step witness from the still-live state; not counted
        # as a saved training update. The next process must reproduce it exactly.
        z=update(a,index,net,opt,position)
        write(a.out/"next-step-witness.json",{"checkpointSha256":mid["checkpointSha256"],"position":position+1,"metrics":z,"stateSha256":state_hash(net),"optimizerStateSha256":tensor_hash(opt.state_dict()),"rngSha256":tensor_hash(torch.get_rng_state()),"canExecute":False})
    else:
        final=snapshot(a,index,prep,net,opt,position,"final",losses,parity)
        if final["distinctRows"]!=TRAIN_ROWS or any(not math.isclose(final["distinctUsedHours"][l],TRAIN_HOURS[l],rel_tol=1e-10) for l in LANGS) or final["stateSha256"]==w or not final["completeEpoch"] or not parity:raise ValueError("Incomplete actual full-pilot learning")

@torch.no_grad()
def score_rows(net,rs):
    pred=[]
    for i in range(0,len(rs),8):
        chunk=rs[i:i+8];x,n=pad([v[0] for v in chunk]);lp,k=net(x,n)
        for h,r in zip(decode(lp,k),chunk):pred.append({**r[2],"reference":r[1],"hypothesis":h})
    return scores([r["reference"] for r in pred],[r["hypothesis"] for r in pred]),pred

def evaluation(a):
    from oa_human_asr_train import CHALLENGE_PIN
    m,cfg,_=immutable(a);index,prep=store(a);control(a)
    final=read(a.out/"final-manifest.json");p=a.out/"final.pt"
    if digest(p)!=final["checkpointSha256"] or final["completeEpoch"] is not True or final["exactNextStepRecovery"] is not True or final["distinctRows"]!=TRAIN_ROWS or final["trainIndexSha256"]!=prep["trainIndexSha256"] or final["canExecute"] is not False:raise ValueError("No exact completed frozen epoch")
    q=torch.load(p,map_location="cpu",weights_only=True);net=Encoder();net.load_state_dict(q["model"],strict=True);net.eval()
    if state_hash(net)!=final["stateSha256"] or q["heldTraining"] is not False or q["promotionAllowed"] is not False:raise ValueError("Changed frozen candidate")
    selected=[]
    for l in LANGS:selected.extend(sorted([r for r in m["records"] if r["lang"]==l and r["part"]=="validation"],key=lambda r:canonical_hash([r["id"],"fixed-human-dev-v1"]))[:160])
    if Counter(r["lang"] for r in selected)!={"en":160,"es":119}:raise ValueError("Changed retained human cohort")
    held=defaultdict(list)
    def consume(i,r,pcm,rate,t):
        key={"lang":r["lang"],"id":r["id"],"originalPcmSha256":r["pcmSha256"],"cohort":"human"}
        for chan in ("clean","telephone"):
            if chan=="telephone":
                if r["telephoneFeatureSha256"] is None:continue
                seed=int(canonical_hash([r["lang"],r["id"],"phone12db"])[:8],16);raw=telephone(pcm,rate,seed);sr=8000
            else:raw=pcm;sr=rate
            f=features(raw,sr,a.mode);held[r["lang"]+":"+chan].append((f,t,{**key,"condition":chan,"inputPcmSha256":sha_bytes(raw),"featureSha256":sha_bytes(f.numpy().astype("<f4").tobytes())}))
    scan(a,cfg,selected,"validation",consume)
    groups={};rows=[]
    for key,rs in held.items():
        groups["human:"+key],p0=score_rows(net,rs);rows+=p0
    if len(rows)!=558 or sum(x["words"] for x in groups.values())!=14280:raise ValueError("Incomplete exact human reference")
    for l in LANGS:
        root=getattr(a,"challenge_"+l);plan=read(root/"plan.json");old=read(root/"results.json")
        if digest(root/"plan.json")!=CHALLENGE_PIN[l] or len(plan)!=33 or old["failures"]:raise ValueError("Changed retained clinic plan")
        refs={(r["text"],r["condition"]):r for r in old["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
        if len(refs)!=66:raise ValueError("Changed clinic reference inventory")
        for chan in ("clean","phone12db"):
            rs=[]
            for i,r in enumerate(plan):
                raw=(root/f"{i}-{chan}.pcm").read_bytes();ref=refs[r["text"],chan]
                if sha_bytes(raw)!=ref["pcmSha256"] or ref["phones"]!=r["phones"]:raise ValueError("Changed exact clinic PCM")
                f=features(raw,8000,a.mode);rs.append((f,textnorm(r["text"]),{"lang":l,"id":str(i),"cohort":"clinic","condition":chan,"inputPcmSha256":sha_bytes(raw),"featureSha256":sha_bytes(f.numpy().astype("<f4").tobytes())}))
            groups["clinic:"+l+":"+chan],p0=score_rows(net,rs);rows+=p0
    if len(rows)!=690 or sum(v["words"] for k,v in groups.items() if k.startswith("clinic:"))!=1056 or state_hash(net)!=final["stateSha256"]:raise ValueError("Incomplete exact frozen evaluation")
    write(a.out/"evaluation.json",{"schema":"oa-whisper-pilot-frozen-evaluation-v1","mode":a.mode,"canExecute":False,"promotionAllowed":False,"heldTraining":False,"testReserved":True,"checkpointSha256":final["checkpointSha256"],"stateSha256":final["stateSha256"],"groups":groups,"rows":rows,"limitations":"Exact retained original PCM/transcript identities and legacy telephone condition; new separately versioned features. Frozen full-pilot development regression, not a fresh blind test, endpoint proof or operational acceptance."})
    print("OA_WHISPER_PILOT_FROZEN_EVAL "+json.dumps(groups),flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--mode",choices=MODES,required=True);p.add_argument("--phase",choices=("prepare","first","finish","evaluate"),required=True)
    for k in ("pilot","sources","control","cache","store","out"):p.add_argument("--"+k,type=Path,required=True)
    for k in ("challenge_en","challenge_es","profile"):p.add_argument("--"+k,type=Path)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="prepare":prepare(a)
    elif a.phase=="first":train(a,False)
    elif a.phase=="finish":train(a,True)
    else:
        if a.challenge_en is None or a.challenge_es is None:raise ValueError("Separate held artifacts required")
        evaluation(a)
if __name__=="__main__":main()
