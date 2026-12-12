"""Learn direct acoustic token evidence, separately from language history.
Training-only CTC alignment; inference still uses the learned natural decoder.
"""
from oa_public_sixth_objective import objective as previous
from oa_public_word_objective import forced_path
from oa_public_expanded_model import torch,nn,batch,full_logp
from oa_human_corpus import LANGS,ALPHABET

def acoustic_evidence(head,m,att,seq,path,table):
    # Mean memory for every aligned occurrence; repeated labels are distinct.
    state=torch.as_tensor(path,device=m.device)
    ix=(state%2)==1
    ids=(state[ix]-1)//2
    pooled=m.new_zeros((len(seq),m.shape[-1])).index_add(0,ids,m[ix])
    count=m.new_zeros(len(seq)).index_add(0,ids,m.new_ones(int(ix.sum())))
    if bool((count==0).any()):raise ValueError("Missing acoustic occurrence")
    pooled=pooled/count[:,None]
    target=torch.tensor(seq,dtype=torch.long,device=m.device)-1
    # Pad, BOS and EOS are outside this direct acoustic classification.
    direct=head.output(pooled)[:,1:head.size]
    attended=head.output(att[:len(seq),:len(m)]@m)[:,1:head.size]
    d=nn.functional.cross_entropy(direct,target,reduction="none")
    a=nn.functional.cross_entropy(attended,target,reduction="none")
    # Stop-gradient acoustic posterior anchors attended evidence, rather than
    # a language-only decoder. No reference-length or stop constraint at inference.
    consistency=nn.functional.kl_div(attended.log_softmax(-1),direct.detach().softmax(-1),reduction="none").sum(-1)
    words=[];part=[]
    for i,t in enumerate(seq):
        term=d[i]+.5*a[i]+.15*consistency[i]
        if table[t]==" ":
            if part:words.append(torch.stack(part).mean());part=[]
            words.append(term)
        else:part.append(term)
    if part:words.append(torch.stack(part).mean())
    if not words:raise ValueError("Missing complete train word")
    return torch.stack(words).mean(),len(seq),len(words)

def objective(base,teacher,anchor,net,pieces,rows,step):
    loss,stats=previous(base,teacher,anchor,net,pieces,rows,step)
    stats.update(acousticEvidenceTokens=0,acousticEvidenceWords=0)
    if step%2:return loss,stats
    selected=[next(r for r in rows if r[4]["lang"]==l) for l in LANGS]
    f,n0,l=batch(selected,step%4==0)
    with torch.no_grad():x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
    ch,ph,sw,m=net(f,n0,l,x,v,lp);terms=[]
    for i,lang in enumerate(LANGS):
        seq=pieces.encode(lang,"".join(ALPHABET[t] for t in selected[i][2]));k=int(n[i]);head=net.sentences[i]
        path=forced_path(sw[i][i,:k],seq)
        (z,att),target=head(m[i:i+1],v[i:i+1],[seq],corrupt=False)
        term,t,w=acoustic_evidence(head,m[i,:k],att[0],seq,path,pieces.table[lang])
        terms.append(term);stats["acousticEvidenceTokens"]+=t;stats["acousticEvidenceWords"]+=w
    return loss+.20*torch.stack(terms).mean(),stats
