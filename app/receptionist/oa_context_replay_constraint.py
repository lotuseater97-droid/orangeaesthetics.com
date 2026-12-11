"""Training-only gradient constraint for old English/Spanish replay.
No held examples or inference threshold changes."""
import torch
def dot(a,b):return sum((x*y).sum() for x,y in zip(a,b))
def protect(new,anchors):
    result=[g.detach().clone() for g in new]
    # Sequential projection onto the two training replay half-spaces.
    # If convergence is poor, skip the conflicting novel contribution.
    changed=False
    for _ in range(8):
        for anchor in anchors:
            d=dot(result,anchor);norm=dot(anchor,anchor)
            if float(d)<0 and float(norm)>1e-12:
                result=[x-d/norm*y for x,y in zip(result,anchor)];changed=True
        if all(float(dot(result,a))>=-1e-8 for a in anchors):return result,changed,False
    return [torch.zeros_like(x) for x in new],True,True
