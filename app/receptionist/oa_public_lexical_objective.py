"""Train-only complete-word AR likelihood and acoustic retention.
Frozen preferred parent is a train-time reference, never an inference gate."""
from oa_public_next_objective import objective as previous
from oa_public_expanded_model import torch,nn,batch,full_logp
from oa_human_corpus import LANGS,ALPHABET

def word_cost(logits,seq,table,eos):
    # Average token loss inside each word; score EOS separately rather than
    # allowing long words or termination to dominate lexical learning.
    z=logits.log_softmax(-1);out=[];current=[]
    for i,t in enumerate(seq):
        value=-z[i,t]
        if table[t]==" ":
            if current:out.append(torch.stack(current).mean());current=[]
            out.append(.5*value)
        else:current.append(value)
    if current:out.append(torch.stack(current).mean())
    if not out:raise ValueError("Empty word target")
    return torch.stack(out).mean(),-z[len(seq),eos]

def objective(base,teacher,anchor,net,pieces,rows,step):
    loss,stats=previous(base,teacher,net,pieces,rows,step)
    stats.update(lexicalTargets=0,parentRetentionRows=0,lexicalContrastPairs=0)
    if step%2:return loss,stats
    # Two independent train utterances per language, not the fixed dev deck.
    selected=[]
    for lang in LANGS:selected.extend([r for r in rows if r[4]["lang"]==lang][:2])
    f,n0,l=batch(selected,step%4==0)
    with torch.no_grad():
        x,v,n,*_=base.encode(f,n0,l)
        old=anchor.acoustic_memory(f,n0,x,v)
    m=net.acoustic_memory(f,n0,x,v);terms=[]
    for i,lang in enumerate(LANGS):
        ix=[j for j,r in enumerate(selected) if r[4]["lang"]==lang]
        seq=[pieces.encode(lang,"".join(ALPHABET[t] for t in selected[j][2])) for j in ix]
        head=net.sentences[i];mm=m[ix];vv=v[ix]
        (z,_),y=head(mm,vv,seq,corrupt=False)
        with torch.no_grad():(oz,_),oy=anchor.sentences[i](old[ix],vv,seq,corrupt=False)
        (bad,_),_=head(mm.flip(0),vv.flip(0),seq,corrupt=False)
        if not torch.equal(y,oy):raise ValueError("Changed train reference")
        for j,t in enumerate(seq):
            lex,end=word_cost(z[j],t,pieces.table[lang],head.eos)
            wrong,_=word_cost(bad[j],t,pieces.table[lang],head.eos)
            with torch.no_grad():prior,prior_end=word_cost(oz[j],t,pieces.table[lang],head.eos)
            # Penalize degradation on actual training words and boundary,
            # retain the parent only as a baseline; encourage improvement.
            retain=(lex-prior).clamp(min=0)+(end-prior_end).clamp(min=0)
            contrast=nn.functional.softplus(.4+lex-wrong) if seq[0]!=seq[1] else lex*0
            terms.append(.35*lex+.12*end+(.9 if lang=="en" else .55)*retain+.30*contrast)
            stats["lexicalTargets"]+=len("".join(pieces.table[lang][q] for q in t).split())
            stats["parentRetentionRows"]+=1;stats["lexicalContrastPairs"]+=int(seq[0]!=seq[1])
    return loss+torch.stack(terms).mean(),stats
