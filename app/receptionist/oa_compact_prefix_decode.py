"""Train-only compact character language statistics and frozen CTC decoding.
No new neural parameters, no language oracle, no reference-conditioned search.
The full original acoustic candidate remains unchanged.
"""
import argparse,collections,hashlib,json,math
from pathlib import Path
import numpy as np
import torch
from oa_human_corpus import ALPHABET,canonical_hash,digest,ids
from oa_whisper_pilot_learning import immutable,pad,read
from oa_whisper_frontend_probe import state_hash,write
from oa_sequence_frozen_comparison import receipt,TOKENIZER
from oa_full_human_frozen_eval import load,CTC_PIN,CTC_INDEX,CTC_STATE
from oa_sealed_own_pilot import evaluation_rows,HELD_INDEX
from oa_own_sequence_control import scores
from oa_acoustic_first_model import decode

VOCAB=len(ALPHABET)-1
ALPHA=.25
WIDTH=12
TOP=6
ACOUSTIC_MARGIN=4.0
MAX_TRANSITIONS=24000
MAX_BYTES=2000000
BASELINE="9af0cadfd5aeb57d57215d694f6905e5209677cb13ebe9e5be0f39572f7f1ff6"
NEG=-float("inf")
def key(hist):return ",".join(map(str,hist))
def logadd(a,b):
    if a==NEG:return b
    if b==NEG:return a
    m=max(a,b);return m+math.log1p(math.exp(min(a,b)-m))
def fit_table(rows):
    counts=collections.defaultdict(collections.Counter)
    for y in rows:
        if not y or any(not isinstance(c,int) or not 1<=c<=VOCAB for c in y):raise ValueError("Invalid train target")
        hist=[]
        for c in y:
            for n in range(3):counts[key(hist[-n:] if n else [])][c]+=1
            hist.append(c)
    # Only training counts determine pruning; retain all unigram/bigram values.
    ranked=sorted(((n,k,c) for k,d in counts.items() if "," in k for c,n in d.items() if n>=2),key=lambda x:(-x[0],x[1],x[2]))
    keep={(k,c) for _,k,c in ranked[:MAX_TRANSITIONS]}
    return {k:{str(c):n for c,n in sorted(d.items()) if "," not in k or (k,c) in keep} for k,d in sorted(counts.items()) if "," not in k or any((k,c) in keep for c in d)}
class Language:
    def __init__(self,table):
        self.table={k:{int(c):n for c,n in d.items()} for k,d in table.items()}
        self.totals={k:sum(d.values()) for k,d in self.table.items()}
    def reward(self,p,c):
        h=[key(p[-n:] if n else []) for n in range(min(2,len(p))+1)]
        value=1/VOCAB
        for k in h:
            d=self.table.get(k,{})
            total=self.totals.get(k,0)
            # Witten-Bell-like interpolation: absent histories back off.
            if total:
                backoff=max(1,len(d))
                value=(d.get(c,0)+backoff*value)/(total+backoff)
        return math.log(max(value,1e-12)*VOCAB)

def search(lp,lm=None):
    """CTC prefix sum over blank/nonblank paths with bounded beam pruning."""
    if lp.ndim!=2 or lp.shape[1]!=len(ALPHABET) or not len(lp) or not np.isfinite(lp).all():raise ValueError("Invalid finite CTC log probabilities")
    active={(): (0.,NEG,0.)}
    for row in lp:
        top=np.argsort(-row[1:],kind="stable")[:TOP]+1
        chosen=[int(c) for c in top]
        next={}
        def merge(p,b,n,bonus):
            old=next.get(p)
            if old is None:next[p]=(b,n,bonus)
            else:
                if abs(old[2]-bonus)>1e-7:raise ValueError("Prefix language score changed")
                next[p]=(logadd(old[0],b),logadd(old[1],n),bonus)
        for p,(pb,pn,bonus) in active.items():
            total=logadd(pb,pn);merge(p,total+float(row[0]),NEG,bonus)
            # The previous last symbol remains eligible even when not top-K.
            last=p[-1] if p else -1
            for c in chosen+([last] if last>0 and last not in chosen else []):
                v=float(row[c])
                if c==last:
                    merge(p,NEG,pn+v,bonus);origin=pb
                else:origin=total
                if origin!=NEG:
                    q=p+(c,);inc=0. if lm is None else ALPHA*lm.reward(p,c)
                    merge(q,NEG,origin+v,bonus+inc)
        ranked=sorted(next.items(),key=lambda x:(-(logadd(x[1][0],x[1][1])+x[1][2]),x[0]))[:WIDTH]
        active=dict(ranked)
    p,v=max(active.items(),key=lambda x:logadd(x[1][0],x[1][1])+x[1][2])
    return p,logadd(v[0],v[1])

def exact_score(lp,p):
    # Recompute exact CTC forward score of a selected sequence, independently
    # of beam pruning, before any language-model substitution.
    seq=[0]
    for c in p:seq.extend((c,0))
    arr=np.asarray(seq,dtype=np.int64);s=len(seq);a=np.full(s,NEG)
    a[0]=float(lp[0,0])
    if s>1:a[1]=float(lp[0,arr[1]])
    for row in lp[1:]:
        left=np.r_[NEG,a[:-1]]
        two=np.full(s,NEG)
        if s>2:
            good=(arr[2:]!=0)&(arr[2:]!=arr[:-2])
            two[2:]=np.where(good,a[:-2],NEG)
        a=np.logaddexp(np.logaddexp(a,left),two)+row[arr]
    return float(a[0] if s==1 else np.logaddexp(a[-1],a[-2]))

def string(p):return "".join(ALPHABET[c] for c in p)
def self_test():
    a=np.full((4,len(ALPHABET)),-18.,dtype=np.float64)
    a[0,2]=0.;a[1,2]=0.;a[2,0]=0.;a[3,2]=0.
    p,_=search(a);assert p==(2,2),p
    assert exact_score(a,p)>exact_score(a,(2,))
    assert search(np.zeros((3,len(ALPHABET)))-20+np.eye(1,len(ALPHABET))*20)[0]==()
    t=fit_table([[2,3,2,3],[2,3,2,3],[4,2,3]])
    l=Language(t);assert l.reward((2,),3)>l.reward((2,),4)
    for h in ((),(2,),(2,3)):
        assert abs(sum(math.exp(l.reward(h,c))/VOCAB for c in range(1,VOCAB+1))-1)<1e-8
    print("OA_COMPACT_PREFIX_TEST passed",flush=True)

def fit(a):
    d,tok=receipt(a);_,_,original=immutable(a)
    root=a.candidate
    if digest(root/"index.json")!=CTC_INDEX:raise ValueError("Changed exact train index")
    q=read(root/"index.json")
    if q["tokenizerSha256"]!=TOKENIZER or q["heldAudioDecoded"] is not False or q["canExecute"] is not False or len(q["rows"])!=6152 or len(original)!=6152:raise ValueError("Changed train-only cohort")
    targets=[]
    for row,orig in zip(q["rows"],original):
        if any(row.get(k)!=v for k,v in orig.items()) or row["part"]!="train":raise ValueError("Nontraining original")
        y=row["target"];t=string(y)
        if ids(t)!=y or canonical_hash(t)!=row["textSha256"]:raise ValueError("Changed original transcript")
        targets.append(y)
    table=fit_table(targets)
    a.out.mkdir(parents=True,exist_ok=False)
    write(a.out/"language.json",{"schema":"oa-train-only-character-lm-v1","indexSha256":CTC_INDEX,"tokenizerSha256":TOKENIZER,"rows":len(targets),"characters":sum(map(len,targets)),"transitions":sum(map(len,table.values())),"table":table,"heldTraining":False,"canExecute":False,"parametersAdded":0,"alpha":ALPHA,"beamWidth":WIDTH,"topSymbols":TOP,"acousticMargin":ACOUSTIC_MARGIN,"promotionAllowed":False})
    p=a.out/"language.json"
    if p.stat().st_size>MAX_BYTES:raise ValueError("Compact LM byte budget exceeded")
    write(a.out/"manifest.json",{"languageSha256":digest(p),"bytes":p.stat().st_size,"indexSha256":CTC_INDEX,"trainRows":6152,"heldRows":0,"canExecute":False})
    print("OA_COMPACT_LANGUAGE_TRAIN",read(a.out/"manifest.json"),flush=True)

def load_lm(a):
    p=a.language/"language.json";m=read(a.language/"manifest.json");d=read(p)
    if m!={"languageSha256":digest(p),"bytes":p.stat().st_size,"indexSha256":CTC_INDEX,"trainRows":6152,"heldRows":0,"canExecute":False} or p.stat().st_size>MAX_BYTES or d["schema"]!="oa-train-only-character-lm-v1" or d["indexSha256"]!=CTC_INDEX or d["tokenizerSha256"]!=TOKENIZER or d["rows"]!=6152 or d["heldTraining"] is not False or d["canExecute"] is not False or d["promotionAllowed"] is not False or d["parametersAdded"]!=0 or (d["alpha"],d["beamWidth"],d["topSymbols"],d["acousticMargin"])!=(ALPHA,WIDTH,TOP,ACOUSTIC_MARGIN) or d["transitions"]!=sum(map(len,d["table"].values())):
        raise ValueError("Changed independently trained compact language model")
    return Language(d["table"]),m

@torch.no_grad()
def infer(net,f,lm):
    x,n=pad([f]);_,_,lp,k=net.encoder(x,n);greedy=decode(lp,k)[0]
    z=lp[0,:int(k[0])].cpu().numpy().astype(np.float64)
    p,_=search(z);q,_=search(z,lm)
    b=exact_score(z,p);c=exact_score(z,q)
    if not math.isfinite(b) or not math.isfinite(c):raise ValueError("Nonfinite selected CTC path")
    # Language model has no authority to create text from an empty acoustic result
    # or replace a substantially better acoustic path.
    accepted=bool(p and q and c>=b-ACOUSTIC_MARGIN)
    return {"greedy":greedy,"beam":string(p),"languageRaw":string(q),"guardedLanguage":string(q if accepted else p),"languageAccepted":accepted,"beamAcousticLogP":b,"languageAcousticLogP":c}
def evaluate(a):
    d,tok=receipt(a);a.kind="ctc";a.checkpoint_sha=CTC_PIN;net,m=load(a,tok)
    lm,meta=load_lm(a);groups=evaluation_rows(a);base=a.ctc_evaluation/"evaluation.json"
    if digest(base)!=BASELINE:raise ValueError("Changed prior frozen CTC predictions")
    baseline=read(base)
    if baseline["checkpointSha256"]!=CTC_PIN or baseline["stateSha256"]!=CTC_STATE or baseline["heldIndexSha256"]!=HELD_INDEX or baseline["heldTraining"] is not False:raise ValueError("Changed frozen CTC lineage")
    old={(r["cohort"],r["lang"],r["condition"],r["id"]):r for r in baseline["rows"]}
    rows=[];report={};seen=set()
    keys=("greedy","beam","languageRaw","guardedLanguage")
    for group,b in groups.items():
        part=[]
        for f,t,identity in b:
            k=tuple(identity[n] for n in ("cohort","lang","condition","id"))
            z=infer(net,f,lm);prior=old[k]
            if k in seen or prior["reference"]!=t or any(prior[n]!=identity[n] for n in ("inputPcmSha256","featureSha256")):raise ValueError("Changed exact held presentation")
            # A different numeric runner must not silently change the acoustic control.
            if z["greedy"]!=prior["ctc"]:raise ValueError("Frozen greedy acoustic output differs from retained comparison")
            item={**identity,"reference":t,**z};rows.append(item);part.append(item);seen.add(k)
        report[group]={k:scores([r["reference"] for r in part],[r[k] for r in part]) for k in keys}
        print("OA_COMPACT_PREFIX_GROUP",group,json.dumps(report[group]),flush=True)
    if len(rows)!=690 or seen!=set(old) or state_hash(net)!=CTC_STATE:raise ValueError("Incomplete frozen recognition")
    # Synthetic silence controls, never counted as original-human evaluation.
    from oa_own_sequence_control import silence
    sil=[infer(net,silence(sec),lm) for sec in (1.,2.,4.)]
    a.out.mkdir(parents=True,exist_ok=False)
    write(a.out/"evaluation.json",{"schema":"oa-compact-prefix-frozen-v1","checkpointSha256":CTC_PIN,"stateSha256":CTC_STATE,"languageSha256":meta["languageSha256"],"languageBytes":meta["bytes"],"heldIndexSha256":HELD_INDEX,"groups":report,"rows":rows,"syntheticSilence":sil,"heldTraining":False,"canExecute":False,"promotionAllowed":False,"limitations":"Frozen exposed development cohort, predeclared search configuration, no reference/language oracle or forced EOS. Independent new speakers required."})

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--phase",choices=("test","fit","evaluate"),required=True)
    for k in ("parent","pilot","sources","candidate","archive","baseline","language","ctc_evaluation","out"):p.add_argument("--"+k.replace("_","-"),dest=k,type=Path)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="test":self_test()
    elif a.phase=="fit":
        if a.archive or a.baseline or a.ctc_evaluation or a.language:raise ValueError("No evaluation input during train-only LM fitting")
        fit(a)
    else:evaluate(a)
if __name__=="__main__":main()
