"""Own train-only phonetic n-gram model for diagnostic CTC shallow fusion.
No lexicon, candidate phrase lookup, reference length, runtime authority or held
hyperparameter selection. The original CTC score is retained exactly."""
from collections import Counter
from functools import lru_cache
import math,json
from oa_full_hybrid_model import _add,torch,prefix_decode
ORDER=4
ALPHA=.30
WIDTH=8
TOP=8
class PhonePrior:
    def __init__(self, vocab, sequences):
        self.vocab=int(vocab);self.bos=self.vocab
        if self.vocab<3 or not sequences:raise ValueError("Missing phone training corpus")
        self.counts=Counter();self.totals=Counter()
        for ref in sorted(set(tuple(s) for s in sequences)):
            if not ref or any(t<2 or t>=self.vocab for t in ref):raise ValueError("Invalid train phone sequence")
            prefix=(self.bos,)*(ORDER-1)
            for t in ref:
                for k in range(ORDER):
                    h=prefix[-k:] if k else ()
                    self.counts[(h,t)]+=1;self.totals[h]+=1
                prefix=(*prefix,t)
    @lru_cache(maxsize=65536)
    def score(self,history,t):
        if not 2<=t<self.vocab:raise ValueError("Invalid phone")
        p=(self.counts[((),t)]+.5)/(self.totals[()]+.5*(self.vocab-2))
        baseline=p
        for k in range(1,ORDER):
            h=history[-k:]
            c=self.totals[h]
            # Interpolate toward lower-order statistics when sparse.
            p=(self.counts[(h,t)]+8*p)/(c+8)
        # Relative likelihood, not a reward for copying a whole phrase;
        # fixed clipping and alpha avoid an unbounded language contribution.
        return max(-3.,min(3.,math.log(p/baseline)))
    def transition(self,p,t):
        h=((self.bos,)*(ORDER-1)+p)[-(ORDER-1):]
        return self.score(h,t)
    def export(self):
        return {"order":ORDER,"vocab":self.vocab,"counts":[[list(h),t,c] for (h,t),c in sorted(self.counts.items())],"totals":[[list(h),c] for h,c in sorted(self.totals.items())]}
def fused_decode(logp,prior,alpha=ALPHA):
    if logp.ndim!=2 or logp.shape[1]!=prior.vocab or not math.isfinite(alpha) or alpha<0:raise ValueError("Invalid CTC decoder")
    scores,ids=logp.topk(min(TOP,logp.shape[1]),dim=1)
    neg=float("-inf");beam={(): (0.,neg,0.)}
    for ts,vs,b in zip(ids.tolist(),scores.tolist(),logp[:,0].tolist()):
        nxt={}
        def put(p,a=neg,c=neg,lm=0.):
            old=nxt.get(p,(neg,neg,lm))
            nxt[p]=(_add(old[0],a),_add(old[1],c),old[2])
        for p,(pb,pn,lm) in beam.items():
            total=_add(pb,pn);put(p,a=total+b,lm=lm)
            for t,lp in zip(ts,vs):
                if t<2:continue
                newlm=lm+(alpha*prior.transition(p,t) if alpha else 0.)
                if p and t==p[-1]:
                    put(p,c=pn+lp,lm=lm)
                    put(p+(t,),c=pb+lp,lm=newlm)
                else:put(p+(t,),c=total+lp,lm=newlm)
        beam=dict(sorted(nxt.items(),key=lambda kv:_add(*kv[1][:2])+kv[1][2],reverse=True)[:WIDTH])
    return list(max(beam,key=lambda p:_add(*beam[p][:2])+beam[p][2]))
