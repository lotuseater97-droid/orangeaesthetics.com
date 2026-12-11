"""Acoustic grounding and actual autoregressive history correction on TRAIN only."""
from oa_public_expanded_model import objective,torch,nn,batch,full_logp,CAP
from oa_human_corpus import LANGS,ALPHABET
from oa_public_language_decoder import batch_lm
from oa_v7_rollout_objective import advance,oracle

def actual_history(head,m,v,seq):
    with torch.no_grad():
        hidden=head.init_hidden(m,v);key=head.key(m);token=torch.full((len(m),1),head.bos,dtype=torch.long)
        dp=[list(range(len(t)+1)) for t in seq];emitted=[0]*len(seq);active=[True]*len(seq);hist=[];targets=[];stops=0
        for step in range(CAP):
            y,hidden=head.lm.rnn(head.lm.embed(token),hidden);z,_=head.emit(y,m,v,key);pred=z[:,0].argmax(-1)
            hist.append(token[:,0].clone());labels=[]
            for i,p in enumerate(pred.tolist()):
                if not active[i]:labels.append(0);continue
                want=oracle(dp[i],emitted[i],seq[i],head.eos);labels.append(want)
                if want==head.eos:stops+=1
                if p==head.eos:active[i]=False
                else:dp[i]=advance(dp[i],p,seq[i]);emitted[i]+=1
            targets.append(torch.tensor(labels))
            if not any(active):break
            token=torch.where(torch.tensor(active),pred,torch.full_like(pred,head.eos))[:,None]
        inputs=torch.stack(hist,1);target=torch.stack(targets,1)
    y,_=head.lm.rnn(head.lm.embed(inputs),head.init_hidden(m,v));z,_=head.emit(y,m,v,head.key(m))
    ce=nn.functional.cross_entropy(z.transpose(1,2),target,ignore_index=0,reduction="none");valid=target!=0
    gap=z[:,:,head.eos]-z[:,:,:head.size].logsumexp(-1)
    pos=target==head.eos;neg=valid&~pos;zero=z.sum()*0
    boundary=(nn.functional.softplus(-gap[pos]).mean() if bool(pos.any()) else zero)+(nn.functional.softplus(gap[neg]).mean() if bool(neg.any()) else zero)
    return ((ce*valid).sum(1)/valid.sum(1).clamp(min=1)).mean()+.5*boundary,{"actualHistoryTokens":int(valid.sum()),"oracleStops":stops}

def improved(base,teacher,net,pieces,rows,step):
    loss,parts=objective(base,teacher,net,pieces,rows,phone=step%3==0,masked=step%3==1)
    stats={"actualHistoryTokens":0,"oracleStops":0,"groundingPairs":0}
    if step%4!=0:return loss,stats
    chosen=[]
    for l in LANGS:
        p=[r for r in rows if r[4]["lang"]==l]
        if len(p)<2:raise ValueError("Missing bilingual contrast pair")
        chosen.extend(p[:2])
    f,n0,lang=batch(chosen,step%8==0)
    with torch.no_grad():x,v,n,*_=base.encode(f,n0,lang)
    m=net.acoustic_memory(f,n0,x,v);terms=[]
    for i,l in enumerate(LANGS):
        ix=[j for j,r in enumerate(chosen) if r[4]["lang"]==l]
        seq=[pieces.encode(l,"".join(ALPHABET[t] for t in chosen[j][2])) for j in ix]
        head=net.sentences[i];mm=m[ix];vv=v[ix]
        roll,r=actual_history(head,mm,vv,seq)
        for k in r:stats[k]+=r[k]
        (z,_),target=head(mm,vv,seq,corrupt=False)
        # A transcript must score better against its own acoustic memory than
        # another TRAIN utterance of the same language. No held text/decoding.
        (wrong,_),_=head(mm.flip(0),vv.flip(0),seq,corrupt=False)
        mask=target!=0
        def rowce(logits):return nn.functional.cross_entropy(logits.transpose(1,2),target,ignore_index=0,reduction="none").sum(1)/mask.sum(1)
        real=rowce(z);bad=rowce(wrong)
        if seq[0]!=seq[1]:
            contrast=nn.functional.softplus(.35+real-bad).mean();stats["groundingPairs"]+=2
        else:contrast=real.sum()*0
        terms.append(.35*roll+.3*contrast)
    return loss+torch.stack(terms).mean(),stats
