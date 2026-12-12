"""Versioned 320-token extension of the retained independent decoder.
Original 128-token model remains unchanged. Only new position rows are learned
from a separately seeded initialization; all inherited tensors/moments survive.
"""
import copy
import torch
from torch import nn
from oa_own_sequence_model import TextDecoder,Recognizer,MAX_DECODE,PAD,BOS,EOS,D
from oa_own_sequence_control import equal
CAPACITY=320
POSITION="decoder.position.weight"
SEED=20262819

class ExtendedDecoder(TextDecoder):
    def __init__(self,size):
        super().__init__(size)
        self.position=nn.Embedding(CAPACITY+1,D)
    def forward(self,prefix,memory,valid):
        if prefix.ndim!=2 or not 1<=prefix.shape[1]<=CAPACITY or bool((prefix[:,0]!=BOS).any()):
            raise ValueError("Invalid extended decoder prefix")
        if prefix.shape[1]<=MAX_DECODE:
            return super().forward(prefix,memory,valid)
        k=prefix.shape[1]
        h=self.token(prefix)+self.position(torch.arange(k,device=prefix.device))[None]*.1
        causal=torch.ones(k,k,dtype=torch.bool,device=h.device).triu(1)
        for layer in self.layers:
            h=layer(h,memory,tgt_mask=causal,tgt_key_padding_mask=prefix.eq(PAD),memory_key_padding_mask=~valid)
        return self.out(self.norm(h))

class ExtendedRecognizer(Recognizer):
    def __init__(self,kind,vocab):
        super().__init__(kind,vocab)
        if kind=="joint":self.decoder=ExtendedDecoder(vocab)

def pack(targets):
    if not targets or any(not y or y[-1]!=EOS or len(y)>CAPACITY for y in targets):
        raise ValueError("Invalid extended target; never truncate")
    k=max(map(len,targets));p=torch.full((len(targets),k),PAD,dtype=torch.long);t=p.clone()
    for i,y in enumerate(targets):
        p[i,:len(y)]=torch.tensor([BOS,*y[:-1]]);t[i,:len(y)]=torch.tensor(y)
    return p,t

@torch.no_grad()
def generate(decoder,memory,valid):
    prefix=torch.full((len(memory),1),BOS,dtype=torch.long,device=memory.device)
    done=torch.zeros(len(memory),dtype=torch.bool,device=memory.device);raw=[[] for _ in range(len(memory))]
    for _ in range(CAPACITY):
        token=decoder(prefix,memory,valid)[:,-1].argmax(-1)
        for i,t in enumerate(token.tolist()):
            if not bool(done[i]):raw[i].append(t)
        done|=token.eq(EOS)
        if bool(done.all()):break
        token=torch.where(done,torch.full_like(token,EOS),token)
        prefix=torch.cat((prefix,token[:,None]),1)
    return raw,done.tolist()

def expand(old,opt,vocab):
    """Return exact prefix-preserving model and migrated AdamW state."""
    if old.kind!="joint" or old.decoder.position.weight.shape!=(MAX_DECODE+1,D):
        raise ValueError("Not original joint parent")
    old_names=[n for n,_ in old.named_parameters()]
    new=ExtendedRecognizer("joint",vocab)
    if old_names!=[n for n,_ in new.named_parameters()]:raise ValueError("Changed parameter identity/order")
    inherited=old.state_dict();expanded=copy.deepcopy(inherited)
    pos=inherited[POSITION]
    rng=torch.Generator(device="cpu").manual_seed(SEED)
    tail=torch.randn((CAPACITY-MAX_DECODE,D),generator=rng,dtype=pos.dtype)
    expanded[POSITION]=torch.cat((pos,tail),0)
    new.load_state_dict(expanded,strict=True)
    saved=copy.deepcopy(opt.state_dict())
    if len(saved["param_groups"])!=1 or len(saved["param_groups"][0]["params"])!=len(old_names):raise ValueError("Unexpected AdamW group layout")
    if [id(p) for p in opt.param_groups[0]["params"]]!=[id(p) for p in old.parameters()]:raise ValueError("Unexpected optimizer parameter order")
    key=saved["param_groups"][0]["params"][old_names.index(POSITION)]
    if key not in saved["state"]:raise ValueError("Missing learned position moments")
    moment=saved["state"][key]
    for name,value in list(moment.items()):
        if torch.is_tensor(value) and value.ndim:
            if value.shape!=pos.shape or name not in ("exp_avg","exp_avg_sq","max_exp_avg_sq"):
                raise ValueError("Unknown positional optimizer state")
            moment[name]=torch.cat((value,torch.zeros_like(tail)),0)
    if not {"step","exp_avg","exp_avg_sq"}<=set(moment):raise ValueError("Incomplete AdamW moments")
    migrated=torch.optim.AdamW(new.parameters());migrated.load_state_dict(saved)
    for name,value in new.state_dict().items():
        if not torch.equal(value[:len(pos)] if name==POSITION else value,inherited[name]):
            raise ValueError("Inherited model tensor changed")
    old_state=opt.state_dict();new_state=migrated.state_dict()
    if not equal(old_state["param_groups"],new_state["param_groups"]) or old_state["state"].keys()!=new_state["state"].keys():raise ValueError("Changed AdamW groups")
    for k,values in old_state["state"].items():
        for name,value in values.items():
            got=new_state["state"][k][name]
            if k==key and torch.is_tensor(value) and value.ndim:
                if not torch.equal(got[:len(pos)],value) or torch.count_nonzero(got[len(pos):]):raise ValueError("Changed inherited/new positional moment")
            elif not equal(got,value):raise ValueError("Changed inherited optimizer value")
    if new.decoder.out.weight is not new.decoder.token.weight:raise ValueError("Lost tied token weight")
    return new,migrated

@torch.no_grad()
def prefix_proof(old,new,vocab):
    old.eval();new.eval()
    rng=torch.Generator().manual_seed(SEED+1)
    x=torch.randn(2,41,80,generator=rng);n=torch.tensor([41,35])
    h,v,lp,k=old.encoder(x,n);h2,v2,lp2,k2=new.encoder(x,n)
    if not all(torch.equal(a,b) for a,b in zip((h,v,lp,k),(h2,v2,lp2,k2))):raise ValueError("Inherited acoustic output changed")
    for size in (1,16,MAX_DECODE):
        p=torch.randint(6,vocab,(2,size),generator=rng);p[:,0]=BOS
        if not torch.equal(old.decoder(p,h,v),new.decoder(p,h,v)):raise ValueError("Original-prefix output changed")
    p=torch.randint(6,vocab,(2,268),generator=rng);p[:,0]=BOS
    result=new.decoder(p,h,v)
    if result.shape!=(2,268,vocab) or not torch.isfinite(result).all():raise ValueError("Long decoder failed")
    return {"prefixLengths":[1,16,MAX_DECODE],"bitwisePrefixParity":True,"longPrefix":268,"inheritedPositions":MAX_DECODE+1,"newPositions":CAPACITY-MAX_DECODE}

def self_test():
    from oa_own_sequence_control import loss_step
    torch.set_num_threads(1);torch.manual_seed(42)
    old=Recognizer("joint",80);opt=torch.optim.AdamW(old.parameters())
    x=torch.randn(2,30,80);n=torch.tensor([30,26]);p,t=pack([[3,6,7,EOS],[5,EOS]])
    loss_step(old,opt,(x,n,[[1,2]],p,t));new,o=expand(old,opt,80)
    print(prefix_proof(old,new,80))
    p,t=pack([[3]+[6]*266+[EOS],[5,EOS]])
    loss_step(new,o,(x,n,[[1,2]],p,t))
    assert o.state[new.decoder.position.weight]["exp_avg"][129:268].abs().sum()>0
    try:pack([[6]*CAPACITY+[EOS]])
    except ValueError:pass
    else:raise AssertionError("Truncated oversize target")
    print("OA_EXTENDED_DECODER_TEST passed",flush=True)

if __name__=="__main__":self_test()
