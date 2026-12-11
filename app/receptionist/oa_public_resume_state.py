"""Exact deterministic draw/optimizer/RNG checkpoint continuation."""
import json
from pathlib import Path
from oa_full_hybrid_model import torch
from oa_sequence import np,digest
from oa_human_corpus import LANGS

def draw(rng,decks,seen,sizes):
    result=[]
    for l in LANGS:
        for _ in range(4):
            if not decks[l]:decks[l]=rng.permutation(sizes[l]).tolist()
            i=decks[l].pop();seen[l].add(i);result.append((l,i))
    return result

def init(seed):
    return np.random.default_rng(seed),{l:[] for l in LANGS},{l:set() for l in LANGS}

def restore(path,model,opt,expected,sizes,seed,limit,store_index=None):
    path=Path(path);meta=json.loads((path.parent/"checkpoint.json").read_text(encoding="utf8"))
    if path.is_symlink() or digest(path)!=meta["sha256"]:raise ValueError("Changed interrupted checkpoint")
    state=torch.load(path,map_location="cpu",weights_only=True)
    for k,v in expected.items():
        if state.get(k)!=v:raise ValueError("Changed checkpoint lineage "+k)
    if state.get("storeIndexSha256") is not None and state["storeIndexSha256"]!=store_index:
        raise ValueError("Changed checkpoint feature store index")
    step=state.get("step")
    if type(step) is not int or step!=meta["step"] or not 0<step<=limit:raise ValueError("Invalid resume step")
    rng,decks,seen=init(seed)
    for _ in range(step):draw(rng,decks,seen,sizes)
    if decks!=state["decks"] or {l:sorted(v) for l,v in seen.items()}!=state["seen"] or rng.bit_generator.state!=state["numpyRng"]:
        raise ValueError("Changed deterministic presentation history")
    model.load_state_dict(state["model"],strict=True)
    if any(not bool(torch.isfinite(v).all()) for v in model.state_dict().values()):raise ValueError("Nonfinite resumed weights")
    opt.load_state_dict(state["optimizer"])
    if any(not bool(torch.isfinite(v).all()) for group in opt.state.values() for v in group.values() if torch.is_tensor(v)):raise ValueError("Nonfinite optimizer")
    torch.set_rng_state(state["rng"])
    return step,rng,decks,seen
