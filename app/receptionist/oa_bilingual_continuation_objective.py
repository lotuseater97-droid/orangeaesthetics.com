"""Training-only order and true EOS boundary regularization. No forced stop."""
from oa_full_hybrid_model import hybrid_objective,torch,nn
from oa_segment_model import PAD
def monotonic_objective(model,batch,semantic,full_mask,recover):
    base,parts=hybrid_objective(model,batch,semantic,full_mask,recover)
    f,l,lang,_,prev,target,pl=batch
    x,v,n,_,d,h,_=model.encode(f,l,lang)
    z,_,att,timeline=model.guided_logits(x,v,n,model.count_logits(h,d,n),h,prev)
    center=(att*timeline[:,None,:]).sum(-1)
    valid=(target[:,1:]!=PAD)&(target[:,:-1]!=PAD)
    backwards=(nn.functional.relu(center[:,:-1]-center[:,1:])*valid).sum()/valid.sum().clamp(min=1)
    gap=z[:,:,model.eos]-z[:,:,:model.v].logsumexp(-1)
    rows=torch.arange(len(pl),device=pl.device)
    stop=gap[rows,pl]
    before=gap[rows,(pl-1).clamp(min=0)]
    edge=(nn.functional.softplus(1.0-stop)+nn.functional.softplus(1.0+before)).mean()*.5
    return base+.35*backwards+.25*edge,(*parts,backwards,edge)
