"""Spanish-only spectral refinement; exact English and duration preservation."""
from oa_voice_v8_model import torch,nn
def spanish_spectral_parameter(name):
    return name.startswith(("v5_project.1.","v5_context.1.","v5_mel.1."))

def row_mae(x,y,mask):
    return ((x-y).abs()*mask).sum((1,2))/(mask.sum((1,2)).clamp(min=1)*x.shape[-1])

def objective(pred,lin_pred,mel,lin,mask,old_pred,previous_pred,new):
    # Normalize by utterance rather than favoring long samples.
    base=row_mae(pred,mel,mask)
    linear=row_mae(lin_pred,lin,mask)
    pm=mask[:,1:]&mask[:,:-1]
    diff=row_mae(pred[:,1:]-pred[:,:-1],mel[:,1:]-mel[:,:-1],pm)
    # Give extra emphasis to higher-band temporal transitions, where
    # consonant cues may be lost. This is a spectral proxy, not human
    # intelligibility and not a measured phonetic alignment.
    high=mel.shape[-1]//2
    ph=pred[:,1:,high:]-pred[:,:-1,high:]
    th=mel[:,1:,high:]-mel[:,:-1,high:]
    transition=(1.+3.*th.abs().mean(-1,keepdim=True)).detach()
    onset=((ph-th).abs()*transition*pm).sum((1,2))/((transition*pm).sum((1,2)).clamp(min=1)*ph.shape[-1])
    centered=row_mae(pred-pred.mean(-1,keepdim=True),mel-mel.mean(-1,keepdim=True),mask)
    # On train-only replay, prefer whichever retained teacher has lower
    # native target error for this exact sample. Never select from held metrics.
    with torch.no_grad():
        use_old=row_mae(old_pred,mel,mask)<row_mae(previous_pred,mel,mask)
        teacher=torch.where(use_old[:,None,None],old_pred,previous_pred)
    replay=row_mae(pred,teacher,mask)
    loss=(base+.8*linear+.55*diff+.45*onset+.3*centered).mean()
    if bool((~new).any()):loss=loss+.65*replay[~new].mean()
    return loss
