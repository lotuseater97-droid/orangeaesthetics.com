"""Train actual free-running own-decoder histories, no inference changes.
Use a bounded edit-aligned next-token oracle only on labeled TRAIN audio.
"""
from oa_full_hybrid_model import torch,nn,full_logp
from oa_segment_model import PAD
from oa_sequence import MAX_PHONE_TOKENS

def advance(row,token,truth):
    nxt=[row[0]+1]
    for j,t in enumerate(truth,1):nxt.append(min(row[j]+1,nxt[-1]+1,row[j-1]+int(t!=token)))
    return nxt

def oracle(row,emitted,truth,eos):
    # Match the observed model prefix to a reference prefix. Prefer a
    # plausible length on ties, never skip the entire remaining sentence
    # merely because the model produced an erroneous early token.
    j=min(range(len(row)),key=lambda k:(row[k]+.25*abs(k-emitted),abs(k-emitted),k))
    return truth[j] if j<len(truth) else eos

def rollout(model,batch):
    f,l,lang,_,prev,target,pl=batch
    with torch.no_grad():
        x,v,n,_,d,h,_=model.encode(f,l,lang);counts=model.count_logits(h,d,n)
        references=[target[i,:int(k)].tolist() for i,k in enumerate(pl)]
        state=[list(range(len(r)+1)) for r in references];lens=[0]*len(f)
        hist=torch.full((len(f),1),model.bos,dtype=torch.long);hidden=h
        active=[True]*len(f);inputs=[];desired=[];false_stop=late=0
        # Actual predicted history, not a sampled replacement in teacher input.
        for step in range(MAX_PHONE_TOKENS+1):
            z,hidden,_,_=model.guided_logits(x,v,n,counts,hidden,hist,step)
            pred=z[:,0].argmax(-1);inputs.append(hist[:,0].clone())
            labels=[]
            for i,p in enumerate(pred.tolist()):
                if not active[i]:labels.append(PAD);continue
                q=oracle(state[i],lens[i],references[i],model.eos)
                labels.append(q)
                if p==model.eos:
                    false_stop+=int(q!=model.eos);active[i]=False
                elif step==MAX_PHONE_TOKENS:
                    late+=1;active[i]=False
                else:
                    state[i]=advance(state[i],p,references[i]);lens[i]+=1
            desired.append(torch.tensor(labels))
            if not any(active):break
            hist=torch.where(torch.tensor(active),pred,torch.full_like(pred,model.eos))[:,None]
        histories=torch.stack(inputs,1);targets=torch.stack(desired,1)
    z,_,_,_=model.guided_logits(x,v,n,counts,h,histories)
    mask=targets!=PAD;ce=nn.functional.cross_entropy(z.transpose(1,2),targets,ignore_index=PAD,reduction="none")
    seq=(ce*mask).sum(1)/mask.sum(1).clamp(min=1)
    gap=z[:,:,model.eos]-z[:,:,:model.v].logsumexp(-1)
    stop=targets==model.eos;go=mask&~stop
    zero=z.sum()*0
    stoploss=nn.functional.softplus(-gap[stop]).mean() if bool(stop.any()) else zero
    goloss=nn.functional.softplus(gap[go]).mean() if bool(go.any()) else zero
    # Anchor with full true transcript CE and EOS under teacher forcing.
    zt,_,_,_=model.guided_logits(x,v,n,counts,h,prev)
    anchor=nn.functional.cross_entropy(zt.transpose(1,2),target,ignore_index=PAD)
    truegap=zt[:,:,model.eos]-zt[:,:,:model.v].logsumexp(-1)
    true_stop=target==model.eos;true_go=(target!=PAD)&~true_stop
    boundary=.5*(nn.functional.softplus(-truegap[true_stop]).mean()+nn.functional.softplus(truegap[true_go]).mean())
    loss=seq.mean()+.65*(stoploss+goloss)+.8*anchor+.8*boundary
    return loss,{"rolloutTokens":int(mask.sum()),"falseStops":false_stop,"capped":late,"oracleStops":int(stop.sum()),"rolloutCE":float(seq.mean().detach()),"anchorCE":float(anchor.detach())}
