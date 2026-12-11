"""Train-only word-balanced acoustic CTC supervision and true EOS retention.
No inference changes and no validation references.
"""
from oa_public_word_objective import word_grounded,forced_path
from oa_public_second_objective import actual_history
from oa_public_expanded_model import torch,nn,batch,full_logp
from oa_human_corpus import LANGS,ALPHABET

def balanced_word(base,teacher,net,pieces,rows,step):
    loss,stats=word_grounded(base,teacher,net,pieces,rows,step)
    stats.update(balancedWordTargets=0,trueStopTargets=0,trueContinueTargets=0)
    if step%4!=2:return loss,stats
    # Use actual training rows, one per language, and emphasize complete words
    # rather than increasing the space insertion reward.
    chosen=[next(r for r in rows if r[4]["lang"]==l) for l in LANGS]
    f,n0,l=batch(chosen,step%8==2)
    with torch.no_grad():x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
    ch,ph,sw,m=net(f,n0,l,x,v,lp)
    terms=[]
    for i,lang in enumerate(LANGS):
        chars=chosen[i][2];text="".join(ALPHABET[j] for j in chars);seq=pieces.encode(lang,text);k=int(n[i])
        states=forced_path(ch[i,:k],chars);word=[];current=[]
        for j,t in enumerate(chars):
            if ALPHABET[t]==" ":
                if current:word.append(torch.stack(current).mean());current=[]
            else:
                ix=torch.as_tensor((states==2*j+1).nonzero()[0],dtype=torch.long)
                current.append(-ch[i,ix,t].mean())
        if current:word.append(torch.stack(current).mean())
        if not word:raise ValueError("Empty train word alignment")
        head=net.sentences[i]
        (z,_),target=head(m[i:i+1],v[i:i+1],[seq],corrupt=False)
        gap=z[:,:,head.eos]-z[:,:,:head.size].logsumexp(-1)
        stop=target==head.eos;go=(target!=0)&~stop
        boundary=.5*(nn.functional.softplus(-gap[stop]).mean()+nn.functional.softplus(gap[go]).mean())
        roll,r=actual_history(head,m[i:i+1],v[i:i+1],[seq])
        for key,val in r.items():stats[key]+=val
        stats["balancedWordTargets"]+=len(word);stats["trueStopTargets"]+=int(stop.sum());stats["trueContinueTargets"]+=int(go.sum())
        terms.append(.18*torch.stack(word).mean()+(.50 if lang=="es" else .30)*boundary+(.30 if lang=="es" else .15)*roll)
    return loss+torch.stack(terms).mean(),stats
