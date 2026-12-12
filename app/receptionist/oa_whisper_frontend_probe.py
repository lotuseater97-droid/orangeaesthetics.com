"""Train-only controlled bandwidth experiment for our own speech recognition.
Inspired by public Whisper preprocessing (16 kHz, 80 Mel bands, 25 ms /
10 ms windows). No Whisper package, tokenizer, weights or external model.
Original public receipt identity remains exact; new features have separate hashes.
Both bandwidth conditions use identical randomly initialized acoustic encoders.
No held or test recordings are decoded and no generalization is claimed.
"""
import argparse,hashlib,io,json,math
from pathlib import Path
from collections import defaultdict
import numpy as np
from scipy.signal import resample_poly
import torch
from torch import nn
from oa_human_corpus import ALPHABET,LANGS,ids,need,textnorm,canonical_hash,digest,download,transcript_column
from oa_public_selected_corpus import PILOT_CORPUS,PILOT_SOURCE
from oa_acoustic_first_model import objective,decode,edits,valid_mask
RATE=16000
BANDS=80
NFFT=400
HOP=160
SEED=20262410
STEPS=512
MODES=("native16","bandlimited8")
def write(path,v):
    path.write_text(json.dumps(v,ensure_ascii=False,indent=2,allow_nan=False),encoding="utf8")
def sha_bytes(b):
    return hashlib.sha256(b).hexdigest()
def hz_to_mel(f):
    f=np.asarray(f,dtype=np.float64);m=f/(200./3.)
    return np.where(f>=1000.,15.+np.log(np.maximum(f,1000.)/1000.)/(np.log(6.4)/27.),m)
def mel_to_hz(m):
    m=np.asarray(m,dtype=np.float64)
    return np.where(m>=15.,1000.*np.exp((np.log(6.4)/27.)*(m-15.)),(200./3.)*m)
def mel_bank():
    edges=mel_to_hz(np.linspace(0.,float(hz_to_mel(8000.)),BANDS+2))
    fft=np.arange(NFFT//2+1)*RATE/NFFT
    lo,mid,hi=edges[:-2,None],edges[1:-1,None],edges[2:,None]
    return (np.maximum(0.,np.minimum((fft-lo)/(mid-lo),(hi-fft)/(hi-mid)))*2./(hi-lo)).astype(np.float32)
BANK=torch.from_numpy(mel_bank())
def resample(x,rate,target):
    g=math.gcd(rate,target)
    if rate==target:return x.copy()
    return resample_poly(x,target//g,rate//g).astype(np.float32)
def features(pcm,rate,mode):
    if type(pcm) is not bytes or len(pcm)%2 or not 0<len(pcm)<=2*rate*20.5 or rate not in (8000,16000,22050,24000,44100,48000) or mode not in MODES:raise ValueError("Invalid bounded original audio")
    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768.
    # Matched clean bandwidth control, not simulated telephone codec/noise.
    if mode=="bandlimited8":x=resample(resample(x,rate,8000),8000,16000)
    else:x=resample(x,rate,16000)
    if len(x)<800:raise ValueError("Insufficient original speech")
    z=torch.stft(torch.from_numpy(x),n_fft=NFFT,hop_length=HOP,window=torch.hann_window(NFFT),center=True,return_complex=True)
    power=z.abs().square()
    mel=(BANK@power).clamp(min=1e-10).log10()
    result=((torch.maximum(mel,mel.max()-8.)+4.)/4.).T.contiguous()
    if result.shape[1]!=BANDS or not bool(torch.isfinite(result).all()):raise ValueError("Invalid new log Mel")
    return result

class Encoder(nn.Module):
    """Small independent Transformer CTC control, not the Whisper decoder."""
    def __init__(self):
        super().__init__();d=128
        self.stem=nn.Conv1d(BANDS,d,3,padding=1)
        self.subsample=nn.Conv1d(d,d,3,stride=2,padding=1)
        layer=nn.TransformerEncoderLayer(d,4,4*d,dropout=0.,activation="gelu",batch_first=True,norm_first=True)
        self.layers=nn.TransformerEncoder(layer,4,enable_nested_tensor=False)
        self.norm=nn.LayerNorm(d);self.out=nn.Linear(d,len(ALPHABET))
    def forward(self,x,n):
        v=valid_mask(n,x.shape[1]);h=nn.functional.gelu(self.stem((x*v[:,:,None]).transpose(1,2)))
        h=h*v[:,None,:];h=nn.functional.gelu(self.subsample(h)).transpose(1,2)
        n=(n+1)//2;v=valid_mask(n,h.shape[1])
        time=torch.arange(h.shape[1],device=h.device,dtype=h.dtype)[:,None]
        scale=torch.exp(torch.arange(0,h.shape[-1],2,device=h.device,dtype=h.dtype)*(-math.log(10000.)/h.shape[-1]))
        pos=torch.stack(((time*scale).sin(),(time*scale).cos()),-1).flatten(1)
        h=(h+.1*pos[None])*v[:,:,None]
        h=self.layers(h,src_key_padding_mask=~v)
        return self.out(self.norm(h)).log_softmax(-1),n

def state_hash(m):
    h=hashlib.sha256()
    for k,v in m.state_dict().items():h.update(k.encode());h.update(v.detach().cpu().contiguous().numpy().tobytes())
    return h.hexdigest()
def select(report):
    held={(r["lang"],r["speaker"]) for r in report["records"] if r["part"]!="train"}
    result=[]
    for lang in LANGS:
        speakers=set()
        rows=sorted((r for r in report["records"] if r["part"]=="train" and r["lang"]==lang),key=lambda r:(r["seconds"],canonical_hash([r["id"],"acoustic-control-v1"])))
        for r in rows:
            if (lang,r["speaker"]) in held:raise ValueError("Held speaker in training receipt")
            if r["speaker"] in speakers:continue
            result.append(r);speakers.add(r["speaker"])
            if len(speakers)==6:break
        if len(speakers)!=6:raise ValueError("Incomplete distinct train controls")
    if len({r["pcmSha256"] for r in result})!=12:raise ValueError("Duplicate control PCM")
    return result
def prepare(a):
    import pyarrow.parquet as pq
    import soundfile as sf
    if digest(a.pilot/"corpus-manifest.json")!=PILOT_CORPUS or digest(a.sources)!=PILOT_SOURCE:raise ValueError("Changed immutable source receipt")
    report=json.loads((a.pilot/"corpus-manifest.json").read_text());cfg=json.loads(a.sources.read_text())
    if report["sources"]!=cfg or report["sourceManifestSha256"]!=PILOT_SOURCE or report.get("testAudioDecoded") is not False or report.get("testReserved") is not True or cfg["license"]!="CC-BY-4.0":raise ValueError("Changed source/split policy")
    selected=select(report);by_source=defaultdict(dict)
    for r in selected:by_source[r["sourceSha256"]][r["row"]]=r
    found={};a.cache.mkdir(parents=True,exist_ok=True)
    for s in cfg["sources"]:
        wanted=by_source.get(s["sha256"])
        if not wanted:continue
        if s["partition"]!="train":raise ValueError("No held audio permitted")
        path=download(s,a.cache);pf=pq.ParquetFile(path);col=transcript_column(pf,s["lang"]);row_index=-1;count=0
        for batch in pf.iter_batches(batch_size=32,columns=["id","speaker_id",col,"audio"]):
            for row in batch.to_pylist():
                row_index+=1;r=wanted.get(row_index)
                if r is None:continue
                text=textnorm(str(row[col]));lang=s["lang"]
                if lang!=r["lang"] or str(row["id"])!=r["id"] or sha_bytes((lang+":"+str(row["speaker_id"])).encode())!=r["speaker"] or canonical_hash(text)!=r["textSha256"]:raise ValueError("Original training identity mismatch")
                x,rate=sf.read(io.BytesIO(row["audio"]["bytes"]),dtype="float32",always_2d=True)
                if x.shape[1]!=1 or len(x)/rate!=r["seconds"]:raise ValueError("Original duration mismatch")
                pcm=np.round(np.clip(x[:,0],-.9999,.9999)*32767).astype("<i2").tobytes()
                if sha_bytes(pcm)!=r["pcmSha256"]:raise ValueError("Changed original PCM")
                y=ids(text)
                if len(y)<3:raise ValueError("Selected receipt has insufficient transcript")
                fs={k:features(pcm,rate,k) for k in MODES}
                if any(need(y)>(len(f)+1)//2 for f in fs.values()):raise ValueError("Control CTC alignment failed")
                if abs(len(fs["native16"])-len(fs["bandlimited8"]))>1:raise ValueError("Unexpected frame count mismatch")
                key=(lang,r["id"]);found[key]=(r,rate,text,y,fs);count+=1
            if count==len(wanted):break
        if count!=len(wanted):raise ValueError("Missing original train controls")
        path.unlink()
    if len(found)!=12:raise ValueError("Incomplete original recording coverage")
    return [found[(r["lang"],r["id"])] for r in selected]
def make_batch(rows,mode):
    fs=[r[4][mode] for r in rows];n=torch.tensor([len(f) for f in fs])
    x=torch.zeros(len(fs),int(n.max()),BANDS)
    for i,f in enumerate(fs):x[i,:len(f)]=f
    return x,n
def evaluate(m,rows,mode):
    m.eval()
    with torch.no_grad():p,n=m(*make_batch(rows,mode));hyp=decode(p,n)
    stats={}
    for lang in LANGS:
        pairs=[(r[2],h) for r,h in zip(rows,hyp) if r[0]["lang"]==lang]
        words=sum(len(t.split()) for t,h in pairs);chars=sum(len(t) for t,h in pairs)
        we=sum(edits(t.split(),h.split())[0] for t,h in pairs);ce=sum(edits(t,h)[0] for t,h in pairs)
        stats[lang]={"rows":len(pairs),"wordEdits":we,"words":words,"WER":we/words,"charEdits":ce,"chars":chars,"CER":ce/chars,"exact":sum(t==h for t,h in pairs),"empty":sum(not h.strip() for t,h in pairs)}
    return stats
def gate(s):
    return all(v["CER"]<=.05 and v["WER"]<=.20 and v["empty"]==0 and v["exact"]>=3 for v in s.values())
def train(a,rows,mode):
    torch.manual_seed(SEED);m=Encoder();opt=torch.optim.AdamW(m.parameters(),lr=.0015,weight_decay=.001)
    initial=state_hash(m);x,n=make_batch(rows,mode);ys=[r[3] for r in rows];metrics=[]
    for step in range(1,STEPS+1):
        m.train();lp,k=m(x,n);loss=objective(lp,k,ys)
        opt.zero_grad(set_to_none=True);loss.backward();torch.nn.utils.clip_grad_norm_(m.parameters(),5.,error_if_nonfinite=True);opt.step()
        if step%64==0:
            stats=evaluate(m,rows,mode);metrics.append({"step":step,"loss":float(loss.detach()),"trainOnly":stats,"gate":gate(stats)})
            print("OA_WHISPER_FRONTEND_CONTROL "+json.dumps({"mode":mode,**metrics[-1]}),flush=True)
        if step==256:
            mid=a.out/(mode+"-step256.pt");torch.save({"model":m.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"mode":mode,"step":step,"stateSha256":state_hash(m),"canExecute":False},mid)
            pin=digest(mid);old=state_hash(m);q=torch.load(mid,map_location="cpu",weights_only=True)
            m=Encoder();opt=torch.optim.AdamW(m.parameters());m.load_state_dict(q["model"],strict=True);opt.load_state_dict(q["optimizer"]);torch.set_rng_state(q["torchRng"])
            if digest(mid)!=pin or q["mode"]!=mode or q["step"]!=256 or state_hash(m)!=old or not opt.state:raise ValueError("Changed interrupted control checkpoint")
    final=a.out/(mode+"-final.pt");weights=state_hash(m)
    if weights==initial:raise ValueError("No genuine learning")
    torch.save({"model":m.state_dict(),"optimizer":opt.state_dict(),"torchRng":torch.get_rng_state(),"mode":mode,"step":STEPS,"stateSha256":weights,"canExecute":False},final)
    return {"mode":mode,"steps":STEPS,"rows":12,"initialStateSha256":initial,"weightsSha256":weights,"checkpointSha256":digest(final),"interruptedCheckpointSha256":digest(mid),"parameters":sum(p.numel() for p in m.parameters()),"metrics":metrics,"controlGate":metrics[-1]["gate"]}
def self_test():
    torch.set_num_threads(2)
    t=np.arange(RATE,dtype=np.float64)/RATE
    pcm=np.round(np.sin(2*np.pi*6000*t)*10000).astype("<i2").tobytes()
    x=features(pcm,RATE,"native16");y=features(pcm,RATE,"bandlimited8")
    assert x.shape==y.shape and x.shape[-1]==80 and float(x[:,-15:].mean())>float(y[:,-15:].mean())+.1
    assert torch.equal(x,features(pcm,RATE,"native16"))
    torch.manual_seed(SEED);m=Encoder();f=torch.stack([x,y]);n=torch.tensor([len(x),len(y)])
    z,k=m(f,n);loss=objective(z,k,[[1,2,2],[2,3,4]]);loss.backward()
    assert float(m.stem.weight.grad.abs().sum())>0 and float(m.out.weight.grad.abs().sum())>0
    print("OA_WHISPER_FRONTEND_SELF_TEST passed",flush=True)
def main():
    p=argparse.ArgumentParser();p.add_argument("--self-test",action="store_true");p.add_argument("--public-human-asr-only",action="store_true")
    for k in ("pilot","sources","cache","out"):p.add_argument("--"+k,type=Path)
    a=p.parse_args()
    if a.self_test:self_test();return
    if not a.public_human_asr_only or any(getattr(a,k) is None for k in ("pilot","sources","cache","out")):raise ValueError("Explicit bounded public training required")
    torch.set_num_threads(3);torch.set_num_interop_threads(1);a.out.mkdir(parents=True,exist_ok=False)
    rows=prepare(a);manifest={"schema":"oa-whisper-inspired-logmel-control-v1","canExecute":False,"diagnosticOnly":True,"heldTraining":False,"heldAudioDecoded":False,"testReserved":True,"noExternalPretrainedModel":True,"pilotCorpusSha256":PILOT_CORPUS,"sourceSha256":PILOT_SOURCE,"sampleRate":RATE,"melBands":BANDS,"fft":NFFT,"hop":HOP,"selected":[{"lang":r["lang"],"id":r["id"],"speaker":r["speaker"],"pcmSha256":r["pcmSha256"],"textSha256":r["textSha256"],"originalRate":rate,"seconds":r["seconds"],"features":{k:sha_bytes(f.numpy().astype("<f4").tobytes()) for k,f in fs.items()}} for r,rate,t,y,fs in rows]}
    write(a.out/"data-manifest.json",manifest)
    results=[train(a,rows,k) for k in MODES]
    if results[0]["initialStateSha256"]!=results[1]["initialStateSha256"]:raise ValueError("Unmatched initialization")
    write(a.out/"comparison.json",{"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"dataManifestSha256":digest(a.out/"data-manifest.json"),"models":results,"limitations":"Matched train-only memorization study. New 80-band frontend is versioned separately; no bitwise claim against retained 40-band features. 8 kHz bandwidth control is not noisy telephone simulation. No held scores, streaming endpoint proof, or Whisper-equivalent performance."})
if __name__=="__main__":main()
