"""Train-only paired channel learning, balanced full-symbol loss and stronger learned termination."""
from oa_full_hybrid_model import full_logp,torch,nn,SEM
from oa_segment_model import PAD
from oa_sequence import MAX_PHONE_TOKENS
from oa_ctc_path_objective import viterbi
def objective(model,batch,semantic,flags,step,pairs):
    f,l,lang,y,prev,target,pl=batch
    x,v,n,ic,d,h,seg=model.encode(f,l,lang)
    counts=model.count_logits(h,d,n)
    z,_,att,_=model.guided_logits(x,v,n,counts,h,prev)
    mask=target!=PAD
    ce=nn.functional.cross_entropy(z.transpose(1,2),target,ignore_index=PAD,reduction="none")
    # Weight hard utterances by their own training loss, without using held metrics.
    per=(ce*mask).sum(1)/mask.sum(1)
    hard=.5/len(per)+.5*per.detach().softmax(0)
    ar=(hard*per).sum()+.12*ce.masked_fill(~mask,-1e4).amax(1).mean()
    positive=target==model.eos;negative=mask&~positive
    gap=z[:,:,model.eos]-z[:,:,:model.v].logsumexp(-1)
    eos=.5*(nn.functional.softplus(-gap[positive]).mean()+nn.functional.softplus(gap[negative]).mean())
    rows=[target[i,:k] for i,k in enumerate(pl.tolist())]
    lp=full_logp(model,x)
    ctc=nn.functional.ctc_loss(lp.transpose(0,1),torch.cat(rows),n,pl,blank=0,reduction="mean",zero_infinity=False)
    expectation=(counts.softmax(-1)*torch.arange(1,MAX_PHONE_TOKENS+1,device=x.device)).sum(-1).clamp(min=1.)
    length=nn.functional.cross_entropy(counts,pl-1)+nn.functional.smooth_l1_loss(expectation.log(),pl.float().log())+.5*nn.functional.smooth_l1_loss(d,pl.float().log())
    guided=nn.functional.cross_entropy(ic,y)
    sem=nn.functional.binary_cross_entropy_with_logits(model.semantic_logits(x,v,n)[flags],semantic[flags]) if bool(flags.any()) else ic.sum()*0
    loop=z.sum()*0
    if True:
        with torch.no_grad():
            guess=z[:,:,:model.v].argmax(-1)
            end=(pl+torch.randint(3,12,pl.shape)).clamp(max=MAX_PHONE_TOKENS)
            hist=torch.full((len(f),int(end.max())+1),model.bos,dtype=torch.long)
            for i,k in enumerate(pl.tolist()):
                hist[i,1:k+1]=torch.where(torch.rand(k)<.35,guess[i,:k],target[i,:k])
                extra=int(end[i])-k;span=min(k,4)
                if extra:hist[i,k+1:k+1+extra]=guess[i,k-span:k].repeat((extra+span-1)//span)[:extra]
        zz,_,_,_=model.guided_logits(x,v,n,counts,h,hist)
        gg=zz[:,:,model.eos]-zz[:,:,:model.v].logsumexp(-1)
        pos=torch.arange(hist.shape[1])[None,:]
        stop=(pos>=pl[:,None])&(pos<=end[:,None]);early=pos<pl[:,None]
        loop=.5*(nn.functional.softplus(-gg[stop]).mean()+nn.functional.softplus(gg[early]).mean())
    alignment=z.sum()*0
    if step%8==0:
        terms=[]
        for i,(frames,k) in enumerate(zip(n.tolist(),pl.tolist())):
            path,_=viterbi(lp[i,:frames].detach().cpu().numpy(),rows[i].tolist())
            tm=torch.from_numpy(path[None,:]==(2*torch.arange(k).numpy()[:,None]+1)).to(att.device)
            terms.append(-(att[i,:k,:frames]*tm).sum(-1).clamp(min=1e-7).log().mean())
        alignment=torch.stack(terms).mean()
    pair_loss=channel_consistency(z,target,pairs)
    # Negative semantic examples are not entitled to generate a positive
    # proposal. Preserve the existing separate diagnostic guard/authority.
    neg=flags & (semantic[:,SEM.index("unknown")]>0.5)
    if bool(neg.any()):
        slog=model.semantic_logits(x,v,n)[neg]
        posidx=[i for i,k in enumerate(SEM) if k!="unknown"]
        negmargin=nn.functional.softplus(slog[:,posidx].amax(1)-slog[:,SEM.index("unknown")]+1.5).mean()
    else:negmargin=z.sum()*0
    # Train semantic negatives and competing-intent targets without granting
    # authority to that head. The text controller is separately evaluated.
    logits=model.semantic_logits(x,v,n)[flags]
    truth=semantic[flags]>0.5
    if bool(flags.any()) and bool((truth.any(1)&(~truth).any(1)).all()):
        positive_min=logits.masked_fill(~truth,1e4).amin(1)
        negative_max=logits.masked_fill(truth,-1e4).amax(1)
        sep=nn.functional.softplus(1.5+negative_max-positive_min).mean()
    else:sep=z.sum()*0
    total=ar+1.25*ctc+.8*length+1.0*eos+1.0*loop+.2*alignment+.35*guided+.6*sem+.35*pair_loss+.5*negmargin+.2*sep
    return total,(ar,ctc,length,eos,loop,alignment,guided,sem,pair_loss,negmargin,sep)
def channel_consistency(z,target,pairs):
    terms=[]
    for group in pairs:
        if len(group)!=4 or len(set(group))!=4:raise ValueError("Incomplete native channel group")
        clean=group[0];others=list(group[1:])
        if not all(torch.equal(target[clean],target[i]) for i in others):raise ValueError("Paired targets differ")
        ref=target[clean];p=z[clean].detach().softmax(-1)
        conf,which=p.max(-1)
        ok=(ref!=PAD)&(which==ref)&(conf>=.55)
        # Only correct confident clean tokens supervise noisy variants.
        # All tokens still retain independent supervised CE and CTC.
        if bool(ok.any()):
            q=z[others][:,ok].log_softmax(-1)
            terms.append(nn.functional.kl_div(q,p[ok][None].expand_as(q),reduction="sum")/(len(others)*int(ok.sum())))
    return torch.stack(terms).mean() if terms else z.sum()*0

