"""Train-only complete word and token competitor margin on aligned acoustic spans."""
from oa_public_combined_objective import balanced_word
from oa_public_word_objective import forced_path
from oa_public_expanded_model import torch,nn,batch,full_logp
from oa_human_corpus import LANGS,ALPHABET
def word_margin(lp,seq,tokens):
    states=forced_path(lp,seq);words=[];word=[]
    for j,t in enumerate(seq):
        if tokens[t]==" ":
            if word:words.append(torch.stack(word).mean());word=[]
            continue
        ix=torch.as_tensor((states==2*j+1).nonzero()[0],dtype=torch.long)
        z=lp[ix];mask=torch.arange(z.shape[-1],device=z.device)==t
        competitor=z.masked_fill(mask,-1e4).amax(-1)
        word.append(nn.functional.softplus(.6+competitor-z[:,t]).mean())
    if word:words.append(torch.stack(word).mean())
    if not words:raise ValueError("No complete word")
    return torch.stack(words).mean(),len(words)
def objective(base,teacher,net,pieces,rows,step):
    loss,stats=balanced_word(base,teacher,net,pieces,rows,step)
    stats["marginWords"]=0
    if step%4!=3:return loss,stats
    selected=[next(r for r in rows if r[4]["lang"]==l) for l in LANGS]
    f,n0,lang=batch(selected,step%8==3)
    with torch.no_grad():x,v,n,*_=base.encode(f,n0,lang);lp=full_logp(base,x)
    ch,ph,sw,m=net(f,n0,lang,x,v,lp);terms=[]
    for i,l in enumerate(LANGS):
        chars=selected[i][2];text="".join(ALPHABET[j] for j in chars);seq=pieces.encode(l,text);k=int(n[i])
        a,c=word_margin(ch[i,:k],chars,ALPHABET);b,d=word_margin(sw[i][i,:k],seq,pieces.table[l])
        terms.append(.12*a+.18*b);stats["marginWords"]+=c+d
    return loss+torch.stack(terms).mean(),stats
