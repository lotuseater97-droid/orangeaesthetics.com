"""Spanish-only phase continuation on the exact retained own voice.
Train through actual iterative waveform reconstruction; English stays on the
unchanged original phase. No human voice cloning or runtime modification.
"""
import argparse,copy,json,time
from pathlib import Path
from oa_voice_v8_data import V5VoiceData,PIN
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_voice_v8_model import CorpusResidualVoice
from oa_own_voice_train import SpectralVocoder
from oa_voice_quality_train import NeuralPhase,spectral_distance,torch,nn
from oa_voice_math import np,sha,spec,HOP,FFT,WIN,SCALE,LOG_RANGE,MELS,BINS
ACOUSTIC="b462ededb95fc39540621c8e2f1df9e317bfb19cb9e665db7d0956febd86f23e"
SENTENCE="039b7ca77b295348580460c24026ea5eb3ab5e0de4009756616c1a51d2dab0f9"
PHASE="15ff33a92c2ba8538d33e44b3a9b0b66564decc0de2e4a3c5174e32fd791c8b9"
PHASE_OPT="97c2ddf629c8b58e9341e34de2605b8ae0b93dcf007698fca5023a512f51cb2d"
VOCODER="0f677353183b78f092f1171a8be3a07e75d778ed2b461514116ac394a124592c"
SEED=20261340
STEPS=256

def iterative(mel,linear,phase,iterations=4):
    if not 0<=iterations<=4 or mel.shape[:2]!=linear.shape[:2] or mel.shape[-1]!=MELS or linear.shape[-1]!=BINS or not 2<=linear.shape[1]<=805:raise ValueError("Invalid bounded waveform")
    win=torch.as_tensor(WIN,dtype=linear.dtype,device=linear.device)
    magnitude=torch.exp((linear.clamp(0,1)-1)*LOG_RANGE)*SCALE
    p=phase(mel,linear)
    z=torch.complex(p[...,0],p[...,1])
    z=z/z.abs().clamp(min=1e-7)
    def inverse(z):return torch.istft((magnitude*z).transpose(1,2),n_fft=FFT,hop_length=HOP,win_length=FFT,window=win,center=True,length=(linear.shape[1]-1)*HOP)
    def st(x):return torch.stft(x,n_fft=FFT,hop_length=HOP,win_length=FFT,window=win,center=True,pad_mode="constant",return_complex=True).transpose(1,2)
    for _ in range(iterations):
        q=st(inverse(z));z=q/q.abs().clamp(min=1e-7)
    wav=inverse(z)
    actual=st(wav).abs()
    consistency=(actual.clamp(min=1e-7).log()-magnitude.clamp(min=1e-7).log()).abs().mean()/LOG_RANGE
    return wav,consistency

def target_loss(wav,target,consistency):
    multi=sum(spectral_distance(wav,target,k) for k in (256,512,1024))/3
    n=320;usable=(wav.shape[-1]//n)*n
    if usable<n:raise ValueError("Insufficient native waveform")
    a=(wav[:,:usable].reshape(len(wav),-1,n).square().mean(-1)+1e-8).sqrt()
    b=(target[:,:usable].reshape(len(target),-1,n).square().mean(-1)+1e-8).sqrt()
    env=(a.log()-b.log()).abs().mean()/LOG_RANGE
    clipping=(wav.abs()-.98).clamp(min=0).square().mean()
    return multi+.25*consistency+.2*env+.2*clipping,(multi,consistency,env)

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("old","phrase","plan","listener","challenge_en","challenge_es","en_v2","es_v2","en_v5","es_v5","resume","out","exportout"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=V5VoiceData(Corpus(a.old),CompleteCorpus(a.phrase,a.plan),a.en_v2,a.es_v2,a.listener,a.challenge_en,a.challenge_es,a.en_v5,a.es_v5)
    vm=json.loads((a.resume/"manifest.json").read_text(encoding="utf8"))
    pins={"acoustic.pt":ACOUSTIC,"sentence-checkpoint.pt":SENTENCE,"phase.pt":PHASE,"phase-checkpoint.pt":PHASE_OPT,"vocoder.pt":VOCODER}
    for k,v in pins.items():
        if sha(a.resume/k)!=v:raise ValueError("Changed exact retained voice "+k)
    if vm["tokens"]!=c.tokens or vm["v5ManifestSha256"]!=PIN or vm["acousticSha256"]!=ACOUSTIC or vm["phaseSha256"]!=PHASE or vm["sentenceCheckpointSha256"]!=SENTENCE or vm["vocoderSha256"]!=VOCODER:raise ValueError("Changed retained voice manifest")
    acoustic=CorpusResidualVoice(len(c.tokens));vocoder=SpectralVocoder();phase=NeuralPhase()
    for m,n in ((acoustic,"acoustic.pt"),(vocoder,"vocoder.pt"),(phase,"phase.pt")):m.load_state_dict(torch.load(a.resume/n,map_location="cpu",weights_only=True),strict=True);m.eval()
    acoustic.requires_grad_(False);vocoder.requires_grad_(False)
    pc=torch.load(a.resume/"phase-checkpoint.pt",map_location="cpu",weights_only=True)
    if pc["synthetic"] is not True or pc["step"]!=192 or set(pc["phase"])!=set(phase.state_dict()) or any(not torch.equal(t,phase.state_dict()[k]) for k,t in pc["phase"].items()):raise ValueError("Changed exact phase optimizer model")
    opt=torch.optim.AdamW(phase.parameters(),lr=.0001);opt.load_state_dict(pc["optimizer"])
    for g in opt.param_groups:g["lr"]=.00010
    torch.set_rng_state(pc["rng"]);teacher=copy.deepcopy(phase).eval();teacher.requires_grad_(False)
    a.out.mkdir(parents=True,exist_ok=False);a.exportout.mkdir(parents=True,exist_ok=False)
    pool=c.nativeTrain["es"]
    if len(pool)!=250:raise ValueError("Changed exact Spanish train inventory")
    rng=np.random.default_rng(SEED);deck=[];seen=set();losses=[];start=time.perf_counter()
    train_plan=[{"nativeSha256":c.native[k][1]["nativeSha256"],"phrase":c.native[k][1]["phrase"],"phones":c.native[k][1]["phones"],"voice":c.native[k][1]["voice"]} for k in pool]
    (a.out/"train-plan.json").write_text(json.dumps(train_plan,ensure_ascii=False,indent=2),encoding="utf8")
    def save(step):
        path=a.out/"phase-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"diagnosticOnly":True,"canExecute":False,"phase":phase.state_dict(),"optimizer":opt.state_dict(),"step":step,"parentPhaseSha256":PHASE,"parentOptimizerSha256":PHASE_OPT,"acousticSha256":ACOUSTIC,"vocoderSha256":VOCODER,"rng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":deck,"seen":sorted(seen)},tmp);tmp.replace(path)
    for step in range(STEPS):
        if not deck:deck=[pool[int(i)] for i in rng.permutation(len(pool))]
        k=deck.pop();seen.add(k);r,x=c.native_audio(k);mm,ll=spec(x);n=len(mm)
        phones=torch.tensor([r["phones"]]);lengths=torch.tensor([len(r["phones"])]);lang=torch.tensor([1]);positions=torch.linspace(0,1,n)[None]
        with torch.no_grad():
            mel,d=acoustic(phones,lengths,lang,positions);linear=vocoder(mel)
            if step%4==0:mel=torch.from_numpy(mm.copy())[None];linear=torch.from_numpy(ll.copy())[None]
            tlen=(n-1)*HOP;target=torch.from_numpy(np.pad(x[:tlen],(0,max(0,tlen-len(x)))).astype(np.float32))[None]
            old,oc=iterative(mel,linear,teacher);oldloss,_=target_loss(old,target,oc)
        phase.train();wave,cons=iterative(mel,linear,phase);base,parts=target_loss(wave,target,cons)
        # Retain sample-specific reconstruction quality, without held tuning.
        loss=base+.35*(base-oldloss.detach()).clamp(min=0)
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite iterative phase learning")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(phase.parameters(),5.,error_if_nonfinite=True);opt.step()
        losses.append([float(loss.detach()),float(oldloss.detach()),*[float(t.detach()) for t in parts]])
        if (step+1)%64==0:
            save(step+1);print("OA_V12_PHASE_STEP "+json.dumps({"step":step+1,"distinctRows":len(seen),"losses":np.mean(losses,0).tolist()}),flush=True);losses=[]
    if set(pool)!=seen or all(torch.equal(t,phase.state_dict()[k]) for k,t in teacher.state_dict().items()) or any(p.grad is not None for m in (acoustic,vocoder,teacher) for p in m.parameters()):raise ValueError("Incomplete phase learning or changed frozen voice")
    for k,v in pins.items():
        if sha(a.resume/k)!=v:raise ValueError("Modified retained artifact")
    save(STEPS);phase.eval();torch.save(phase.state_dict(),a.out/"spanish-phase.pt")
    mel=torch.zeros(1,64,MELS);lin=torch.zeros(1,64,BINS)
    torch.onnx.export(phase,(mel,lin),str(a.exportout/"spanish-phase.onnx"),input_names=["mel","linear"],output_names=["phase"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"},"phase":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    report={"synthetic":True,"diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"schema":"oa-spanish-iterative-phase-v1","optimizedLanguage":"es","steps":STEPS,"priorSteps":pc["step"],"parentPhaseSha256":PHASE,"parentOptimizerSha256":PHASE_OPT,"acousticSha256":ACOUSTIC,"vocoderSha256":VOCODER,"phaseSha256":sha(a.out/"spanish-phase.pt"),"checkpointSha256":sha(a.out/"phase-checkpoint.pt"),"spanishPhaseOnnxSha256":sha(a.exportout/"spanish-phase.onnx"),"baseAcousticOnnxSha256":vm["acousticOnnxSha256"],"baseVocoderOnnxSha256":vm["vocoderOnnxSha256"],"basePhaseOnnxSha256":vm["phaseOnnxSha256"],"trainPlanSha256":sha(a.out/"train-plan.json"),"distinctRows":len(seen),"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Separate Spanish phase only; exact prior optimizer and frozen V9 acoustic/vocoder. Four differentiable reconstruction iterations, mixed predicted/native spectral conditioning and native multiscale waveform/energy losses. English uses original phase unchanged; no runtime promotion or independent human intelligibility."}
    for root in (a.out,a.exportout):(root/"manifest.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_V12_PHASE_TRAIN "+json.dumps(report),flush=True)
if __name__=="__main__":main()
