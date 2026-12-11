"""Training-only exact-sequence replay from the earlier count-guided AR.
Decode and authorization are unchanged. No fixed or held data in the loss.
Distill only teacher-correct supported phone positions, never teacher EOS.
"""
from oa_eos_recovery_model import LengthARListener,recovery_objective,torch,nn
from oa_segment_model import PAD
from oa_sequence import LABELS,UNKNOWN
ARCH="oa-count-guided-ar-exact-replay-v3"

def exact_replay_objective(model,teacher,batch):
    f,l,lang,y,prev,target,pl=batch
    base,parts=recovery_objective(model,batch)
    logits,intent,*_=model(f,l,lang,prev)
    # Each utterance contributes a length-normalized loss. Emphasize its
    # weakest correct-symbol margins, rather than optimizing easy symbols.
    valid=target!=PAD
    ce=nn.functional.cross_entropy(logits.transpose(1,2),target,ignore_index=PAD,reduction="none")
    row=(ce*valid).sum(1)/valid.sum(1)
    ranked=ce.masked_fill(~valid,-1e4)
    worst=ranked.max(1).values
    exact=(row+.25*worst).mean()
    with torch.no_grad():
        tl,ti,*_=teacher(f,l,lang,prev)
        supported=torch.tensor([LABELS[int(k)][1]!=UNKNOWN for k in y],device=y.device)
        phone=valid&(target!=model.eos)&supported[:,None]
        reliable=phone&(tl.argmax(-1)==target)
        intent_ok=supported&(ti.argmax(-1)==y)
    # No probability mass on EOS, BOS, blank or unseen from the teacher.
    # Ground-truth CE remains active even where teacher predictions disagree.
    if bool(reliable.any()):
        q=(tl[reliable][:,2:model.v]/2).softmax(-1)
        lp=(logits[reliable][:,2:model.v]/2).log_softmax(-1)
        distill=4*nn.functional.kl_div(lp,q,reduction="batchmean")
    else:distill=logits.sum()*0
    if bool(intent_ok.any()):
        ikl=4*nn.functional.kl_div((intent[intent_ok]/2).log_softmax(-1),(ti[intent_ok]/2).softmax(-1),reduction="batchmean")
    else:ikl=intent.sum()*0
    return base+.65*exact+.25*distill+.15*ikl,(*parts,exact,distill,ikl)
