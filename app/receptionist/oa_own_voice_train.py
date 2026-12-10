"""Train our own bilingual acoustic predictor and spectral neural vocoder.
No pretrained AI weights. Approximate monotonic alignment and iterative numeric
phase reconstruction are an initial feasibility baseline, not naturalness proof.
"""
import argparse
import json
import math
import time
from pathlib import Path
from oa_voice_math import np,MELS,BINS,MAX_FRAMES,sha
from oa_own_voice_data import Corpus,SCHEMA
import torch
from torch import nn
STEPS=640
BATCH=6
SEED=20261218
WIDTH=128
class Acoustic(nn.Module):
    def __init__(self,tokens):
        super().__init__()
        self.emb=nn.Embedding(tokens,WIDTH,padding_idx=0);self.lang=nn.Embedding(2,WIDTH)
        self.enc=nn.ModuleList([nn.Conv1d(WIDTH,WIDTH,3,padding=d,dilation=d) for d in (1,2,4,8)])
        self.duration=nn.Sequential(nn.Linear(WIDTH,WIDTH),nn.GELU(),nn.Linear(WIDTH,1))
        self.project=nn.Linear(WIDTH+2,WIDTH)
        self.dec=nn.ModuleList([nn.Conv1d(WIDTH,WIDTH,5,padding=2*d,dilation=d) for d in (1,2,4,8)])
        self.mel=nn.Linear(WIDTH,MELS)
    def forward(self,phones,lengths,lang,positions):
        valid=torch.arange(phones.shape[1],device=phones.device)[None,:]<lengths[:,None]
        x=(self.emb(phones)+self.lang(lang)[:,None,:])*valid[:,:,None]
        for layer in self.enc:
            x=(x+nn.functional.gelu(layer(x.transpose(1,2)).transpose(1,2)))*valid[:,:,None]
        pooled=x.sum(1)/lengths[:,None].to(x.dtype)
        duration=self.duration(pooled).squeeze(-1)
        # Monotonic approximate token positions. No oracle timing during synthesis:
        # predicted total frames determine positions; train on true lengths.
        u=positions*(lengths[:,None].to(x.dtype)-1)
        lo=torch.floor(u).to(torch.long);hi=torch.minimum(lo+1,lengths[:,None]-1)
        v=u-lo.to(x.dtype)
        a=x.gather(1,lo[:,:,None].expand(-1,-1,WIDTH))
        b=x.gather(1,hi[:,:,None].expand(-1,-1,WIDTH))
        z=self.project(torch.cat([a*(1-v[:,:,None])+b*v[:,:,None],positions[:,:,None],v[:,:,None]],-1))
        for layer in self.dec:z=z+nn.functional.gelu(layer(z.transpose(1,2)).transpose(1,2))
        return torch.sigmoid(self.mel(z)),duration
class SpectralVocoder(nn.Module):
    def __init__(self):
        super().__init__()
        self.front=nn.Linear(MELS,WIDTH)
        self.layers=nn.ModuleList([nn.Conv1d(WIDTH,WIDTH,5,padding=2*d,dilation=d) for d in (1,2,4,8)])
        self.out=nn.Linear(WIDTH,BINS)
    def forward(self,mel):
        x=self.front(mel)
        for l in self.layers:x=x+nn.functional.gelu(l(x.transpose(1,2)).transpose(1,2))
        return torch.sigmoid(self.out(x))
def count(model):return sum(p.numel() for p in model.parameters())
def batch(c,step):
    rng=np.random.default_rng(SEED+step);rows=[]
    for lang in ("en","es"):
        g=c.groups[(lang,"train")]
        for _ in range(BATCH//2):rows.append(c.example(g[int(rng.integers(len(g)))]))
    nt=max(len(r["phones"]) for r,_,_ in rows);nf=max(len(a) for _,a,_ in rows)
    phones=torch.zeros((len(rows),nt),dtype=torch.long);lengths=[];langs=[];frames=[];pos=torch.zeros((len(rows),nf))
    m=torch.zeros((len(rows),nf,MELS));l=torch.zeros((len(rows),nf,BINS))
    for i,(r,a,b) in enumerate(rows):
        p=r["phones"];phones[i,:len(p)]=torch.tensor(p);lengths.append(len(p));langs.append(0 if r["lang"]=="en" else 1)
        n=len(a);frames.append(n);pos[i,:n]=torch.linspace(0,1,n);pos[i,n:]=1
        m[i,:n]=torch.from_numpy(a.copy());l[i,:n]=torch.from_numpy(b.copy())
    return phones,torch.tensor(lengths),torch.tensor(langs),pos,torch.tensor(frames),m,l
def train(c,out):
    torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    a=Acoustic(len(c.tokens));v=SpectralVocoder();opt=torch.optim.AdamW(list(a.parameters())+list(v.parameters()),lr=.001)
    out.mkdir(parents=True,exist_ok=False);t=time.perf_counter();last=[]
    for step in range(STEPS):
        p,n,lang,pos,nf,m,l=batch(c,step)
        pred,d=a(p,n,lang,pos);spec=v(m);end=v(pred)
        mask=(torch.arange(m.shape[1])[None,:]<nf[:,None])[:,:,None]
        def mae(x,y):return ((x-y).abs()*mask).sum()/(mask.sum()*x.shape[-1])
        ml=mae(pred,m);sl=mae(spec,l);joint=mae(end,l)
        dl=nn.functional.smooth_l1_loss(d,nf.float().log())
        loss=ml+sl+.35*joint+.2*dl
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite voice objective")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(list(a.parameters())+list(v.parameters()),5);opt.step()
        last.append([float(x.detach()) for x in (loss,ml,sl,joint,dl)])
        if (step+1)%64==0 or step==0:
            print("OA_VOICE_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,axis=0).tolist(),"elapsedSeconds":round(time.perf_counter()-t,3)}),flush=True);last=[]
        if (step+1)%128==0:
            tmp=out/"checkpoint.tmp";torch.save({"schema":SCHEMA,"corpusSha256":c.sha,"step":step+1,
                "acoustic":a.state_dict(),"vocoder":v.state_dict(),"optimizer":opt.state_dict()},tmp);tmp.replace(out/"checkpoint.pt")
    a.eval();v.eval()
    torch.save(a.state_dict(),out/"acoustic.pt");torch.save(v.state_dict(),out/"vocoder.pt")
    manifest={"synthetic":True,"schema":SCHEMA,"corpusSha256":c.sha,"tokens":c.tokens,"steps":STEPS,
        "acousticParameters":count(a),"vocoderParameters":count(v),"acousticSha256":sha(out/"acoustic.pt"),"vocoderSha256":sha(out/"vocoder.pt"),
        "checkpointSha256":sha(out/"checkpoint.pt"),"seed":SEED,"trainSamples":sum(len(c.groups[(l,"train")]) for l in ("en","es")),
        "elapsedSeconds":round(time.perf_counter()-t,3),"limitation":"Approximate alignment and learned magnitude prediction; numeric phase reconstruction; not verified naturalness."}
    (out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_VOICE_TRAIN "+json.dumps({k:v for k,v in manifest.items() if k!="tokens"}),flush=True)
def export(root,out):
    m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if m.get("synthetic") is not True or m["schema"]!=SCHEMA:raise ValueError("Invalid trained voice")
    a=Acoustic(len(m["tokens"]));v=SpectralVocoder()
    for model,name in ((a,"acoustic"),(v,"vocoder")):
        p=root/(name+".pt")
        if p.stat().st_size>25*1024*1024 or sha(p)!=m[name+"Sha256"]:raise ValueError("Changed exact voice weights")
        model.load_state_dict(torch.load(p,map_location="cpu",weights_only=True),strict=True)
        if any(not bool(torch.isfinite(p).all()) for p in model.parameters()):raise ValueError("Invalid voice weights")
        model.eval()
    out.mkdir(parents=True,exist_ok=False)
    p=torch.tensor([[2,3,4,5]],dtype=torch.long);n=torch.tensor([4]);lang=torch.tensor([0]);pos=torch.linspace(0,1,60)[None,:]
    torch.onnx.export(a,(p,n,lang,pos),str(out/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],
        dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    torch.onnx.export(v,torch.zeros(1,60,MELS),str(out/"vocoder.onnx"),input_names=["mel"],output_names=["magnitude"],
        dynamic_axes={"mel":{0:"batch",1:"frames"},"magnitude":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    for name in ("acoustic","vocoder"):
        m[name+"OnnxSha256"]=sha(out/(name+".onnx"));m[name+"OnnxBytes"]=(out/(name+".onnx")).stat().st_size
    (out/"manifest.json").write_text(json.dumps(m,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_VOICE_EXPORT "+json.dumps({k:v for k,v in m.items() if k.endswith("OnnxBytes") or k.endswith("OnnxSha256")}),flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    sub=p.add_subparsers(dest="command",required=True)
    t=sub.add_parser("train");t.add_argument("--corpus",type=Path,required=True);t.add_argument("--out",type=Path,required=True)
    t=sub.add_parser("export");t.add_argument("--training",type=Path,required=True);t.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    if a.command=="train":train(Corpus(a.corpus),a.out)
    else:export(a.training,a.out)
