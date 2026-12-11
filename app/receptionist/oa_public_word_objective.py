"""Train-only CTC path grounding for spaces, subwords and attention.
No held labels, reference-assisted inference, hard EOS, or runtime changes.
"""
import numpy as np
from oa_public_second_objective import improved
from oa_public_expanded_model import torch,nn,batch,full_logp
from oa_human_corpus import LANGS,ALPHABET

def forced_path(logp,seq):
    # Viterbi CTC on a fixed training transcript, preserving repeated labels.
    a=logp.detach().cpu().numpy()
    if not seq or any(t<=0 or t>=a.shape[1] for t in seq):raise ValueError("Invalid alignment target")
    labels=np.zeros(2*len(seq)+1,dtype=np.int64);labels[1::2]=seq
    T=len(a);S=len(labels)
    if T<len(seq)+sum(x==y for x,y in zip(seq,seq[1:])):raise ValueError("Impossible CTC target")
    prev=np.full(S,-np.inf);prev[0]=0
    trace=np.zeros((T,S),dtype=np.int8)
    skip=np.zeros(S,dtype=bool);skip[2:]=(labels[2:]!=0)&(labels[2:]!=labels[:-2])
    for i in range(T):
        one=np.r_[-np.inf,prev[:-1]]
        two=np.r_[-np.inf,-np.inf,prev[:-2]]
        two[~skip]=-np.inf
        options=np.stack((prev,one,two))
        choice=options.argmax(axis=0);trace[i]=choice
        prev=options[choice,np.arange(S)]+a[i,labels]
    s=S-1 if prev[-1]>=prev[-2] else S-2
    if not np.isfinite(prev[s]):raise ValueError("Unreachable CTC path")
    result=np.empty(T,dtype=np.int64)
    for i in range(T-1,-1,-1):
        result[i]=s;s-=int(trace[i,s])
    if set(result[result%2==1])!=set(range(1,S,2)):raise ValueError("Incomplete CTC alignment")
    return result

def path_loss(logp,seq,states,space):
    # All actual token occurrences, not blank domination or reference length inference.
    indices=np.flatnonzero(states%2==1)
    idx=torch.as_tensor(indices,dtype=torch.long,device=logp.device)
    tokens=torch.tensor([seq[(states[i]-1)//2] for i in indices],device=logp.device)
    # Average each occurrence before weighting spaces, so long vowels do not dominate.
    losses=-logp[idx,tokens]
    state=torch.tensor((states[indices]-1)//2,device=logp.device)
    sums=torch.zeros(len(seq),device=logp.device).scatter_add(0,state,losses)
    counts=torch.zeros_like(sums).scatter_add(0,state,torch.ones_like(losses))
    weights=torch.tensor([2.5 if t==space else 1. for t in seq],device=logp.device)
    return ((sums/counts.clamp(min=1))*weights).sum()/weights.sum()

def attention_loss(att,seq,states):
    # Token occurrence positions from train-only acoustic CTC alignment;
    # soft local targets permit imperfect timing; never supervise EOS here.
    centres=torch.tensor([np.flatnonzero(states==2*i+1).mean() for i in range(len(seq))],dtype=att.dtype,device=att.device)
    frames=torch.arange(len(states),device=att.device,dtype=att.dtype)
    q=(-(frames[None,:]-centres[:,None]).square()/18.).softmax(-1)
    return -(q*att[:len(seq),:len(states)].clamp(min=1e-8).log()).sum(-1).mean()

def word_grounded(base,teacher,net,pieces,rows,step):
    loss,stats=improved(base,teacher,net,pieces,rows,step)
    stats.update(alignedWords=0,alignedSubwords=0,alignedSpaces=0)
    if step%2:return loss,stats
    chosen=[next(r for r in rows if r[4]["lang"]==l) for l in LANGS]
    f,n0,l=batch(chosen,step%4==0)
    with torch.no_grad():x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
    ch,ph,sw,m=net(f,n0,l,x,v,lp)
    terms=[]
    for i,lang in enumerate(LANGS):
        target=chosen[i][2];text="".join(ALPHABET[t] for t in target)
        seq=pieces.encode(lang,text);k=int(n[i]);space=ALPHABET.index(" ")
        cp=forced_path(ch[i,:k],target);sp=forced_path(sw[i][i,:k],seq)
        (z,att),_=net.sentences[i](m[i:i+1],v[i:i+1],[seq],corrupt=False)
        a=path_loss(ch[i,:k],target,cp,space)
        b=path_loss(sw[i][i,:k],seq,sp,space)
        d=attention_loss(att[0],seq,sp)
        terms.append(.22*a+.25*b+.10*d)
        stats["alignedWords"]+=len(text.split());stats["alignedSubwords"]+=len(seq);stats["alignedSpaces"]+=target.count(space)
    return loss+torch.stack(terms).mean(),stats
