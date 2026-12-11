"""Separate full-symbol CTC head on our learned acoustic encoder.
Existing AR, core-phone CTC, EOS and safety gates unchanged. Diagnostic only.
No reference length, lexicon, intent or held label is used to decode CTC."""
import copy,math
from oa_full_alignment_model import FullListener,SEM,continued_objective,alignment_measure,torch,nn
from oa_phone_metrics import edit_distance
from oa_segment_model import pack
ARCH="oa-own-full-question-ar-full-ctc-v1"
def attach_full_ctc(model,opt):
    if hasattr(model,"full_ctc"):raise ValueError("CTC head already attached")
    model.full_ctc=copy.deepcopy(model.segment)
    opt.add_param_group({"params":model.full_ctc.parameters(),"lr":.00035})
    return model
def full_logp(model,x):
    # 0 blank; 1 unseen is never a target. Stress and spaces remain full targets.
    z=model.full_ctc(x)
    mask=torch.arange(model.v,device=z.device)==1
    return z.masked_fill(mask[None,None,:],-1e4).log_softmax(-1)
def hybrid_objective(model,batch,semantic,full_mask,recover):
    f,l,lang,_,_,target,pl=batch
    base,parts=continued_objective(model,batch,semantic,full_mask,recover)
    x,v,n,*_=model.encode(f,l,lang)
    rows=[target[i,:k] for i,k in enumerate(pl.tolist())]
    if any(int(len(r))+int((r[1:]==r[:-1]).sum())>int(n[i]) for i,r in enumerate(rows)):
        raise ValueError("Incomplete full-symbol alignment coverage")
    logp=full_logp(model,x)
    loss=nn.functional.ctc_loss(logp.transpose(0,1),torch.cat(rows),n,pl,blank=0,reduction="mean",zero_infinity=False)
    occupied=((1-logp[:,:,0].exp())*v).sum(1)
    floor=(nn.functional.relu(.75*pl.float()-occupied)/pl.float()).mean()
    return base+1.0*loss+.15*floor,(*parts,loss,floor)
def collapse(tokens):
    result=[];last=None
    for t in tokens:
        if t!=0 and t!=last:result.append(t)
        last=t
    return result
def _add(a,b):
    if a==float("-inf"):return b
    if b==float("-inf"):return a
    return max(a,b)+math.log1p(math.exp(-abs(a-b)))
def prefix_decode(logp,width=8,top=8):
    # Bounded prefix beam: distinguish blank and nonblank path mass so true
    # repeated symbols need an intervening blank. No forced EOS or lexicon.
    if logp.ndim!=2 or not 1<=width<=16 or not 2<=top<=16:raise ValueError("Invalid CTC decode")
    scores,ids=logp.topk(min(top,logp.shape[1]),dim=1)
    blank=logp[:,0].tolist();neg=float("-inf")
    beam={(): (0.,neg)}
    for ts,vs,b in zip(ids.tolist(),scores.tolist(),blank):
        nxt={}
        def put(p,a=neg,c=neg):
            old=nxt.get(p,(neg,neg));nxt[p]=(_add(old[0],a),_add(old[1],c))
        for p,(pb,pn) in beam.items():
            total=_add(pb,pn);put(p,a=total+b)
            for t,lp in zip(ts,vs):
                if t<2:continue
                if p and t==p[-1]:
                    put(p,c=pn+lp);put(p+(t,),c=pb+lp)
                else:put(p+(t,),c=total+lp)
        beam=dict(sorted(nxt.items(),key=lambda kv:_add(*kv[1]),reverse=True)[:width])
    return list(max(beam,key=lambda p:_add(*beam[p])))
def full_ctc_measure(model,c,groups):
    model.eval();result={}
    with torch.no_grad():
        for name,locs in groups.items():
            g={"rows":0,"symbols":0,"greedyEdits":0,"beamEdits":0,"greedyExact":0,"beamExact":0,"greedyBlank":0,"beamBlank":0}
            for start in range(0,len(locs),8):
                ex=[c.qexample(x) for x in locs[start:start+8]]
                f,l,lang,*_=pack(ex,c.tokens)
                x,_,n,*_=model.encode(f,l,lang);logp=full_logp(model,x)
                for i,(_,r) in enumerate(ex):
                    p=logp[i,:int(n[i])];ref=r["phones"];greedy=collapse(p.argmax(-1).tolist());beam=prefix_decode(p)
                    g["rows"]+=1;g["symbols"]+=len(ref)
                    for k,h in (("greedy",greedy),("beam",beam)):
                        g[k+"Edits"]+=edit_distance(ref,h);g[k+"Exact"]+=h==ref;g[k+"Blank"]+=not h
            for k in ("greedy","beam"):g[k+"PER"]=g[k+"Edits"]/g["symbols"]
            result[name]=g
    model.train();return result
