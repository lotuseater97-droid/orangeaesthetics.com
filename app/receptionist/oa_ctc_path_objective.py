"""Training-only CTC Viterbi state alignment. Preserve learned inference and EOS.
The exact reference is used only for training, never to select a diagnostic
hypothesis or authorize a request. Repeated phones need a separate blank."""
from oa_full_hybrid_model import full_logp,torch,nn
from oa_bilingual_continuation_objective import monotonic_objective
import numpy as np
def viterbi(logp,ref):
    t,v=logp.shape
    ref=np.asarray(ref,dtype=np.int64)
    if not len(ref) or np.any(ref<2) or np.any(ref>=v) or t<len(ref)+int(np.sum(ref[1:]==ref[:-1])):
        raise ValueError("Invalid complete alignment geometry")
    states=np.zeros(2*len(ref)+1,dtype=np.int64);states[1::2]=ref
    neg=-np.inf;prev=np.full(len(states),neg);prev[0]=logp[0,0];prev[1]=logp[0,ref[0]]
    back=np.zeros((t,len(states)),np.uint8)
    skip=np.zeros(len(states),bool);skip[3::2]=ref[1:]!=ref[:-1]
    for j in range(1,t):
        a=np.concatenate(([neg],prev[:-1]));b=np.concatenate(([neg,neg],prev[:-2]))
        b=np.where(skip,b,neg)
        choices=np.stack((prev,a,b));k=choices.argmax(0);back[j]=k
        prev=choices[k,np.arange(len(states))]+logp[j,states]
    end=len(states)-1 if prev[-1]>=prev[-2] else len(states)-2
    if not np.isfinite(prev[end]):raise ValueError("No finite complete path")
    path=np.empty(t,np.int64);path[-1]=end
    for j in range(t-1,0,-1):path[j-1]=path[j]-int(back[j,path[j]])
    if any(not np.any(path==2*i+1) for i in range(len(ref))):raise ValueError("Missing reference token in complete path")
    return path,states[path]
def aligned_objective(model,batch,semantic,full_mask,recover,use_alignment):
    base,parts=monotonic_objective(model,batch,semantic,full_mask,recover)
    if not use_alignment:return base,(*parts,base.detach()*0,base.detach()*0)
    f,l,lang,_,prev,target,pl=batch
    x,valid,n,_,d,h,_=model.encode(f,l,lang)
    logp=full_logp(model,x)
    _,_,att,_=model.guided_logits(x,valid,n,model.count_logits(h,d,n),h,prev)
    frame_losses=[];attention_losses=[]
    for i,(frames,tokens) in enumerate(zip(n.tolist(),pl.tolist())):
        with torch.no_grad():
            path,ids=viterbi(logp[i,:frames].detach().cpu().numpy(),target[i,:tokens].cpu().tolist())
            idx=torch.tensor(ids,dtype=torch.long,device=logp.device)
            # Equal phone weight and lower blank weight prevents blank dominance.
            weights=torch.where(idx==0,.35,1.).to(logp.dtype)
            token_mask=torch.tensor(path[None,:]==(2*np.arange(tokens)[:,None]+1),device=logp.device)
        p=logp[i,:frames]
        frame_losses.append((-p.gather(1,idx[:,None]).squeeze(1)*weights).sum()/weights.sum())
        mass=(att[i,:tokens,:frames]*token_mask).sum(-1)
        attention_losses.append(-mass.clamp(min=1e-7).log().mean())
    frame=torch.stack(frame_losses).mean();attention=torch.stack(attention_losses).mean()
    return base+.25*frame+.18*attention,(*parts,frame,attention)
