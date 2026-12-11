"""Resume exact replay optimizer with training-only bilingual margins and temporal/channel diversity."""
import argparse,json,time
from pathlib import Path
from oa_more_train import Combined
from oa_sequence import np,LANGS,LABELS,UNKNOWN,MIN_SCORE,MIN_MARGIN,digest
from oa_segment_model import pack
from oa_segment_train import split,select_sentinel,measure,identity,CORPUS_SHA
from oa_short_hard_model import LengthARListener,ARCH,margin_objective,augment,hard_pools,torch,nn
from shutil import copyfile
PRIOR_WEIGHTS="fdd35a70657e41b28983b8a21e4e2d40207f827d7200c8464fdf9fb80a45cfef"
PRIOR_CHECKPOINT="8f0e0627902c566e5fdaa1df187c1284fec37fc6f10019f81dc5e9119a5b5e58"
SPLIT_SHA="7cde7e3cf8f1c9e7429d4ee9d26eb9b6528a4e635d67a9cfd776858c56b89495"
STEPS=800
BATCH=12
SEED=20261242
def write_json(p,obj):
    p.write_text(json.dumps(obj,ensure_ascii=False),encoding="utf8")
def save(out,model,opt,step):
    p=out/"checkpoint.pt";tmp=p.with_suffix(".tmp")
    torch.save({"synthetic":True,"architecture":ARCH,"step":step,"corpusSha256":CORPUS_SHA,"splitSha256":SPLIT_SHA,"initialWeightsSha256":PRIOR_WEIGHTS,"model":model.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state()},tmp);tmp.replace(p)
    write_json(out/"checkpoint.json",{"synthetic":True,"architecture":ARCH,"step":step,"sha256":digest(p),"bytes":p.stat().st_size,"splitSha256":SPLIT_SHA})
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("base","extension","prior","teacher","split","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=Combined(a.base,a.extension);m=json.loads((a.prior/"manifest.json").read_text(encoding="utf8"))
    if c.sha!=CORPUS_SHA or m["weightsSha256"]!=PRIOR_WEIGHTS or m["checkpointSha256"]!=PRIOR_CHECKPOINT or m["splitSha256"]!=SPLIT_SHA or m["sentinelPassed"] is not True or digest(a.prior/"weights.pt")!=PRIOR_WEIGHTS or digest(a.prior/"checkpoint.pt")!=PRIOR_CHECKPOINT or digest(a.split/"split.json")!=SPLIT_SHA or c.tokens!=m["tokens"]:raise ValueError("Changed exact learned-length model lineage")
    groups,labels,held=split(c);plan=json.loads((a.split/"split.json").read_text(encoding="utf8"))
    train=[x for (l,s),v in groups.items() if s=="train" for x in v]
    if plan["train"]!=[identity(c.shards[x[0]][1][x[1]]) for x in train] or plan["heldSource"]!=held:raise ValueError("Changed prior training split")
    locations={(r["lang"],r["voice"],r["phrase"],r["condition"]):(k,i) for k,(_,rows) in enumerate(c.shards) for i,r in enumerate(rows)}
    def loc(r):
        x=locations[(r["lang"],r["voice"],r["phrase"],r["condition"])]
        if identity(c.shards[x[0]][1][x[1]])!=r:raise ValueError("Changed saved dev identity")
        return x
    dev={k:[loc(r) for r in rs] for k,rs in plan["dev"].items()}
    if set(sum(dev.values(),[]))&set(train):raise ValueError("Leaked held-out row")
    sentinel=[loc(r) for r in plan["sentinel"]]
    model=LengthARListener(c.tokens)
    state=torch.load(a.prior/"weights.pt",map_location="cpu",weights_only=True)
    model.load_state_dict(state,strict=True)
    checkpoint=torch.load(a.prior/"checkpoint.pt",map_location="cpu",weights_only=True)
    if checkpoint["step"]!=1200 or checkpoint["splitSha256"]!=SPLIT_SHA or set(checkpoint["model"])!=set(state) or any(not torch.equal(v,checkpoint["model"][k]) for k,v in state.items()):
        raise ValueError("Changed prior optimizer/model lineage")
    tm=json.loads((a.teacher/"manifest.json").read_text(encoding="utf8"))
    teacher_sha=PRIOR_WEIGHTS
    if tm["weightsSha256"]!=teacher_sha or digest(a.teacher/"weights.pt")!=teacher_sha or tm["splitSha256"]!=SPLIT_SHA or tm["tokens"]!=c.tokens:raise ValueError("Changed replay teacher")
    teacher=LengthARListener(c.tokens);teacher.load_state_dict(torch.load(a.teacher/"weights.pt",map_location="cpu",weights_only=True),strict=True);teacher.eval()
    for param in teacher.parameters():param.requires_grad_(False)
    opt=torch.optim.AdamW(model.parameters(),lr=.0003,weight_decay=.001)
    opt.load_state_dict(checkpoint["optimizer"])
    a.out.mkdir(parents=True,exist_ok=False)
    copyfile(a.split/"split.json",a.out/"split.json")
    params=sum(p.numel() for p in model.parameters())
    print("OA_SHORT_HARD_START "+json.dumps({"parameters":params,"newParameters":params-m["parameters"],"trainRows":len(train),"heldRows":sum(map(len,dev.values())),"initialWeightsSha256":PRIOR_WEIGHTS,"splitSha256":SPLIT_SHA}),flush=True)
    hard,mining=hard_pools(teacher,c,labels,SEED)
    write_json(a.out/"training-hard-pools.json",{"groups":mining,"rows":{":".join(k):[identity(c.example(x)[1]) for x in v] for k,v in hard.items()}})
    start=time.perf_counter();last=[];unique=set();augmented=0;hard_count=0;lang_counts={l:0 for l in LANGS}
    choices={l:sorted({k[1] for k,v in labels.items() if k[0]==l and k[1]!=UNKNOWN}) for l in LANGS}
    for step in range(STEPS):
        rng=np.random.default_rng(SEED+step);torch.manual_seed(SEED+step)
        locs=[]
        for l in LANGS:
            for j in range(8 if l=="es" else 4):
                label=UNKNOWN if j==0 or (j==1 and step%4==0) else choices[l][(step*4+j+LANGS.index(l)*3)%len(choices[l])]
                cond="clean" if rng.random()<(.65 if step<150 else .5) else "phone12db"
                pool=labels.get((l,label,cond),[]) or labels.get((l,label,"clean"),[]) or groups[(l,"train")]
                hp=hard.get((l,label,cond),[])
                if hp and rng.random()<(.60 if l=="es" else .25):pool=hp;hard_count+=1
                locs.append(pool[int(rng.integers(len(pool)))]);lang_counts[l]+=1
        rng.shuffle(locs);unique.update(locs)
        examples=[]
        for x in locs:
            ex=c.example(x)
            if rng.random()<.30:ex=augment(ex,rng);augmented+=1
            examples.append(ex)
        loss,parts=margin_objective(model,teacher,pack(examples,c.tokens))
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite slot loss")
        opt.zero_grad(set_to_none=True);loss.backward()
        if step==0:
            norms={k:float(p.grad.norm()) for k,p in model.named_parameters() if k in ("front.weight","count_head.weight","slot_out.weight","slot_query.weight","gru.weight_ih_l0","out.2.weight")}
            if len(norms)!=6 or not all(np.isfinite(x) and x>0 for x in norms.values()):raise ValueError("Missing count, slot, acoustic, AR or EOS gradients")
            print("OA_SHORT_HARD_GRADIENT "+json.dumps(norms),flush=True)
        nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True)
        opt.param_groups[0]["lr"]= .00012*(1-.6*step/STEPS);opt.step()
        last.append([float(x.detach()) for x in (loss,*parts)])
        if (step+1)%200==0:
            print("OA_SHORT_HARD_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist(),"unique":len(unique),"seconds":round(time.perf_counter()-start,2)}),flush=True);last=[]
        if (step+1)%400==0:save(a.out,model,opt,step+1)
    result=measure(model,c,dev);write_json(a.out/"internal-dev.json",result)
    sentinel_result=measure(model,c,{l:[x for x in sentinel if c.shards[x[0]][1][x[1]]["lang"]==l] for l in LANGS});write_json(a.out/"sentinel-replay.json",sentinel_result)
    torch.save(model.state_dict(),a.out/"weights.pt")
    out={**m,"architecture":ARCH,"parameters":params,"initialWeightsSha256":PRIOR_WEIGHTS,"initialCheckpointSha256":PRIOR_CHECKPOINT,"priorScaleSteps":m["scaleSteps"],"teacherWeightsSha256":teacher_sha,"scaleSteps":STEPS,"uniqueScaleRows":len(unique),"augmentedExamples":augmented,"hardReplayPresentations":hard_count,"languagePresentations":lang_counts,"sentinelPassed":all(g["exact"]==g["rows"] and g["terminated"]==g["rows"] for g in sentinel_result["groups"].values()),"weightsSha256":digest(a.out/"weights.pt"),"checkpointSha256":digest(a.out/"checkpoint.pt"),"limitations":"Exact margin/diversity optimizer continuation, training-only hard-example mining, class-balanced Spanish-priority replay and frozen preceding teacher; unchanged decoder and gates."}
    write_json(a.out/"manifest.json",out)
    print("OA_SHORT_HARD_RESULT "+json.dumps({"manifest":{k:v for k,v in out.items() if k not in ("lexicon","tokens","labels")},"dev":result["groups"],"sentinel":sentinel_result["groups"],"elapsedSeconds":round(time.perf_counter()-start,2)}),flush=True)
if __name__=="__main__":main()
