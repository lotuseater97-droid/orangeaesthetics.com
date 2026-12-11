"""Learn an isolated grapheme and phonetic residual on our exact frozen hierarchical listener.
Actual human ASR optimization, no external pretrained recognizer or action authority.
"""
import argparse, copy, json, math, time
from pathlib import Path
from oa_full_hybrid_model import torch,nn,full_logp,attach_full_ctc
from oa_context_listener_model import ContextListener,ARCH
from oa_segment_model import WIDTH
from oa_sequence import np,digest,canonical_hash,BANDS
from oa_phone_metrics import edit_distance
from oa_human_corpus import ALPHABET,LANGS,prepare,prior_exclusions
from oa_question_expansion_v4 import CHALLENGE_PIN
from oa_question_expansion_v5 import V4_PIN
from oa_v5_corpus_ingest import PIN as V5_PIN

BASE="e855d0f1f90b5459767203cedefaf9f26b2b35c1346cd4afdb5b7bd59687aaee"
CHECK="8056e78bf414c9707569298bc440585cfbe2f22dcf7aab181a6824b3b267b0b3"
SPLIT="4eb4a3f1f1835ce9c64ee91b7935e2d32e6b7334a45c0a18bb59c4e5c46093d8"
GUIDED="7cde7e3cf8f1c9e7429d4ee9d26eb9b6528a4e635d67a9cfd776858c56b89495"
SEED=20261289

class Adapter(nn.Module):
    def __init__(self,vocab):
        super().__init__()
        self.norm=nn.LayerNorm(WIDTH)
        self.context=nn.ModuleList([nn.Conv1d(WIDTH,WIDTH,5,padding=2*d,dilation=d) for d in (1,2,4)])
        self.chars=nn.Linear(WIDTH,len(ALPHABET))
        self.phones=nn.Linear(WIDTH,vocab)
        nn.init.zeros_(self.phones.weight);nn.init.zeros_(self.phones.bias)
    def forward(self,x,valid,base_phone):
        h=self.norm(x)*valid[:,:,None]
        for layer in self.context:
            h=(h+nn.functional.gelu(layer(h.transpose(1,2)).transpose(1,2)))*valid[:,:,None]
        # Zero-init phonetic residual: initial output exactly matches base.
        delta=self.phones(h).masked_fill(torch.arange(base_phone.shape[-1],device=x.device)[None,None,:]==1,0.)
        ph=base_phone+delta
        return self.chars(h).log_softmax(-1),ph.log_softmax(-1)

def load_base(root):
    m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if m.get("architecture")!=ARCH or m.get("diagnosticOnly") is not True or m.get("synthetic") is not True or m.get("weightsSha256")!=BASE or digest(root/"weights.pt")!=BASE or digest(root/"checkpoint.pt")!=CHECK or digest(root/"split.json")!=SPLIT:raise ValueError("Exact retained hierarchy required")
    saved=torch.load(root/"checkpoint.pt",map_location="cpu",weights_only=True)
    weights=torch.load(root/"weights.pt",map_location="cpu",weights_only=True)
    if set(saved["model"])!=set(weights) or any(not torch.equal(v,saved["model"][k]) for k,v in weights.items()):raise ValueError("Checkpoint model mismatch")
    net=ContextListener(m["tokens"]);opt=torch.optim.AdamW(net.parameters());attach_full_ctc(net,opt)
    net.load_state_dict(weights,strict=True);net.eval();net.requires_grad_(False)
    return net,m

def batch(rows,phone=False):
    xs=[r[1] if phone and r[1] is not None else r[0] for r in rows]
    lengths=torch.tensor([len(x) for x in xs],dtype=torch.long)
    f=torch.zeros(len(xs),int(lengths.max()),BANDS)
    for i,x in enumerate(xs):f[i,:len(x)]=torch.from_numpy(x.copy())
    lang=torch.tensor([LANGS.index(r[4]["lang"]) for r in rows])
    return f,lengths,lang

def ctc(logp,seqs,counts):
    lengths=torch.tensor([len(s) for s in seqs],dtype=torch.long)
    target=torch.tensor([t for s in seqs for t in s],dtype=torch.long)
    return nn.functional.ctc_loss(logp.transpose(0,1),target,counts,lengths,blank=0,zero_infinity=False)

def loss_for(base,adapter,rows,phone=False):
    with torch.no_grad():
        x,v,n,*_=base.encode(*batch(rows,phone));lp=full_logp(base,x)
    chars,ph=adapter(x,v,lp)
    a=ctc(chars,[r[2] for r in rows],n)
    ok=[i for i,r in enumerate(rows) if r[3]]
    b=ctc(ph[ok],[rows[i][3] for i in ok],n[ok]) if ok else a*0
    # Distill the unchanged acoustic phone distribution as a bounded replay
    # anchor. Weak transcript-derived IPA is not measured human phonetics.
    k=nn.functional.kl_div(ph,lp.exp(),reduction="none").sum(-1)
    anchor=(k*v).sum()/v.sum().clamp(min=1)
    return a+.35*b+.2*anchor,(a,b,anchor)

def collapse(z):
    out=[];prev=None
    for t in z.argmax(-1).tolist():
        if t and t!=prev:out.append(t)
        prev=t
    return out

def evaluate(base,adapter,groups):
    adapter.eval();report={}
    with torch.no_grad():
        for lang in LANGS:
            pool=sorted(groups[(lang,"validation")],key=lambda r:canonical_hash([r[4]["id"],"fixed-human-dev-v1"]))[:160]
            for channel in ("clean","telephone"):
                rows=[r for r in pool if channel=="clean" or r[1] is not None]
                g={"rows":0,"chars":0,"charEdits":0,"words":0,"wordEdits":0,"exact":0,"weakPhoneSymbols":0,"weakPhoneEdits":0,"baseWeakPhoneEdits":0}
                for start in range(0,len(rows),8):
                    chunk=rows[start:start+8];x,v,n,*_=base.encode(*batch(chunk,channel=="telephone"));lp=full_logp(base,x)
                    ch,ph=adapter(x,v,lp)
                    for i,r in enumerate(chunk):
                        h="".join(ALPHABET[j] for j in collapse(ch[i,:int(n[i])]))
                        t="".join(ALPHABET[j] for j in r[2])
                        g["rows"]+=1;g["chars"]+=len(t);g["charEdits"]+=edit_distance(t,h);g["words"]+=len(t.split());g["wordEdits"]+=edit_distance(t.split(),h.split());g["exact"]+=int(t==h)
                        if r[3]:
                            g["weakPhoneSymbols"]+=len(r[3]);g["weakPhoneEdits"]+=edit_distance(r[3],collapse(ph[i,:int(n[i])]))
                            g["baseWeakPhoneEdits"]+=edit_distance(r[3],collapse(lp[i,:int(n[i])]))
                if not g["rows"]:raise ValueError("Empty comparable validation group")
                g["CER"]=g["charEdits"]/g["chars"];g["WER"]=g["wordEdits"]/g["words"]
                for key in ("weakPhone","baseWeakPhone"):
                    g[key+"PER"]=g[key+"Edits"]/g["weakPhoneSymbols"] if g["weakPhoneSymbols"] else None
                report[lang+":"+channel]=g
    adapter.train()
    return report

def write(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding="utf8")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for name in ("prior","guided","sources","cache","out","en_v4","es_v4","en_v5","es_v5","challenge_en","challenge_es"):p.add_argument("--"+name,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    base,m=load_base(a.prior)
    if digest(a.guided/"split.json")!=GUIDED:raise ValueError("Changed guided split")
    plans=[(getattr(a,l+"_v4"),V4_PIN[l],False) for l in LANGS]+[(getattr(a,l+"_v5"),V5_PIN[l],False) for l in LANGS]+[(getattr(a,"challenge_"+l),CHALLENGE_PIN[l],True) for l in LANGS]
    blocked=prior_exclusions(a.prior,plans,a.guided,Path(__file__).with_name("guided-task-v9-cases.mjs"))
    a.out.mkdir(parents=True,exist_ok=False)
    groups,corpus=prepare(a.sources,a.cache,m["tokens"],blocked)
    write(a.out/"corpus-manifest.json",corpus)
    adapter=Adapter(len(m["tokens"]));opt=torch.optim.AdamW(adapter.parameters(),lr=.00035,weight_decay=.001)
    initial=copy.deepcopy(adapter.state_dict());before=evaluate(base,adapter,groups)
    write(a.out/"before.json",before)
    rng=np.random.default_rng(SEED);decks={l:[] for l in LANGS};seen={l:set() for l in LANGS}
    steps=max(768,math.ceil(max(len(groups[(l,"train")]) for l in LANGS)/4))
    if steps>4096:raise ValueError("Training budget cannot cover chosen corpus")
    start=time.perf_counter();losses=[]
    def save(step):
        path=a.out/"adapter-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"step":step,"model":adapter.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":decks,"seen":{l:sorted(v) for l,v in seen.items()},"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"corpusManifestSha256":digest(a.out/"corpus-manifest.json"),"alphabet":ALPHABET,"tokens":m["tokens"]},tmp);tmp.replace(path)
        write(a.out/"checkpoint.json",{"step":step,"sha256":digest(path)})
    print("OA_HUMAN_ASR_START "+json.dumps({"steps":steps,"selected":corpus["selected"],"parameters":sum(v.numel() for v in adapter.parameters()),"before":before}),flush=True)
    for step in range(steps):
        rows=[]
        for l in LANGS:
            pool=groups[(l,"train")]
            for _ in range(4):
                if not decks[l]:decks[l]=rng.permutation(len(pool)).tolist()
                idx=decks[l].pop();seen[l].add(idx);rows.append(pool[idx])
        loss,parts=loss_for(base,adapter,rows,phone=(step%3==0))
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite public-human ASR objective")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(adapter.parameters(),5.,error_if_nonfinite=True);opt.step()
        losses.append([float(x.detach()) for x in (loss,*parts)])
        if (step+1)%128==0:
            save(step+1)
            print("OA_HUMAN_ASR_STEP "+json.dumps({"step":step+1,"loss":np.mean(losses,0).tolist(),"distinct":{l:len(v) for l,v in seen.items()}}),flush=True);losses=[]
    if any(len(seen[l])!=len(groups[(l,"train")]) for l in LANGS):raise ValueError("Incomplete public human training coverage")
    if all(torch.equal(initial[k],v) for k,v in adapter.state_dict().items()):raise ValueError("No learned parameter change")
    if any(p.grad is not None for p in base.parameters()) or digest(a.prior/"weights.pt")!=BASE or digest(a.prior/"checkpoint.pt")!=CHECK:raise ValueError("Retained base modified")
    save(steps);torch.save(adapter.state_dict(),a.out/"adapter-weights.pt")
    after=evaluate(base,adapter,groups)
    write(a.out/"after.json",after)
    report={"synthetic":False,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"baseWeightsSha256":BASE,"baseCheckpointSha256":CHECK,"adapterWeightsSha256":digest(a.out/"adapter-weights.pt"),"adapterCheckpointSha256":digest(a.out/"adapter-checkpoint.pt"),"corpusManifestSha256":digest(a.out/"corpus-manifest.json"),"steps":steps,"distinctTrainRows":{l:len(v) for l,v in seen.items()},"parameters":sum(v.numel() for v in adapter.parameters()),"before":before,"after":after,"elapsedSeconds":round(time.perf_counter()-start,2),"testReserved":True,"limitations":"New random grapheme head initial scores are not a competitive baseline. Phone labels are weak eSpeak transcript labels, not human phone timestamps. No synthetic controller or independent test acceptance, no runtime integration, no production."}
    write(a.out/"manifest.json",report)
    print("OA_HUMAN_ASR_RESULT "+json.dumps(report),flush=True)

if __name__=="__main__":main()
