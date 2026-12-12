"""Training-only native acoustic occurrence representation matching.
The frozen own listener provides a shared representation of a native-rate
synthetic training target and the actual differentiably synthesized waveform.
No held references, new teacher, or operational use.
"""
from oa_voice_v21_objective import phone_feedback
from oa_voice_v13_objective import waveform_features
from oa_voice_v12_phase_train import iterative
from oa_full_hybrid_model import torch,nn,full_logp
from oa_public_word_objective import forced_path

def occurrence_vectors(memory,states,phones):
    state=torch.as_tensor(states,device=memory.device)
    keep=(state%2)==1
    idx=(state[keep]-1)//2
    count=memory.new_zeros(len(phones)).index_add(0,idx,memory.new_ones(int(keep.sum())))
    if bool((count==0).any()):raise ValueError("Missing training phone occurrence")
    pooled=memory.new_zeros((len(phones),memory.shape[-1])).index_add(0,idx,memory[keep])/count[:,None]
    return nn.functional.normalize(pooled,dim=-1,eps=1e-6)

def matched_loss(current,native,phones):
    # Match corresponding occurrences, not globally averaged speech embeddings.
    # Repeated phone labels are never false contrastive negatives.
    t=torch.tensor(phones,device=current.device)
    native=native.detach()
    scores=current@native.T/.15
    positives=t[:,None]==t[None,:]
    retrieval=(scores.logsumexp(-1)-scores.masked_fill(~positives,-1e4).logsumexp(-1)).mean()
    pair=(1-(current*native).sum(-1)).mean()
    return pair+.30*retrieval

def representations(wave,listener,phones):
    f=waveform_features(wave)
    if f is None:return None
    required=len(phones)+sum(a==b for a,b in zip(phones,phones[1:]))
    if required>(f.shape[1]+1)//2:return None
    x,v,n,*_=listener.encode(f,torch.tensor([f.shape[1]]),torch.tensor([1]))
    lp=full_logp(listener,x)[0,:int(n[0])]
    states=forced_path(lp,phones)
    return occurrence_vectors(x[0,:int(n[0])],states,phones)

def native_phone_feedback(mel,linear,phase,listener,phones,old_mel,old_linear,target):
    feedback=phone_feedback(mel,linear,phase,listener,phones,old_mel,old_linear)
    if feedback is None:return None
    wave,_=iterative(mel,linear,phase,iterations=2)
    current=representations(wave,listener,phones)
    with torch.no_grad():
        native=representations(target,listener,phones)
        oldwave,_=iterative(old_mel,old_linear,phase,iterations=2)
        previous=representations(oldwave,listener,phones)
    if current is None or native is None or previous is None:return None
    aligned=matched_loss(current,native,phones)
    old=matched_loss(previous,native,phones)
    if not bool(torch.isfinite(aligned)) or not bool(torch.isfinite(old)):raise ValueError("Nonfinite native occurrence feedback")
    # Native waveform anchor complements the frozen listener's transcript loss.
    term,*stats=feedback
    return term+.85*aligned+.50*(aligned-old).clamp(min=0),*stats,float(aligned.detach()),float(old)
