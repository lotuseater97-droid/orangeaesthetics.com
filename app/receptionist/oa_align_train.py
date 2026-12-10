"""Correct persistent CTC blank collapse with monotonic weak alignment.
Resume exact learned encoder weights; deliberately reset Adam moments for the
changed objective. No reference timing is claimed from synthetic IPA labels.
"""
import argparse,json,time,math
from pathlib import Path
from oa_sequence import np,ARCH,DIMS,LABELS,LANGS,UNKNOWN,MIN_SCORE,MIN_MARGIN,digest,collapse_ctc,canonical_hash
from oa_sequence_train import SequenceModel,parameters,torch,nn,collate
from oa_more_train import Combined
from oa_complete_corpus import CompleteCorpus,FRONT_SHA,key
from oa_phone_metrics import edit_distance
SEED=20261221
STEPS=384
WARM=80
PRIOR_WEIGHTS="262a7cbb44e0fa01b61f72c34a030a33ea8b0b4e2a7a6baf719294e9bf471482"
PRIOR_CORPUS="b71575e72fcd9a8473a01d0a4a28e4431a5fa9cde8c52c08b7253cd133003ac3"
SEM=("price","service_info","service_request","callback","hours","membership","location","human","clinical","emergency","unknown")
def monotonic_targets(logits,phones,posterior_weight):
    # CTC Viterbi with a diagonal prior, nonblank conditional likelihood and
    # explicit blank penalty. It cannot choose the all-blank path and preserves
    # repeated labels via required separating blanks. No ground-truth timing.
    lp=np.asarray(logits,dtype=np.float64);p=list(map(int,phones));t,v=lp.shape
    if not p or any(not 2<=x<v for x in p) or t<len(p)+sum(a==b for a,b in zip(p,p[1:])) or not np.isfinite(lp).all():raise ValueError("Impossible weak alignment")
    symbols=np.array([0]+[x for q in p for x in (q,0)],dtype=int)
    n=len(symbols);idx=np.arange(n);prior=np.linspace(0,t-1,n)
    # Conditional distribution over nonblank symbols removes the trivial
    # global blank bias; blank remains an explicit possible alignment state.
    non=lp[:,1:];non=non-non.max(1,keepdims=True);non-=np.log(np.exp(non).sum(1,keepdims=True))
    obs=np.full((t,n),-1.5,dtype=np.float64);odd=idx%2==1
    obs[:,odd]=posterior_weight*non[:,symbols[odd]-1]
    width=max(2.,t/max(1,len(p))*1.75)
    obs-=.55*((np.arange(t)[:,None]-prior[None,:])/width)**2
    back=np.full((t,n),-1,dtype=np.int16);score=np.full(n,-np.inf)
    score[0]=obs[0,0];score[1]=obs[0,1]
    skip=(idx>=2)&odd&(symbols!=np.roll(symbols,2))
    for i in range(1,t):
        prev=np.stack((score,np.r_[-np.inf,score[:-1]],np.r_[-np.inf,-np.inf,score[:-2]]))
        prev[2,~skip]=-np.inf
        move=prev.argmax(0);score=prev[move,idx]+obs[i];back[i]=idx-move
    state=n-1 if score[-1]>=score[-2] else n-2
    if not np.isfinite(score[state]):raise ValueError("No monotonic alignment")
    result=np.empty(t,dtype=np.int64)
    for i in range(t-1,-1,-1):
        result[i]=symbols[state]
        if i:state=int(back[i,state])
    if collapse_ctc(result)!=tuple(p):raise ValueError("Weak alignment changed target")
    return result
def frame_loss(phon,count,p,pl,weight):
    targets=torch.full(phon.shape[:2],-100,dtype=torch.long,device=phon.device);offset=0
    for i,(n,k) in enumerate(zip(count.tolist(),pl.tolist())):
        y=monotonic_targets(phon[i,:n].detach().cpu().numpy(),p[offset:offset+k].tolist(),weight)
        targets[i,:n]=torch.from_numpy(y).to(phon.device);offset+=k
    weights=torch.ones(phon.shape[-1],device=phon.device);weights[0]=.25
    return nn.functional.cross_entropy(phon.transpose(1,2),targets,weight=weights,ignore_index=-100)
def output_hidden(model,batch,head):
    f,l,lang,*_=batch;hidden=[]
    h=model.norm.register_forward_hook(lambda _m,_i,x:hidden.append(x))
    try:ph,logits,count=model(f,l,lang)
    finally:h.remove()
    x=hidden[0];valid=torch.arange(x.shape[1],device=x.device)[None,:]<count[:,None]
    pooled=(x*valid[:,:,None]).sum(1)/count[:,None].clamp(min=1)
    return ph,logits,count,head(pooled)
def question_batch(c,locs):
    examples=[c.qexample(q) for q in locs];batch=collate(examples)
    sem=torch.zeros((len(locs),len(SEM)))
    for i,(_,r) in enumerate(examples):
        for label in r["labels"]:sem[i,SEM.index(label)]=1.
    return batch,sem
def summarize(model,head,c,groups,question=False):
    model.eval();head.eval();rows=[]
    with torch.no_grad():
        for group,locs in groups.items():
            for loc in locs:
                f,r=c.qexample(loc) if question else c.example(loc)
                batch=collate([(f,r)]);ph,logits,n,sem=output_hidden(model,batch,head)
                hyp=list(collapse_ctc(ph[0,:n[0]].argmax(-1).tolist()))
                row={"group":group,"lang":r["lang"],"text":r.get("text",r.get("phrase")),"voice":r["voice"],"condition":r["condition"],"reference":r["phones"],"hypothesis":hyp,"edits":edit_distance(r["phones"],hyp),"blank":not hyp}
                if question:
                    proposal=c.front.question(r["lang"],hyp,True)
                    probs=sem[0].sigmoid().tolist()
                    labels=[k for k,v in zip(SEM,probs) if v>=.85]
                    row.update({"labels":r["labels"],"semanticLabels":labels,"semanticUnknownScore":probs[-1],"semanticScores":dict(zip(SEM,probs)),"decodedText":proposal["text"],"decodedDecision":proposal["decision"],"exactText":proposal["text"]==r["text"],"requiresPhysicalKeypad":True,"canExecute":False})
                else:row["intentCorrect"]=LABELS[int(logits[0].argmax())]==(r["lang"],r["label"])
                rows.append(row)
    model.train();head.train()
    metrics={}
    for r in rows:
        g=metrics.setdefault(r["group"],{"rows":0,"blank":0,"edits":0,"symbols":0,"exact":0,"intentCorrect":0,"exactText":0,"semanticExact":0})
        g["rows"]+=1;g["blank"]+=int(r["blank"]);g["edits"]+=r["edits"];g["symbols"]+=len(r["reference"]);g["exact"]+=int(r["edits"]==0)
        g["intentCorrect"]+=int(r.get("intentCorrect",False));g["exactText"]+=int(r.get("exactText",False))
        g["semanticExact"]+=int(question and set(r["labels"])==set(r["semanticLabels"]))
    for g in metrics.values():g["phoneSymbolErrorRate"]=g["edits"]/g["symbols"]
    return {"groups":metrics,"rows":rows}
def save(out,model,head,opt,c,q,step):
    p=out/"checkpoint.pt";tmp=p.with_suffix(".tmp")
    torch.save({"synthetic":True,"architecture":ARCH,"phase":"weak-monotonic-alignment-v1","corpusSha256":c.sha,"phraseSha256":q.sha,"tokens":c.tokens,"step":step,"model":model.state_dict(),"semantic":head.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"semanticLabels":list(SEM)},tmp);tmp.replace(p)
    (out/"checkpoint.json").write_text(json.dumps({"sha256":digest(p),"step":step,"bytes":p.stat().st_size,"corpusSha256":c.sha,"phraseSha256":q.sha}),encoding="utf8")
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("base","extension","phrase","plan","initial","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=Combined(a.base,a.extension);q=CompleteCorpus(a.phrase,a.plan)
    if c.sha!=PRIOR_CORPUS or c.tokens!=q.tokens or digest(a.initial/"weights.pt")!=PRIOR_WEIGHTS:raise ValueError("Changed continued weights or corpus")
    old=json.loads((a.initial/"manifest.json").read_text(encoding="utf8"))
    if old["steps"]!=1216 or old["tokens"]!=c.tokens or old["weightsSha256"]!=PRIOR_WEIGHTS:raise ValueError("Changed exact training lineage")
    model=SequenceModel(len(c.tokens),**DIMS).cpu();model.load_state_dict(torch.load(a.initial/"weights.pt",map_location="cpu",weights_only=True),strict=True)
    head=nn.Sequential(nn.LayerNorm(DIMS["width"]),nn.Linear(DIMS["width"],128),nn.GELU(),nn.Linear(128,len(SEM)))
    # Exclude any question dev phone identity already present in short command
    # training; likewise exclude these from reporting novel phrase generalization.
    shortkeys={key(r["lang"],r["phones"]) for _,rows in c.shards for r in rows}
    qt={};qd={}
    for (lang,part),locs in q.question.items():
        if part=="train":qt[lang]=locs
        else:qd[lang+":"+part]=[x for x in locs if key(lang,q.qexample(x)[1]["phones"]) not in shortkeys]
    if any(not v for v in qd.values()):raise ValueError("Missing disjoint question development cases")
    # Bounded fixed actual heldout full-question features, equal language/split.
    qd={k:[v[i] for i in np.linspace(0,len(v)-1,min(32,len(v)),dtype=int)] for k,v in qd.items()}
    # A small training-only sentinel diagnoses whether alignment is learned at all.
    short={lang:[] for lang in LANGS}
    for (lang,label,cond),voices in c.groups.items():
        if cond!="clean":continue
        pool=[loc for v in voices.values() for loc in v if len(c.shards[loc[0]][1][loc[1]]["phones"])<=18]
        if pool:short[lang].append(pool)
    if any(not v for v in short.values()):raise ValueError("Missing short curriculum")
    sentinel={lang:[pool[0] for pool in short[lang][:12]] for lang in LANGS}
    a.out.mkdir(parents=True,exist_ok=False);opt=torch.optim.AdamW([*model.parameters(),*head.parameters()],lr=.00012,weight_decay=.001)
    before={"shortTrain":summarize(model,head,c,sentinel),"questionDev":summarize(model,head,q,qd,True)}
    (a.out/"before.json").write_text(json.dumps(before),encoding="utf8")
    print("OA_ALIGN_BEFORE "+json.dumps({k:v["groups"] for k,v in before.items()}),flush=True)
    start=time.perf_counter();last=[];seenq=set();seens=set()
    for step in range(STEPS):
        rng=np.random.default_rng(SEED+step);torch.manual_seed(SEED+step);is_q=step>=WARM and step%3==2
        if is_q:
            locs=[qt[lang][int(rng.integers(len(qt[lang])))] for lang in LANGS for _ in range(2)]
            seenq.update(locs);batch,sem=question_batch(q,locs)
        elif step<WARM:
            locs=[pool[int(rng.integers(len(pool)))] for lang in LANGS for j in range(2) for pool in [short[lang][(step*2+j)%len(short[lang])]]]
            seens.update(locs);batch=collate([c.example(x) for x in locs])
        else:batch,locs=c.batch(step);seens.update(locs)
        f,l,lang,y,p,pl=batch
        ph,logits,count,semout=output_hidden(model,batch,head)
        align=frame_loss(ph,count,p,pl,.20 if step<WARM else .55)
        ctc=nn.functional.ctc_loss(ph.log_softmax(-1).transpose(0,1),p,count,pl,blank=0,zero_infinity=False)
        intent=nn.functional.binary_cross_entropy_with_logits(semout,sem) if is_q else nn.functional.cross_entropy(logits,y)
        loss=(2.5 if step<WARM else 1.5)*align+ctc+intent
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite alignment objective")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_([*model.parameters(),*head.parameters()],5.)
        for group in opt.param_groups:group["lr"]=.00012*(1-.4*step/STEPS)
        opt.step();last.append([float(x.detach()) for x in (loss,align,ctc,intent)])
        if step==0 or (step+1)%32==0:
            print("OA_ALIGN_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,axis=0).tolist(),"uniqueShort":len(seens),"uniqueQuestion":len(seenq),"seconds":round(time.perf_counter()-start,2)}),flush=True);last=[]
        if (step+1)%96==0:save(a.out,model,head,opt,c,q,step+1)
    after={"shortTrain":summarize(model,head,c,sentinel),"questionDev":summarize(model,head,q,qd,True)}
    (a.out/"after.json").write_text(json.dumps(after,ensure_ascii=False),encoding="utf8")
    model.eval();head.eval();torch.save(model.state_dict(),a.out/"weights.pt");torch.save(head.state_dict(),a.out/"semantic.pt")
    m={**old,"phase":"weak-monotonic-alignment-v1","steps":1216+STEPS,"additionalSteps":STEPS,"initialWeightsSha256":PRIOR_WEIGHTS,"phraseSha256":q.sha,"frontendSha256":FRONT_SHA,"weightsSha256":digest(a.out/"weights.pt"),"semanticSha256":digest(a.out/"semantic.pt"),"semanticLabels":list(SEM),"semanticParameters":parameters(head),"checkpointSha256":digest(a.out/"checkpoint.pt"),"uniqueShort":len(seens),"uniqueQuestion":len(seenq),"limitations":"Weak monotonic pseudo-alignment, no real timing or release claim. Semantic head proposal diagnostics only. No V9."}
    (a.out/"manifest.json").write_text(json.dumps(m,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_ALIGN_RESULT "+json.dumps({"before":{k:v["groups"] for k,v in before.items()},"after":{k:v["groups"] for k,v in after.items()},"weightsSha256":m["weightsSha256"],"semanticSha256":m["semanticSha256"],"checkpointSha256":m["checkpointSha256"],"uniqueShort":len(seens),"uniqueQuestion":len(seenq)}),flush=True)
if __name__=="__main__":main()
