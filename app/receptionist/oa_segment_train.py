"""Gated compact acoustic learning experiment on immutable existing synthetic data."""
import argparse,json,time
from collections import Counter,defaultdict
from pathlib import Path
from oa_more_train import Combined
from oa_sequence import np,LANGS,LABELS,UNKNOWN,BANDS,MIN_SCORE,MIN_MARGIN,digest,canonical_hash
from oa_phone_metrics import edit_distance
from oa_segment_model import Listener,ARCH,pack,objective,torch,nn
CORPUS_SHA="b71575e72fcd9a8473a01d0a4a28e4431a5fa9cde8c52c08b7253cd133003ac3"
SEED=20261223
SENTINEL_STEPS=480
SCALE_STEPS=1200
BATCH=12
def rowkey(r):return (r["lang"],tuple(r["phones"]))
def identity(r):return {k:r[k] for k in ("lang","voice","label","phrase","condition","phones","frames","nativeSha256","pcmSha256")}
def split(c):
    # Truly disjoint for THIS new random-initialized candidate, not for earlier
    # trained models. Group by exact full phone sequence, across conditions.
    voices={lang:sorted({v for (l,_,_),g in c.groups.items() if l==lang for v in g}) for lang in LANGS}
    held={lang:v[-1] for lang,v in voices.items()}
    groups=defaultdict(list);labels=defaultdict(list)
    for k,(_,rows) in enumerate(c.shards):
        for i,r in enumerate(rows):
            lang=r["lang"];phrase=int(canonical_hash([lang,r["phones"]])[:8],16)%10==0
            part="both" if r["voice"]==held[lang] and phrase else "source" if r["voice"]==held[lang] else "phrase" if phrase else "train"
            groups[(lang,part)].append((k,i))
            if part=="train":labels[(lang,r["label"],r["condition"])].append((k,i))
    if set(groups)!={(l,s) for l in LANGS for s in ("both","source","phrase","train")} or any(not v for v in groups.values()):raise ValueError("Incomplete isolated split")
    return groups,labels,held
def select_sentinel(c,groups):
    result=[]
    for lang in LANGS:
        pool=[x for x in groups[(lang,"train")] if (lambda r:r["condition"]=="clean" and 3<=len(r["phones"])<=20 and r["frames"]<=200)(c.shards[x[0]][1][x[1]])]
        chosen=[];used=set();symbols=set();counts=Counter();voice=Counter()
        for i in range(24):
            eligible=[x for x in pool if rowkey(c.shards[x[0]][1][x[1]]) not in used]
            if not eligible:raise ValueError("Insufficient diverse short examples")
            def score(loc):
                r=c.shards[loc[0]][1][loc[1]]
                return (counts[r["label"]],voice[r["voice"]],-len(set(r["phones"])-symbols),len(r["phones"]),loc)
            loc=min(eligible,key=score);r=c.shards[loc[0]][1][loc[1]]
            chosen.append(loc);used.add(rowkey(r));symbols.update(r["phones"]);counts[r["label"]]+=1;voice[r["voice"]]+=1
        result.extend(chosen)
    return result
def stats(c,locs):
    sums=np.zeros(BANDS,np.float64);ss=sums.copy();n=0
    for loc in locs:
        f,_=c.example(loc);sums+=f.sum(0,dtype=np.float64);ss+=(f.astype(np.float64)**2).sum(0);n+=len(f)
    mean=sums/n;std=np.sqrt(np.maximum(ss/n-mean**2,.0025))
    return mean.astype(np.float32),std.astype(np.float32),n
def measure(model,c,groups):
    model.eval();rows=[]
    with torch.no_grad():
        for group,locs in groups.items():
            for j in range(0,len(locs),BATCH):
                examples=[c.example(x) for x in locs[j:j+BATCH]]
                f,l,lang,y,prev,target,pl=pack(examples,c.tokens)
                seq,logits,done=model.decode(f,l,lang)
                for i,(_,r) in enumerate(examples):
                    hyp=seq[i];ref=r["phones"];ed=edit_distance(ref,hyp)
                    rows.append({"group":group,**identity(r),"hypothesis":hyp,"terminated":done[i],"edits":ed,"exact":bool(done[i] and hyp==ref),"intentCorrect":int(logits[i].argmax())==int(y[i])})
    model.train();out={}
    for r in rows:
        g=out.setdefault(r["group"],{"rows":0,"exact":0,"blank":0,"terminated":0,"edits":0,"symbols":0,"intentCorrect":0})
        g["rows"]+=1;g["exact"]+=r["exact"];g["blank"]+=not r["hypothesis"];g["terminated"]+=r["terminated"];g["edits"]+=r["edits"];g["symbols"]+=len(r["phones"]);g["intentCorrect"]+=r["intentCorrect"]
    for g in out.values():g["phoneSymbolErrorRate"]=g["edits"]/g["symbols"]
    return {"groups":out,"rows":rows}
def gate(metrics):
    return all(g["exact"]/g["rows"]>=.90 and g["phoneSymbolErrorRate"]<=.03 and g["terminated"]==g["rows"] for g in metrics.values())
def save(out,model,opt,c,splitsha,phase,step):
    p=out/(phase+"-checkpoint.pt");tmp=p.with_suffix(".tmp")
    torch.save({"synthetic":True,"architecture":ARCH,"corpusSha256":c.sha,"splitSha256":splitsha,"phase":phase,"step":step,"tokens":c.tokens,"labels":[list(x) for x in LABELS],"model":model.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state()},tmp);tmp.replace(p)
    manifest={"synthetic":True,"architecture":ARCH,"phase":phase,"step":step,"sha256":digest(p),"bytes":p.stat().st_size,"corpusSha256":c.sha,"splitSha256":splitsha}
    (out/(phase+"-checkpoint.json")).write_text(json.dumps(manifest,indent=2),encoding="utf8")
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("base","extension","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=Combined(a.base,a.extension)
    if c.sha!=CORPUS_SHA or c.rows!=8964 or len(c.voices)!=18:raise ValueError("Changed existing synthetic corpus")
    groups,labels,held=split(c);sentinel=select_sentinel(c,groups)
    train=[x for (l,s),v in groups.items() if s=="train" for x in v]
    mean,std,normframes=stats(c,train)
    a.out.mkdir(parents=True,exist_ok=False)
    sentgroups={l:[x for x in sentinel if c.shards[x[0]][1][x[1]]["lang"]==l] for l in LANGS}
    dev={}
    for (lang,part),locs in groups.items():
        if part=="train":continue
        rng=np.random.default_rng(SEED+int(canonical_hash([lang,part])[:7],16))
        # Bounded balanced clean/noisy evaluation chosen before training.
        dev[lang+":"+part]=[]
        for cond in ("clean","phone12db"):
            pool=[x for x in locs if c.shards[x[0]][1][x[1]]["condition"]==cond]
            dev[lang+":"+part].extend(pool[int(i)] for i in rng.choice(len(pool),min(24,len(pool)),replace=False))
    splitplan={"synthetic":True,"corpusSha256":c.sha,"heldSource":held,"counts":{":".join(k):len(v) for k,v in groups.items()},"train":[identity(c.shards[x[0]][1][x[1]]) for x in train],"sentinel":[identity(c.shards[x[0]][1][x[1]]) for x in sentinel],"dev":{k:[identity(c.shards[x[0]][1][x[1]]) for x in v] for k,v in dev.items()}}
    (a.out/"split.json").write_text(json.dumps(splitplan,ensure_ascii=False),encoding="utf8");splitsha=digest(a.out/"split.json")
    model=Listener(c.tokens,mean,std);params=sum(p.numel() for p in model.parameters())
    before=measure(model,c,sentgroups);(a.out/"sentinel-before.json").write_text(json.dumps(before),encoding="utf8")
    print("OA_SEGMENT_START "+json.dumps({"parameters":params,"train":len(train),"heldSource":held,"sentinel":len(sentinel),"sentinelVoices":len({r["voice"] for r in splitplan["sentinel"]}),"normalizationFrames":normframes,"normalizationStdRange":[float(std.min()),float(std.max())],"splitSha256":splitsha,"before":before["groups"]}),flush=True)
    opt=torch.optim.AdamW(model.parameters(),lr=.002,weight_decay=.001)
    start=time.perf_counter();last=[];gate_passed=False;sentstep=0
    for step in range(SENTINEL_STEPS):
        rng=np.random.default_rng(SEED+step)
        locs=[sentinel[int(i)] for i in rng.choice(len(sentinel),BATCH,replace=False)]
        batch=pack([c.example(x) for x in locs],c.tokens)
        loss,parts=objective(model,batch);opt.zero_grad(set_to_none=True);loss.backward()
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite objective")
        if step==0:
            norms={k:float(p.grad.norm()) for k,p in model.named_parameters() if k in ("front.weight","emb.weight","gru.weight_ih_l0","segment.weight","intent.weight","length.weight")}
            if len(norms)!=6 or not all(np.isfinite(v) and v>0 for v in norms.values()):raise ValueError("Missing acoustic/sequence/segment/intent/duration gradient")
            print("OA_SEGMENT_GRADIENT "+json.dumps(norms),flush=True)
        nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True);opt.step()
        last.append([float(x.detach()) for x in (loss,*parts)]);sentstep=step+1
        if sentstep%80==0:
            result=measure(model,c,sentgroups)
            gate_passed=gate(result["groups"])
            print("OA_SEGMENT_SENTINEL "+json.dumps({"step":sentstep,"loss":np.mean(last,0).tolist(),"groups":result["groups"],"gate":gate_passed,"seconds":round(time.perf_counter()-start,2)}),flush=True);last=[]
            save(a.out,model,opt,c,splitsha,"sentinel",sentstep)
            (a.out/"sentinel-after.json").write_text(json.dumps(result,ensure_ascii=False),encoding="utf8")
            if gate_passed:break
    torch.save(model.state_dict(),a.out/"sentinel-weights.pt")
    # The broad phase is not authorized by a loss decrease alone: actual
    # autoregressive exact sequences on the memorization set must pass.
    scale=0;unique=set()
    if gate_passed:
        opt.param_groups[0]["lr"]=.001
        choices={l:sorted({k[1] for k,v in labels.items() if k[0]==l and k[1]!=UNKNOWN}) for l in LANGS}
        last=[]
        for step in range(SCALE_STEPS):
            rng=np.random.default_rng(SEED+10000+step);locs=[]
            for l in LANGS:
                for j in range(BATCH//2):
                    label=UNKNOWN if j==0 or (j==1 and step%3==0) else choices[l][(step*4+j+LANGS.index(l)*3)%len(choices[l])]
                    cond="clean" if rng.random()<(.75 if step<200 else .5) else "phone12db"
                    pool=labels.get((l,label,cond),[])
                    if not pool:pool=labels.get((l,label,"clean"),[]) or groups[(l,"train")]
                    if step<160:
                        short=[x for x in pool if len(c.shards[x[0]][1][x[1]]["phones"])<=30]
                        if short:pool=short
                    locs.append(pool[int(rng.integers(len(pool)))])
            rng.shuffle(locs);unique.update(locs)
            loss,parts=objective(model,pack([c.example(x) for x in locs],c.tokens))
            if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite scale objective")
            opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True)
            opt.param_groups[0]["lr"]=.001*(1-.55*step/SCALE_STEPS);opt.step()
            scale=step+1;last.append([float(x.detach()) for x in (loss,*parts)])
            if scale%100==0:
                print("OA_SEGMENT_SCALE "+json.dumps({"step":scale,"loss":np.mean(last,0).tolist(),"unique":len(unique),"seconds":round(time.perf_counter()-start,2)}),flush=True);last=[]
            if scale%300==0:save(a.out,model,opt,c,splitsha,"scale",scale)
    result=measure(model,c,dev);(a.out/"internal-dev.json").write_text(json.dumps(result,ensure_ascii=False),encoding="utf8")
    torch.save(model.state_dict(),a.out/"weights.pt")
    phase="scale" if scale else "sentinel"
    m={"synthetic":True,"architecture":ARCH,"corpusSha256":c.sha,"splitSha256":splitsha,"tokens":c.tokens,"labels":[list(x) for x in LABELS],"lexicon":c.man["lexicon"],"parameters":params,"sentinelSteps":sentstep,"sentinelPassed":gate_passed,"scaleSteps":scale,"uniqueScaleRows":len(unique),"weightsSha256":digest(a.out/"weights.pt"),"sentinelWeightsSha256":digest(a.out/"sentinel-weights.pt"),"checkpointSha256":digest(a.out/(phase+"-checkpoint.pt")),"scoreFloor":MIN_SCORE,"marginFloor":MIN_MARGIN,"limitations":"New independently initialized diagnostic candidate. Weak segment timing, no external model, no V9, no runtime promotion; full-question training not attempted."}
    (a.out/"manifest.json").write_text(json.dumps(m,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_SEGMENT_RESULT "+json.dumps({"manifest":{k:v for k,v in m.items() if k not in ("lexicon","tokens","labels")},"dev":result["groups"],"elapsedSeconds":round(time.perf_counter()-start,2)}),flush=True)
if __name__=="__main__":main()
