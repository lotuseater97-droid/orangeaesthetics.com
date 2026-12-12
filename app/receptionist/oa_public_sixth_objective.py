"""Train-only acoustic boundary and actual decoded-prefix word learning.
Preserve true EOS targets and distinguish blank frames from label frames."""
from oa_public_next_objective import objective as previous
from oa_public_word_objective import forced_path
from oa_public_second_objective import actual_history
from oa_public_expanded_model import torch,nn,batch,full_logp
from oa_human_corpus import LANGS,ALPHABET

def boundary_loss(logp,seq,space):
    path=forced_path(logp,seq)
    blank=torch.as_tensor(path%2==0,device=logp.device)
    zero=logp.sum()*0
    # Equal-weight actual silence/blank and token occurrence; never invent
    # a reference boundary or use a reference at inference time.
    b=-logp[blank,0].mean() if bool(blank.any()) else zero
    terms=[]
    for i,t in enumerate(seq):
        ix=torch.as_tensor(path==2*i+1,device=logp.device)
        terms.append(-logp[ix,t].mean()*(1.25 if t==space else 1.))
    return .5*b+.5*torch.stack(terms).mean(),int(blank.sum())

def word_boundary(z,target,space,eos):
    valid=target!=0;probs=z.softmax(-1)
    spaces=(target==space);nonspace=valid&~spaces&(target!=eos)
    zero=z.sum()*0
    # Direct space vs nonspace supervision, with an utterance-level count
    # on the training transcript only. Penalize extra spaces, not words.
    p=probs[:,:,space].clamp(1e-6,1-1e-6)
    a=-p[spaces].log().mean() if bool(spaces.any()) else zero
    b=-(1-p[nonspace]).log().mean() if bool(nonspace.any()) else zero
    count=nn.functional.smooth_l1_loss((p*valid).sum(1)/valid.sum(1).clamp(min=1),spaces.sum(1)/valid.sum(1).clamp(min=1))
    return .5*(a+b)+count,int(spaces.sum())

def objective(base,teacher,anchor,net,pieces,rows,step):
    loss,stats=previous(base,teacher,net,pieces,rows,step)
    stats.update(blankFrames=0,boundaryTargets=0,extraHistoryTokens=0)
    if step%4!=1:return loss,stats
    selected=[next(r for r in rows if r[4]["lang"]==l) for l in LANGS]
    f,n0,l=batch(selected,step%8==1)
    with torch.no_grad():x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
    ch,ph,sw,m=net(f,n0,l,x,v,lp);terms=[]
    for i,lang in enumerate(LANGS):
        chars=selected[i][2];seq=pieces.encode(lang,"".join(ALPHABET[t] for t in chars));k=int(n[i]);sp=pieces.table[lang].index(" ")
        a,aa=boundary_loss(ch[i,:k],chars,ALPHABET.index(" "));b,bb=boundary_loss(sw[i][i,:k],seq,sp)
        head=net.sentences[i];(z,_),target=head(m[i:i+1],v[i:i+1],[seq],corrupt=False)
        c,ct=word_boundary(z,target,sp,head.eos)
        roll,rs=actual_history(head,m[i:i+1],v[i:i+1],[seq])
        stats["blankFrames"]+=aa+bb;stats["boundaryTargets"]+=ct;stats["extraHistoryTokens"]+=rs["actualHistoryTokens"]
        terms.append(.18*a+.22*b+.12*c+.25*roll)
    return loss+torch.stack(terms).mean(),stats
