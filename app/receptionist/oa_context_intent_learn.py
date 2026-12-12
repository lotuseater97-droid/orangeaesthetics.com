"""Independent compact word-sequence intent classifier (research only).
Retained immutable training rows and contrast pairs, no pretrained model.
Training never opens any evaluation files. Evaluation exports probabilities
for a separate unchanged-safeguard synthetic diagnostic; never executes.
"""
import argparse,hashlib,json,re,time,unicodedata
from pathlib import Path
import numpy as np
import torch
from torch import nn
TRAIN="b00631578660cc212f8f707b141b21cbefb2ebfdcf49e1589446f96ef8777d4c"
PAIRS="aee3e343baa66f14d3492783d65043372e06ef034426d4256f63bc34250235d0"
LABELS=("unknown","price","service_request")
SEED=20262105
MAX=40
BUCKETS=4096
SUB=1024
NGRAMS=18
def sha(b):return hashlib.sha256(b).hexdigest()
def write(p,x):p.write_text(json.dumps(x,ensure_ascii=False,separators=(",",":")),encoding="utf8")
def key(s,n):return int.from_bytes(hashlib.sha256(s.encode()).digest()[:4],"little")%(n-1)+1
def features(lang,text):
    if lang not in ("en","es") or not isinstance(text,str) or len(text)>160:raise ValueError("Invalid bounded prior")
    words=re.findall(r"[^\W_]+",unicodedata.normalize("NFC",text).casefold(),re.UNICODE)
    if not words:words=["?"]
    if len(words)>MAX:raise ValueError("Overlong prior word sequence")
    w=np.zeros(MAX,dtype=np.int64);g=np.zeros((MAX,NGRAMS),dtype=np.int64)
    for i,x in enumerate(words):
        w[i]=key(lang+":"+x,BUCKETS);z="^"+x+"$"
        a=sorted({key(z[j:j+k],SUB) for k in (2,3,4) for j in range(max(0,len(z)-k+1))})[:NGRAMS]
        g[i,:len(a)]=a
    return w,g,len(words),("en","es").index(lang)
def batch(rows):
    a=[features(x["lang"],x["text"] if "text" in x else x["prior"]) for x in rows]
    return tuple(torch.from_numpy(np.stack(x)) for x in zip(*a))
class Intent(nn.Module):
    def __init__(self):
        super().__init__()
        self.word=nn.Embedding(BUCKETS,24,padding_idx=0)
        self.sub=nn.Embedding(SUB,16,padding_idx=0)
        self.pos=nn.Embedding(MAX,8)
        self.lang=nn.Embedding(2,4)
        self.conv=nn.ModuleList([nn.Conv1d(52,32,k,padding=k//2) for k in (3,5)])
        self.rnn=nn.GRU(64,32,batch_first=True,bidirectional=True)
        self.out=nn.Sequential(nn.Linear(128,48),nn.GELU(),nn.Linear(48,3))
    def forward(self,w,g,n,l):
        mask=torch.arange(w.shape[1],device=w.device)[None,:]<n[:,None]
        ge=self.sub(g).sum(2)/(g.ne(0).sum(2).clamp(min=1)[:,:,None])
        h=torch.cat((self.word(w),ge,self.pos(torch.arange(w.shape[1],device=w.device))[None].expand(len(w),-1,-1),self.lang(l)[:,None].expand(-1,w.shape[1],-1)),2)*mask[:,:,None]
        h=torch.cat([nn.functional.gelu(c(h.transpose(1,2)).transpose(1,2)) for c in self.conv],2)*mask[:,:,None]
        packed=nn.utils.rnn.pack_padded_sequence(h,n.cpu(),batch_first=True,enforce_sorted=False)
        h,_=self.rnn(packed);h,_=nn.utils.rnn.pad_packed_sequence(h,batch_first=True,total_length=w.shape[1])
        return self.out(torch.cat((h.masked_fill(~mask[:,:,None],-1e4).amax(1),(h*mask[:,:,None]).sum(1)/n[:,None]),1))
def state_hash(net):
    return sha(np.concatenate([v.detach().cpu().numpy().astype("<f4").ravel() for v in net.state_dict().values()]).tobytes())
def train(a):
    raw=(a.data/"train.json").read_bytes();pr=(a.data/"pairs.json").read_bytes()
    if sha(raw)!=TRAIN or sha(pr)!=PAIRS:raise ValueError("Changed exact training input")
    rows=json.loads(raw);pairs=json.loads(pr)
    if len(rows)!=24078 or len(pairs)!=1083 or any(len(x["labels"])!=1 or x["labels"][0] not in LABELS for x in rows):raise ValueError("Changed training rows")
    xs=batch(rows);y=torch.tensor([LABELS.index(x["labels"][0]) for x in rows]);pos=[];neg=[];intent=[]
    for p in pairs:
        i,j=p["positive"],p["negative"];k=LABELS.index(p["intent"])
        if int(y[i])!=k or int(y[j])!=0:raise ValueError("Changed contrast label")
        pos.append(i);neg.append(j);intent.append(k)
    pos,neg,intent=map(torch.tensor,(pos,neg,intent))
    net=Intent();opt=torch.optim.AdamW(net.parameters(),lr=.0018,weight_decay=.001)
    rng=np.random.default_rng(SEED);initial=state_hash(net);seen=set();steps=0;pairCount=0
    start=time.perf_counter();a.out.mkdir(parents=True,exist_ok=False)
    def predict(ix):return net(*(x[ix] for x in xs))
    for epoch in range(5):
        parts=np.array_split(rng.permutation(len(rows)),(len(rows)+191)//192);pp=np.array_split(rng.permutation(len(pairs)),len(parts));losses=[]
        for ix,pi in zip(parts,pp):
            seen.update(map(int,ix));z=predict(ix)
            loss=nn.functional.cross_entropy(z,y[ix],weight=torch.tensor([1.25,1.,1.]))
            if len(pi):
                p=predict(pos[pi]);n=predict(neg[pi]);i=intent[pi]
                good=p.gather(1,i[:,None]).squeeze(1)-p[:,0]
                bad=n.gather(1,i[:,None]).squeeze(1)-n[:,0]
                loss=loss+.25*(nn.functional.softplus(2-good)+nn.functional.softplus(2+bad)).mean()
                pairCount+=len(pi)
            if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite intent loss")
            opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step();steps+=1;losses.append(float(loss.detach()))
        print("OA_CONTEXT_INTENT_EPOCH "+json.dumps({"epoch":epoch+1,"steps":steps,"seen":len(seen),"loss":float(np.mean(losses))}),flush=True)
    learned=state_hash(net)
    if len(seen)!=len(rows) or pairCount!=5*len(pairs) or initial==learned:raise ValueError("Incomplete learning")
    ck=a.out/"checkpoint.pt";torch.save({"model":net.state_dict(),"optimizer":opt.state_dict(),"steps":steps,"numpyRng":rng.bit_generator.state,"torchRng":torch.get_rng_state(),"trainSha256":TRAIN,"pairsSha256":PAIRS,"canExecute":False},ck)
    m={"schema":"oa-independent-context-intent-v1","synthetic":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"trainSha256":TRAIN,"pairsSha256":PAIRS,"labels":list(LABELS),"confidence":.85,"unknownMaximum":.15,"parameters":sum(p.numel() for p in net.parameters()),"steps":steps,"distinctRows":len(seen),"pairPresentations":pairCount,"initialWeightsSha256":initial,"weightsSha256":learned,"checkpointSha256":sha(ck.read_bytes()),"elapsedSeconds":round(time.perf_counter()-start,2)}
    write(a.out/"manifest.json",m);print("OA_CONTEXT_INTENT_TRAIN "+json.dumps(m),flush=True)
def score(a):
    raw=(a.held/"inventory.json").read_bytes();hm=json.loads((a.held/"manifest.json").read_text())
    if sha(raw)!=hm["inventorySha256"] or hm["trainSha256"]!=TRAIN or hm["canExecute"] is not False:raise ValueError("Changed held inventory")
    rows=json.loads(raw);m=json.loads((a.out/"manifest.json").read_text());ck=a.out/"checkpoint.pt"
    if m["trainSha256"]!=TRAIN or m["canExecute"] is not False or m["promotionAllowed"] is not False or sha(ck.read_bytes())!=m["checkpointSha256"]:raise ValueError("Changed diagnostic model")
    net=Intent();saved=torch.load(ck,map_location="cpu",weights_only=True);net.load_state_dict(saved["model"],strict=True);net.eval()
    if state_hash(net)!=m["weightsSha256"] or saved["steps"]!=m["steps"]:raise ValueError("Changed model state")
    unique=sorted({(r["lang"],r["prior"]) for r in rows})
    results=[]
    with torch.no_grad():
        for i in range(0,len(unique),128):
            chunk=unique[i:i+128];p=net(*batch([{"lang":l,"prior":t} for l,t in chunk])).softmax(-1)
            results.extend({"lang":l,"prior":t,"probabilities":q.tolist()} for (l,t),q in zip(chunk,p))
    write(a.out/"probabilities.json",{"synthetic":True,"canExecute":False,"weightsSha256":m["weightsSha256"],"checkpointSha256":m["checkpointSha256"],"inventorySha256":hm["inventorySha256"],"rows":results})
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--mode",choices=("train","score"),required=True);p.add_argument("--data",type=Path);p.add_argument("--held",type=Path);p.add_argument("--out",type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    if a.mode=="train":
        if a.data is None or a.held is not None:raise ValueError("Training only receives training inputs")
        train(a)
    else:
        if a.held is None or a.data is not None:raise ValueError("Evaluation only receives held inventory")
        score(a)
if __name__=="__main__":main()
