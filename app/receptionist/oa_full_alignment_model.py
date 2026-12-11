"""Continue the exact expanded full listener with core-phone CTC auxiliary
alignment, exposure-error replay, and stronger rejection-label learning.
No pretrained weights, no new architecture or inference authority.
The existing free-running AR decoder and actual EOS remain unchanged."""
from oa_expanded_learning_model import FullListener,SEM,ARCH,expanded_objective,torch,nn
from oa_segment_model import PAD
from oa_phone_metrics import edit_distance
def core_batch(model,seg,n,target,pl):
    core=set(model.core);rows=[[int(t) for t in target[i,:k].tolist() if int(t) in core] for i,k in enumerate(pl.tolist())]
    if any(not r or len(r)+sum(a==b for a,b in zip(r,r[1:]))>int(n[i]) for i,r in enumerate(rows)):raise ValueError("Inadequate complete core sequence for CTC")
    # The AR path still learns every original IPA symbol and actual EOS.
    # Only the CTC alignment auxiliary omits stress/spacing marks.
    allowed=torch.tensor([i==0 or i in core for i in range(model.v)],device=seg.device)
    logp=seg.masked_fill(~allowed[None,None,:],-1e4).log_softmax(-1)
    lengths=torch.tensor([len(r) for r in rows],dtype=torch.long)
    flat=torch.tensor([t for r in rows for t in r],dtype=torch.long)
    return logp,flat,lengths,rows
def continued_objective(model,batch,semantic,full_mask,recover):
    f,l,lang,y,prev,target,pl=batch
    base,parts=expanded_objective(model,batch,semantic,full_mask,recover)
    x,v,n,ic,d,h,seg=model.encode(f,l,lang)
    counts=model.count_logits(h,d,n)
    logp,flat,lengths,_=core_batch(model,seg,n,target,pl)
    ctc=nn.functional.ctc_loss(logp.transpose(0,1),flat,n,lengths,blank=0,reduction="mean",zero_infinity=False)
    # A weak occupancy floor prevents the earlier all-blank collapse. It is
    # not a timestamp, and does not constrain the inference token sequence.
    occupied=((1-logp[:,:,0].exp())*v).sum(1)
    floor=nn.functional.relu(.75*lengths.float()-occupied)/lengths.float()
    occupancy=floor.mean()
    logits,_,_,_=model.guided_logits(x,v,n,counts,h,prev)
    with torch.no_grad():
        pred=logits[:,:-1,:model.v].argmax(-1)
        eligible=(target[:,1:]!=PAD)&(pred>=2)
        use=eligible&(torch.rand(pred.shape)<.22)
        noisy=prev.clone();noisy[:,1:]=torch.where(use,pred,noisy[:,1:])
    z,_,_,_=model.guided_logits(x,v,n,counts,h,noisy)
    ce=nn.functional.cross_entropy(z.transpose(1,2),target,ignore_index=PAD,reduction="none")
    valid=target!=PAD
    exposure=((ce*valid).sum(1)/valid.sum(1)).mean()
    # Penalize wrong positive labels jointly, with special emphasis on
    # whole negative utterances. Still diagnostic and not authorization.
    semantic_loss=ic.sum()*0
    if bool(full_mask.any()):
        s=model.semantic_logits(x,v,n)[full_mask];truth=semantic[full_mask].bool()
        false=s.masked_fill(truth,-1e4).amax(1)
        negative=truth[:,SEM.index("unknown")]
        weights=torch.where(negative,2.,1.)
        semantic_loss=(nn.functional.softplus(false+1.7346)*weights).mean()
    return base+.65*ctc+.25*occupancy+.45*exposure+.3*semantic_loss,(*parts,ctc,occupancy,exposure,semantic_loss)
def alignment_measure(model,c,groups,pack):
    model.eval();result={}
    with torch.no_grad():
        for name,locs in groups.items():
            g={"rows":0,"symbols":0,"ctcEdits":0,"arCoreEdits":0,"ctcExact":0,"ctcBlank":0,"ctcEmitted":0}
            for start in range(0,len(locs),8):
                ex=[c.qexample(x) for x in locs[start:start+8]]
                f,l,lang,_,_,target,pl=pack(ex,c.tokens)
                x,v,n,_,_,_,seg=model.encode(f,l,lang)
                logp,_,_,refs=core_batch(model,seg,n,target,pl)
                ar,_,done=model.decode(f,l,lang)
                for i,ref in enumerate(refs):
                    last=None;hyp=[]
                    for t in logp[i,:int(n[i])].argmax(-1).tolist():
                        if t!=last and t!=0:hyp.append(t)
                        last=t
                    a=[t for t in ar[i] if t in model.core]
                    g["rows"]+=1;g["symbols"]+=len(ref);g["ctcEdits"]+=edit_distance(ref,hyp);g["arCoreEdits"]+=edit_distance(ref,a)
                    g["ctcExact"]+=hyp==ref;g["ctcBlank"]+=not hyp;g["ctcEmitted"]+=len(hyp)
            g["ctcCorePER"]=g["ctcEdits"]/g["symbols"];g["arCorePER"]=g["arCoreEdits"]/g["symbols"]
            result[name]=g
    model.train()
    return result
