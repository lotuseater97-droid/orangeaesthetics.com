"""Own warm-started response voice with learned monotonic token durations.
The neural phase estimator learns waveform consistency from synthetic native
recordings. No external trained inference models. Diagnostic, not naturalness proof.
"""
import argparse,json,time,math
from pathlib import Path
from oa_own_voice_train import Acoustic,SpectralVocoder,count,WIDTH,torch,nn
from oa_own_voice_data import Corpus,SCHEMA
from oa_complete_corpus import CompleteCorpus,FRONT_SHA,key
from oa_voice_math import np,sha,MELS,BINS,FFT,HOP,WIN,SCALE,LOG_RANGE,MAX_FRAMES,waveform
from oa_phone_metrics import normalized
SEED=20261229
AC_STEPS=512
PHASE_STEPS=256
BASE_CORPUS="1d1b43dba5583f4546836fdf539010b48c040428931f7dc24c7b871f61305a15"
BASE_CHECKPOINT="300a39fec2bb22a65cf46a039f6f7b0ba372b24af718693007f0876020cf72b9"
BASE_AC_OPT="c01ae1269f2293fc3836b50905c5665a867bdf4f5d91290d36e0d577173de4f1"
class AlignedAcoustic(Acoustic):
    def __init__(self,tokens):
        super().__init__(tokens)
        self.token_duration=nn.Linear(WIDTH,1)
        nn.init.zeros_(self.token_duration.weight);nn.init.zeros_(self.token_duration.bias)
    def alignment(self,x,valid,positions):
        # Positive bounded relative durations, monotonic cumulative centers.
        # Differentiable Gaussian interpolation allows duration learning from
        # spectral targets without pretending phoneme timestamps are known.
        d=(.5+1.5*torch.sigmoid(self.token_duration(x).squeeze(-1)))*valid
        d=d/d.sum(-1,keepdim=True).clamp(min=1e-6)
        end=d.cumsum(-1);start=end-d;center=start+d*.5
        u=positions[:,:,None]
        dist=(u-center[:,None,:])/(d[:,None,:]*.7+.002)
        score=(-.5*dist.square()).masked_fill(~valid[:,None,:],-10000.)
        w=score.softmax(-1)
        frac=((u-start[:,None,:])/d[:,None,:].clamp(min=1e-6)).clamp(0.,1.)
        return w@x,(w*frac).sum(-1)
    def forward(self,phones,lengths,lang,positions):
        valid=torch.arange(phones.shape[1],device=phones.device)[None,:]<lengths[:,None]
        x=(self.emb(phones)+self.lang(lang)[:,None,:])*valid[:,:,None]
        for layer in self.enc:x=(x+nn.functional.gelu(layer(x.transpose(1,2)).transpose(1,2)))*valid[:,:,None]
        pooled=x.sum(1)/lengths[:,None].to(x.dtype)
        dur=self.duration(pooled).squeeze(-1)
        z,local=self.alignment(x,valid,positions)
        z=self.project(torch.cat([z,positions[:,:,None],local[:,:,None]],-1))
        for layer in self.dec:z=z+nn.functional.gelu(layer(z.transpose(1,2)).transpose(1,2))
        return torch.sigmoid(self.mel(z)),dur
class NeuralPhase(nn.Module):
    def __init__(self):
        super().__init__();w=96
        self.front=nn.Linear(MELS+BINS,w)
        self.layers=nn.ModuleList([nn.Conv1d(w,w,5,padding=2*d,dilation=d) for d in (1,2,4,8)])
        self.out=nn.Linear(w,2*BINS)
    def forward(self,mel,linear):
        x=self.front(torch.cat((mel,linear),-1))
        for layer in self.layers:x=x+nn.functional.gelu(layer(x.transpose(1,2)).transpose(1,2))
        y=self.out(x).reshape(mel.shape[0],mel.shape[1],BINS,2)
        # Unit phasor avoids amplitude collapse; use numeric inverse STFT.
        return y/(y.square().sum(-1,keepdim=True)+1e-6).sqrt()
def waveform_from_phase(linear,phase):
    win=torch.from_numpy(WIN).to(linear.device)
    mag=torch.exp((linear.clamp(0,1)-1)*LOG_RANGE)*SCALE
    z=torch.complex(mag*phase[...,0],mag*phase[...,1]).transpose(1,2)
    return torch.istft(z,n_fft=FFT,hop_length=HOP,win_length=FFT,window=win,center=True,length=(linear.shape[1]-1)*HOP)
def spectral_distance(a,b,nfft):
    w=torch.hann_window(nfft,periodic=False,device=a.device)
    def st(x):
        z=torch.stft(x,n_fft=nfft,hop_length=nfft//4,window=w,center=True,pad_mode="constant",return_complex=True).abs()/w.sum()
        return torch.log(z.clamp(min=1e-5))/LOG_RANGE+1
    return (st(a)-st(b)).abs().mean()
def native_target(c,loc,n):
    k,i=loc;rows,_,_,_,p=c.shards[k];r=rows[i]
    with (p/"native.pcm").open("rb") as f:f.seek(r["nativeOffset"]);raw=f.read(r["nativeBytes"])
    x=waveform(raw,r["nativeRate"])
    return np.pad(x[:n],(0,max(0,n-len(x)))).astype(np.float32)
def identities(r):
    return {(r["lang"],"phone",tuple(r["phones"])),(r["lang"],"text",normalized(r["phrase"]))}
class Mixed:
    def __init__(self,old,new):
        if old.sha!=BASE_CORPUS or old.tokens!=new.tokens:raise ValueError("Changed original voice corpus")
        self.old=old;self.new=new;self.tokens=old.tokens;self.groups={};self.dev={}
        trainkeys=set();devkeys=set()
        for (lang,part),locs in old.groups.items():
            target=trainkeys if part=="train" else devkeys
            for k,j in locs:target.update(identities(old.shards[k][2][j]))
        for (lang,part),locs in new.response.items():
            pool=[loc for loc in locs if not identities(new.rexample(loc)[0]) & (devkeys if part=="train" else trainkeys)]
            if not pool:raise ValueError("Missing disjoint approved response group")
            if part=="train":self.groups[lang]=pool
            else:self.dev[(lang,part)]=pool
    def batch(self,step):
        rng=np.random.default_rng(SEED+step);rows=[]
        for lang in ("en","es"):
            for _ in range(2):
                p=self.groups[lang];rows.append(self.new.rexample(p[int(rng.integers(len(p)))]))
            p=self.old.groups[(lang,"train")];rows.append(self.old.example(p[int(rng.integers(len(p)))]))
        nt=max(len(r["phones"]) for r,_,_ in rows);nf=max(len(a) for _,a,_ in rows)
        phones=torch.zeros((len(rows),nt),dtype=torch.long);lengths=[];langs=[];frames=[];pos=torch.zeros((len(rows),nf))
        m=torch.zeros((len(rows),nf,MELS));l=torch.zeros((len(rows),nf,BINS))
        for i,(r,a,b) in enumerate(rows):
            p=r["phones"];phones[i,:len(p)]=torch.tensor(p);lengths.append(len(p));langs.append(0 if r["lang"]=="en" else 1)
            n=len(a);frames.append(n);pos[i,:n]=torch.linspace(0,1,n);pos[i,n:]=1
            m[i,:n]=torch.from_numpy(a.copy());l[i,:n]=torch.from_numpy(b.copy())
        return phones,torch.tensor(lengths),torch.tensor(langs),pos,torch.tensor(frames),m,l
def save(out,a,v,phase,opt,stage,step,c):
    p=out/"checkpoint.pt";tmp=p.with_suffix(".tmp")
    torch.save({"synthetic":True,"schema":SCHEMA,"phase":"learned-duration-neural-phase-v2","stage":stage,"step":step,"oldCorpusSha256":c.old.sha,"phraseSha256":c.new.sha,"tokens":c.tokens,"acoustic":a.state_dict(),"vocoder":v.state_dict(),"wavePhase":phase.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state()},tmp);tmp.replace(p)
    (out/"checkpoint.json").write_text(json.dumps({"stage":stage,"step":step,"sha256":sha(p),"bytes":p.stat().st_size}),encoding="utf8")
def train(c,initial,out):
    torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    if sha(initial/"checkpoint.pt")!=BASE_CHECKPOINT:raise ValueError("Changed original voice checkpoint")
    m=json.loads((initial/"manifest.json").read_text(encoding="utf8"))
    state=torch.load(initial/"checkpoint.pt",map_location="cpu",weights_only=True)
    if m["corpusSha256"]!=BASE_CORPUS or m["tokens"]!=c.tokens or state["oldCorpusSha256"]!=BASE_CORPUS or state["phraseSha256"]!=c.new.sha or state["stage"]!="wave_phase" or state["step"]!=256 or m["checkpointSha256"]!=BASE_CHECKPOINT or sha(initial/"acoustic-optimizer.pt")!=BASE_AC_OPT:
        raise ValueError("Changed prior continued voice lineage")
    a=AlignedAcoustic(len(c.tokens));v=SpectralVocoder();phase=NeuralPhase()
    for name,model,key in (("acoustic",a,"acoustic"),("vocoder",v,"vocoder"),("phase",phase,"wavePhase")):
        if sha(initial/(name+".pt"))!=m[name+"Sha256"]:raise ValueError("Changed prior weights")
        model.load_state_dict(state[key],strict=True)
        stored=torch.load(initial/(name+".pt"),map_location="cpu",weights_only=True)
        if any(not torch.equal(stored[k],x) for k,x in model.state_dict().items()):raise ValueError("Checkpoint weight mismatch")
    opt=torch.optim.AdamW([*a.parameters(),*v.parameters()],lr=.0003)
    opt.load_state_dict(torch.load(initial/"acoustic-optimizer.pt",map_location="cpu",weights_only=True)["optimizer"])
    for g in opt.param_groups:g["lr"]=.0003
    prior_phase_opt=state["optimizer"]
    out.mkdir(parents=True,exist_ok=False);t=time.perf_counter();last=[]
    print("OA_VOICE_CONTINUE_DATA "+json.dumps({"trainResponse":{k:len(x) for k,x in c.groups.items()},"devResponse":{":".join(k):len(x) for k,x in c.dev.items()},"oldTrain":sum(len(c.old.groups[(l,"train")]) for l in ("en","es"))}),flush=True)
    for step in range(AC_STEPS):
        p,n,lang,pos,nf,m,l=c.batch(step)
        pred,d=a(p,n,lang,pos);spec=v(m);end=v(pred)
        mask=(torch.arange(m.shape[1])[None,:]<nf[:,None])[:,:,None]
        def mae(x,y):return ((x-y).abs()*mask).sum()/(mask.sum()*x.shape[-1])
        ml=mae(pred,m);sl=mae(spec,l);joint=mae(end,l);dl=nn.functional.smooth_l1_loss(d,nf.float().log())
        valid=mask[:,1:]&mask[:,:-1]
        delta=(((pred[:,1:]-pred[:,:-1])-(m[:,1:]-m[:,:-1])).abs()*valid).sum()/(valid.sum().clamp(min=1)*MELS)
        # Preserve spectral envelope and sharpen temporal transitions and
        # local spectral contrast; never fabricate phoneme timestamps.
        frequency=((pred[:,:,1:]-pred[:,:,:-1])-(m[:,:,1:]-m[:,:,:-1])).abs()
        contrast=(frequency*mask).sum()/(mask.sum()*(MELS-1))
        linear_delta=(((end[:,1:]-end[:,:-1])-(l[:,1:]-l[:,:-1])).abs()*valid).sum()/(valid.sum().clamp(min=1)*BINS)
        loss=ml+sl+.55*joint+.3*dl+.4*delta+.2*contrast+.15*linear_delta
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite response objective")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_([*a.parameters(),*v.parameters()],5.);opt.step()
        last.append([float(x.detach()) for x in (loss,ml,sl,joint,dl,delta)])
        if step==0 or (step+1)%64==0:
            print("OA_VOICE_CONTINUE_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,axis=0).tolist(),"seconds":round(time.perf_counter()-t,2)}),flush=True);last=[]
        if (step+1)%128==0:save(out,a,v,phase,opt,"acoustic",step+1,c)
    # Preserve independently learned acoustic and spectral weights even if the
    # experimental waveform objective fails. Separate optimizer, actual native
    # targets and multiresolution spectral loss; no reference phase at inference.
    a.eval();v.eval();torch.save(a.state_dict(),out/"acoustic.pt");torch.save(v.state_dict(),out/"vocoder.pt")
    torch.save({"optimizer":opt.state_dict(),"step":AC_STEPS,"rng":torch.get_rng_state()},out/"acoustic-optimizer.pt")
    waveopt=torch.optim.AdamW(phase.parameters(),lr=.0003);waveopt.load_state_dict(prior_phase_opt)
    for g in waveopt.param_groups:g["lr"]=.0003
    last=[]
    for step in range(PHASE_STEPS):
        rng=np.random.default_rng(SEED+10000+step);lang=("en","es")[step%2]
        pool=c.groups[lang];loc=pool[int(rng.integers(len(pool)))];r,m,l=c.new.rexample(loc)
        m=torch.from_numpy(m.copy())[None];l=torch.from_numpy(l.copy())[None]
        target=torch.from_numpy(native_target(c.new,loc,(l.shape[1]-1)*HOP))[None]
        # Alternate true spectral conditioning and our trained magnitude prediction.
        # Both are synthetic training conditions; no external model is loaded.
        with torch.no_grad():condition=v(m) if step%3!=0 else l
        ph=phase(m,condition);x=waveform_from_phase(condition,ph)
        # Train waveform consistency against the actual conditioning spectrum
        # as well as the native target, to address prior phase distortion.
        window=torch.from_numpy(WIN).to(x.device)
        mag=torch.stft(x,n_fft=FFT,hop_length=HOP,win_length=FFT,window=window,center=True,return_complex=True).abs().transpose(1,2)
        target_mag=torch.exp((condition.clamp(0,1)-1)*LOG_RANGE)*SCALE
        consistency=(torch.log(mag.clamp(min=1e-7))-torch.log(target_mag.clamp(min=1e-7))).abs().mean()/LOG_RANGE
        loss=sum(spectral_distance(x,target,n) for n in (256,512,1024))/3+.5*consistency
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite neural waveform objective")
        waveopt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(phase.parameters(),5.);waveopt.step();last.append(float(loss.detach()))
        if step==0 or (step+1)%32==0:
            print("OA_NEURAL_PHASE_STEP "+json.dumps({"step":step+1,"loss":float(np.mean(last)),"seconds":round(time.perf_counter()-t,2)}),flush=True);last=[]
        if (step+1)%64==0:
            save(out,a,v,phase,waveopt,"wave_phase",step+1,c)
    phase.eval();torch.save(phase.state_dict(),out/"phase.pt")
    manifest={"synthetic":True,"schema":SCHEMA,"architecture":"own-learned-duration-neural-phase-v2","corpusSha256":c.old.sha,"phraseSha256":c.new.sha,"frontendSha256":FRONT_SHA,"tokens":c.tokens,"steps":1152+AC_STEPS,"additionalSteps":AC_STEPS,"phaseSteps":256+PHASE_STEPS,"initialCheckpointSha256":BASE_CHECKPOINT,"acousticParameters":count(a),"vocoderParameters":count(v),"phaseParameters":count(phase),"acousticSha256":sha(out/"acoustic.pt"),"vocoderSha256":sha(out/"vocoder.pt"),"phaseSha256":sha(out/"phase.pt"),"checkpointSha256":sha(out/"checkpoint.pt"),"acousticOptimizerSha256":sha(out/"acoustic-optimizer.pt"),"elapsedSeconds":round(time.perf_counter()-t,2),"limitation":"Continued exact learned voice and optimizer; spectral-temporal contrast and phase consistency; human intelligibility/naturalness unverified."}
    (out/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_VOICE_CONTINUE_TRAIN "+json.dumps({k:v for k,v in manifest.items() if k!="tokens"}),flush=True)
def export(root,out):
    m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if m.get("synthetic") is not True or m["architecture"]!="own-learned-duration-neural-phase-v2":raise ValueError("Invalid own continued voice")
    a=AlignedAcoustic(len(m["tokens"]));v=SpectralVocoder();phase=NeuralPhase()
    for model,name in ((a,"acoustic"),(v,"vocoder"),(phase,"phase")):
        p=root/(name+".pt")
        if sha(p)!=m[name+"Sha256"] or p.stat().st_size>25*1024*1024:raise ValueError("Changed voice weight")
        model.load_state_dict(torch.load(p,map_location="cpu",weights_only=True),strict=True);model.eval()
    out.mkdir(parents=True,exist_ok=False)
    p=torch.tensor([[2,3,4,5]]);n=torch.tensor([4]);lang=torch.tensor([0]);pos=torch.linspace(0,1,60)[None]
    torch.onnx.export(a,(p,n,lang,pos),str(out/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    mel=torch.zeros(1,60,MELS);linear=torch.zeros(1,60,BINS)
    torch.onnx.export(v,mel,str(out/"vocoder.onnx"),input_names=["mel"],output_names=["magnitude"],dynamic_axes={"mel":{0:"batch",1:"frames"},"magnitude":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    torch.onnx.export(phase,(mel,linear),str(out/"phase.onnx"),input_names=["mel","linear"],output_names=["phasor"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"},"phasor":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    for name in ("acoustic","vocoder","phase"):
        m[name+"OnnxSha256"]=sha(out/(name+".onnx"));m[name+"OnnxBytes"]=(out/(name+".onnx")).stat().st_size
    (out/"manifest.json").write_text(json.dumps(m,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_VOICE_CONTINUE_EXPORT "+json.dumps({k:v for k,v in m.items() if k.endswith("OnnxBytes") or k.endswith("OnnxSha256")}),flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    sub=p.add_subparsers(dest="action",required=True);t=sub.add_parser("train")
    for n in ("old","phrase","plan","initial","out"):t.add_argument("--"+n,type=Path,required=True)
    e=sub.add_parser("export");e.add_argument("--training",type=Path,required=True);e.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    if a.action=="train":train(Mixed(Corpus(a.old),CompleteCorpus(a.phrase,a.plan)),a.initial,a.out)
    else:export(a.training,a.out)
