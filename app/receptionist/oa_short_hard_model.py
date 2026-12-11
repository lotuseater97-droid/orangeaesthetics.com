"""Same learned acoustic architecture, focused training-only hard-example replay.
No inference change; the earlier margin checkpoint remains a separate baseline."""
from oa_margin_diversity_model import LengthARListener,margin_objective,augment,torch,nn
from oa_segment_model import pack,PAD
from oa_sequence import np,LANGS,LABELS
ARCH="oa-own-guided-hard-replay-v5"
def hard_pools(model,c,labels,seed):
    """Rank training-only row difficulty before updating the model.
    Balance label/condition groups so common negatives do not dominate.
    Difficulty measures actual teacher-forced phone loss, true class margin
    and predicted sequence length, not held/fixed scores."""
    model.eval();out={};stats={}
    with torch.no_grad():
        for key,pool in sorted(labels.items()):
            rng=np.random.default_rng(seed+sum(ord(z) for z in ":".join(key)))
            locs=[pool[int(i)] for i in rng.choice(len(pool),min(32,len(pool)),replace=False)]
            scored=[]
            for start in range(0,len(locs),8):
                batch=locs[start:start+8]
                f,l,lang,y,prev,target,pl=pack([c.example(x) for x in batch],c.tokens)
                x,v,count,intent,n,h,_=model.encode(f,l,lang)
                counts=model.count_logits(h,n,count)
                logits,_,_,_=model.guided_logits(x,v,count,counts,h,prev)
                m=target!=PAD
                ce=nn.functional.cross_entropy(logits.transpose(1,2),target,ignore_index=PAD,reduction="none")
                phone=(ce*m).sum(1)/m.sum(1)
                truth=intent.gather(1,y[:,None]).squeeze(1)
                rival=intent.masked_fill(nn.functional.one_hot(y,len(LABELS)).bool(),-1e4).amax(1)
                predicted=(counts.softmax(-1)*torch.arange(1,counts.shape[-1]+1)).sum(-1)
                difficulty=phone+.55*nn.functional.softplus(1.5-(truth-rival))+.5*(predicted-pl).abs()/pl
                for loc,score in zip(batch,difficulty.tolist()):scored.append((score,loc))
            scored.sort(reverse=True)
            out[key]=[loc for _,loc in scored[:max(1,len(scored)//2)]]
            stats[":".join(key)]={"ranked":len(scored),"hard":len(out[key]),"meanDifficulty":float(np.mean([v for v,_ in scored]))}
    return out,stats
