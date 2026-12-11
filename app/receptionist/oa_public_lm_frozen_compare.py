"""Frozen same-audio comparison of acoustic, n-gram and neural LM decoding.
No held learning, reference-guided decoding, forced lexicon, or action authority.
"""
import argparse,hashlib,json,math,time
from functools import lru_cache
from pathlib import Path
from oa_public_text_mask_data import load,write
from oa_public_language_decoder import Ngram,NeuralLM,sequences,batch_lm,torch,nn,np
from oa_public_joint_model import Joint,Pieces
from oa_human_asr_train import Adapter,load_base,batch,collapse,full_logp
from oa_human_corpus import ALPHABET,LANGS,ids
from oa_sequence import canonical_hash,digest
from oa_phone_metrics import edit_distance

DATA="b08b8808edc9a1d9916e14d5c2756c85b76051f5b907018c06e7cd020a5ab5a7"
JOINT="f7bde5e0db37737cae7d18298387e6136a920f97d6e9fdfa7eebe9b9c239d4de"
JOINT_OPT="0e310e0e9e489f6d5a8e0e11b1f39f18e1087ff9a036fa9f087f062689589363"
VOCAB="9550bb069cf7a657294bdb73aad683d56d47493c8be17e44c41f87202ce5a5d5"
LM={"en":("b9e47cc52a5ee0e18a0573cbad0b29e87803f1ec15ea45491650803a644ff487","e6c3093dd0d899be9a7bc11220f47aae9cd1f2add2b9686d0a1665cb3cbf1b30","37158e649ac39c5e8780c1d7d5fa542e81fe962d1682e8bd1940c699b72121c7"),"es":("3fad115823b3ec26abbb7ea27d4d172b5a02121d704beda5079a3172112b9214","99d11da99134c41cdf69188283899da066552167f10807d389be620e676a903e","bff564c87f9ebfe1f73ace40985eaab7f5670fe2f62c78c5d8c6d3b720cd2eb2")}
BEAM=12
SYMBOLS=8
ALPHA=.25
NEG=-math.inf

def add(a,b):
    if a==NEG:return b
    if b==NEG:return a
    return max(a,b)+math.log1p(math.exp(-abs(a-b)))

def nbest(logp,beam=BEAM,symbols=SYMBOLS,lm=None,alpha=ALPHA):
    z=np.asarray(logp,dtype=np.float64)
    if z.ndim!=2 or not len(z) or not np.isfinite(z).all() or not 1<=beam<=64 or not 1<=symbols<=z.shape[1]-1:raise ValueError("Invalid bounded CTC beam")
    states={():[0.,NEG,0.]}
    @lru_cache(maxsize=50000)
    def language(context,t):return lm.score(context,t) if lm else 0.
    for row in z:
        top=(np.argsort(row[1:])[-symbols:]+1).tolist();r=row.tolist();nxt={}
        for p,(pb,pn,ls) in states.items():
            total=add(pb,pn);same=nxt.setdefault(p,[NEG,NEG,ls])
            same[0]=add(same[0],total+r[0])
            choices=top if not p or p[-1] in top else [*top,p[-1]]
            for c in choices:
                if p and p[-1]==c:
                    same[1]=add(same[1],pn+r[c]);ext=pb+r[c]
                else:ext=total+r[c]
                if ext==NEG:continue
                q=p+(c,);newls=ls+language(p[-2:],c);v=nxt.setdefault(q,[NEG,NEG,newls]);v[1]=add(v[1],ext)
        states=dict(sorted(nxt.items(),key=lambda item:-(add(*item[1][:2])+alpha*item[1][2]))[:beam])
    return [p for p,v in sorted(states.items(),key=lambda item:-(add(*item[1][:2])+alpha*(item[1][2]+(language(item[0][-2:],lm.eos) if lm else 0.))))]

def acoustic_score(logp,candidates):
    lengths=torch.tensor([len(s) for s in candidates],dtype=torch.long)
    flat=torch.tensor([t for s in candidates for t in s],dtype=torch.long)
    n=torch.full((len(candidates),),len(logp),dtype=torch.long)
    expanded=logp[:,None,:].expand(-1,len(candidates),-1).contiguous()
    return -nn.functional.ctc_loss(expanded,flat,n,lengths,blank=0,reduction="none",zero_infinity=False)

def neural_score(model,candidates):
    x,y=batch_lm(candidates,model.size);z=model(x).log_softmax(-1)
    return (z.gather(-1,y[:,:,None]).squeeze(-1)*(y!=0)).sum(1)

def rerank(logp,model,candidates):
    seq=list(dict.fromkeys(tuple(s) for s in candidates))
    with torch.no_grad():scores=acoustic_score(logp,seq)+ALPHA*neural_score(model,seq)
    if not bool(torch.isfinite(scores).all()):raise ValueError("Nonfinite frozen rerank")
    return seq[int(scores.argmax())]

def verify_state(path,weight_hash,cp,cp_hash,model):
    if digest(path)!=weight_hash or digest(cp)!=cp_hash:raise ValueError("Changed learned weight/optimizer lineage")
    state=torch.load(path,map_location="cpu",weights_only=True);saved=torch.load(cp,map_location="cpu",weights_only=True)
    if set(state)!=set(saved["model"]) or any(not torch.equal(v,saved["model"][k]) for k,v in state.items()):raise ValueError("Checkpoint model mismatch")
    model.load_state_dict(state,strict=True);model.eval();model.requires_grad_(False)
    return saved

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","joint","language","data","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1)
    dm=load(a.data)
    if digest(a.data/"manifest.json")!=DATA:raise ValueError("Changed masked validation payload")
    base,bm=load_base(a.prior);jm=json.loads((a.joint/"manifest.json").read_text(encoding="utf8"));lm=json.loads((a.language/"manifest.json").read_text(encoding="utf8"))
    if jm["step"]!=1856 or jm["jointWeightsSha256"]!=JOINT or jm["adapterCheckpointSha256"]!=JOINT_OPT or jm["canExecute"] is not False or lm["canExecute"] is not False or lm["sourceManifestSha256"]!=DATA or digest(a.joint/"subwords.json")!=VOCAB or digest(a.language/"subwords.json")!=VOCAB:raise ValueError("Changed frozen comparison lineage")
    pieces=Pieces(json.loads((a.joint/"subwords.json").read_text(encoding="utf8")));net=Joint(Adapter(len(bm["tokens"])),pieces)
    cp=verify_state(a.joint/"joint-weights.pt",JOINT,a.joint/"adapter-checkpoint.pt",JOINT_OPT,net)
    if cp["step"]!=1856:raise ValueError("Changed exact joint checkpoint step")
    texts=json.loads((a.data/"transcripts.json").read_text(encoding="utf8"));records=json.loads((a.data/"masked-records.json").read_text(encoding="utf8"))
    textmap={(r["lang"],r["id"]):r for r in texts};arrays={}
    with np.load(a.data/"masked-features.npz",allow_pickle=False) as z:
        for r in records:
            if r["record"]["part"]!="validation":continue
            f=z[r["key"]]
            if hashlib.sha256(f.tobytes()).hexdigest()!=r["derivedFeatureSha256"] or not np.isfinite(f).all():raise ValueError("Changed held feature")
            arrays[r["key"]]=f
    a.out.mkdir(parents=True,exist_ok=False);result={};rows=[];start=time.perf_counter()
    for li,l in enumerate(LANGS):
        size=len(pieces.table[l]);neural=NeuralLM(size);w,o,n=LM[l]
        saved=verify_state(a.language/(l+"-weights.pt"),w,a.language/(l+"-checkpoint.pt"),o,neural)
        if saved["lang"]!=l or saved["subwordsSha256"]!=VOCAB or digest(a.language/(l+"-ngram.json"))!=n:raise ValueError("Changed exact language learner")
        ng=Ngram(size,sequences(texts,pieces,"train",l))
        if json.loads(json.dumps(ng.serialized()))!=json.loads((a.language/(l+"-ngram.json")).read_text(encoding="utf8")):raise ValueError("Changed train-only ngram")
        cohort=[r for r in records if r["record"]["lang"]==l and r["record"]["part"]=="validation"]
        g={};elapsed={}
        for r in cohort:
            record=r["record"];tr=textmap[(l,record["id"])]
            if tr["part"]!="validation" or canonical_hash(tr["text"])!=record["textSha256"] or tr["speaker"]!=record["speaker"]:raise ValueError("Changed selected validation transcript")
            f=arrays[r["key"]]
            # No target text or reference length is supplied to acoustic/LM decoding.
            with torch.no_grad():
                frames,lengths,lang=batch([(f,None,[],[],record)])
                x,v,counts,*_=base.encode(frames,lengths,lang);lp=full_logp(base,x)
                ch,ph,sub=net(frames,lengths,lang,x,v,lp);k=int(counts[0])
                char=ch[0,:k];sw=sub[li][0,:k]
            t=time.perf_counter();a0=collapse(char);a1=nbest(char.numpy())[0];c0=collapse(sw);cb=nbest(sw.numpy());cn=nbest(sw.numpy(),lm=ng);cr=rerank(sw,neural,[*cb,*cn])
            hyps={"graphemeGreedy":"".join(ALPHABET[i] for i in a0),"graphemeBeam":"".join(ALPHABET[i] for i in a1),"subwordGreedy":pieces.decode(l,c0),"subwordBeam":pieces.decode(l,cb[0]),"subwordNgram":pieces.decode(l,cn[0]),"subwordNeuralRerank":pieces.decode(l,cr)}
            target=tr["text"];elapsed[record["id"]]=time.perf_counter()-t
            for name,h in hyps.items():
                d=g.setdefault(name,{"rows":0,"chars":0,"charEdits":0,"words":0,"wordEdits":0,"exact":0,"empty":0})
                d["rows"]+=1;d["chars"]+=len(target);d["charEdits"]+=edit_distance(target,h);d["words"]+=len(target.split());d["wordEdits"]+=edit_distance(target.split(),h.split());d["exact"]+=int(h==target);d["empty"]+=int(not h.strip())
            rows.append({"lang":l,"id":record["id"],"reference":target,"hypotheses":hyps})
        if len(cohort)!=dm["counts"][l+":validation"]["maskedRows"]:raise ValueError("Changed validation cohort count")
        for d in g.values():d["CER"]=d["charEdits"]/d["chars"];d["WER"]=d["wordEdits"]/d["words"]
        result[l]={"groups":g,"meanDecoderSecondsPerRow":sum(elapsed.values())/len(elapsed)}
        print("OA_PUBLIC_LM_FROZEN_LANGUAGE "+json.dumps({"lang":l,**result[l]}),flush=True)
    summary={"schema":"oa-public-frozen-lm-compare-v1","publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"testReserved":True,"dataSha256":DATA,"jointWeightsSha256":JOINT,"vocabSha256":VOCAB,"beam":BEAM,"frameSymbols":SYMBOLS,"lmWeight":ALPHA,"languages":result,"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Fixed clean validation subset reused from prior masked experiment; no tuning on held data, no official test, telephone or actual caller acceptance. N-best search pruned; neural reranks subword candidates using exact CTC likelihood. No new model training in this comparison."}
    write(a.out/"comparison.json",{**summary,"rows":rows});write(a.out/"manifest.json",summary);print("OA_PUBLIC_LM_FROZEN_RESULT "+json.dumps(summary),flush=True)
if __name__=="__main__":main()
