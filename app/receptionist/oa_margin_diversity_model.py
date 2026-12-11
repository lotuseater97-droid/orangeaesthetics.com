"""Own acoustic continuation: label-balanced confidence and bounded
training-only temporal/channel feature augmentation. No decoder or gate change."""
from oa_exact_replay_model import LengthARListener,exact_replay_objective,torch,nn
from oa_segment_model import PAD
from oa_sequence import np,MAX_FRAMES,MIN_SCORE,LABELS,UNKNOWN
import math
ARCH="oa-count-guided-ar-margin-diversity-v4"
def augment(example,rng):
    f,r=example
    n=len(f)
    # Resample the complete sequence, with a monotonic warp. Do not crop,
    # mask whole frames, remove a negation, or substitute another label.
    minimum=2*(len(r["phones"])+sum(a==b for a,b in zip(r["phones"],r["phones"][1:])))
    m=max(minimum,min(MAX_FRAMES,int(round(n*rng.uniform(.88,1.12)))))
    if m>MAX_FRAMES:return f,r
    grid=np.linspace(0,1,m)
    source=np.linspace(0,1,n)
    warp=grid+rng.uniform(-.025,.025)*np.sin(2*np.pi*grid)
    z=np.stack([np.interp(warp,source,f[:,k]) for k in range(f.shape[1])],axis=1)
    # Smooth spectral tilt and ripple approximate feature-domain channel
    # variation; these are not new recorded speakers or real phone codecs.
    band=np.linspace(-1,1,f.shape[1])
    z+=rng.uniform(-.06,.06)*band[None,:]+rng.uniform(-.035,.035)*np.cos(np.pi*band)[None,:]
    z+=rng.normal(0,.012,z.shape)+rng.uniform(-.025,.025)
    return np.clip(z,-1,1).astype(np.float32),r
def margin_objective(model,teacher,batch):
    f,l,lang,y,prev,target,pl=batch
    base,parts=exact_replay_objective(model,teacher,batch)
    logits,intent,*_=model(f,l,lang,prev)
    one=nn.functional.one_hot(y,num_classes=len(LABELS)).bool()
    truth=intent.gather(1,y[:,None]).squeeze(1)
    rivals=intent.masked_fill(one,-1e4)
    # Probability floor in log-odds form, plus separate strongest competitor.
    # Same loss on supported and UNKNOWN classes; no evaluation-based tuning.
    gap=truth-rivals.logsumexp(1)
    margin=nn.functional.softplus(math.log(MIN_SCORE/(1-MIN_SCORE))-gap)
    rival=nn.functional.softplus(1.5-(truth-rivals.amax(1)))
    supported=torch.tensor([LABELS[int(k)][1]!=UNKNOWN for k in y],device=y.device)
    weights=torch.where(supported,1.,1.25)
    im=((margin+.25*rival)*weights).mean()
    # Strengthen weakest ground-truth token including actual EOS, but
    # penalize early EOS through the unchanged recovery objective.
    valid=target!=PAD
    safe=target.masked_fill(~valid,0)
    chosen=logits.gather(2,safe[:,:,None]).squeeze(-1)
    competitors=logits.masked_fill(nn.functional.one_hot(safe,num_classes=logits.shape[-1]).bool(),-1e4).amax(-1)
    token=nn.functional.softplus(1.-(chosen-competitors))*valid
    complete=(token.sum(1)/valid.sum(1)).mean()
    return base+.35*im+.2*complete,(*parts,im,complete)
