"""Preserve exact v3 voice and optimizer; balance earlier/new timing and refine waveform phase on predicted spectra."""
import argparse,json,time
from pathlib import Path
from shutil import copyfile
from oa_voice_sentence_train import SentenceAcoustic,phone_contrast
from oa_voice_quality_train import NeuralPhase,waveform_from_phase,spectral_distance
from oa_voice_math import HOP,FFT,WIN,SCALE,LOG_RANGE
from oa_voice_detail_train import torch,nn,np,sha,WIDTH,MELS,BINS,count
from oa_voice_v2_data import ExpandedVoiceData,PIN,VOICE
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_own_voice_train import SpectralVocoder
SEED=20261263
STEPS=768
PHASE_STEPS=192
DURATION_STEPS=256
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","detail","detail_export","earlier","phase_source","en_v2","es_v2","out","exportout"):p.add_argument("--"+n,type=Path,required=True)
    args=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=ExpandedVoiceData(Corpus(args.old),CompleteCorpus(args.phrase,args.plan),args.en_v2,args.es_v2)
    read=lambda root:json.loads((root/"manifest.json").read_text(encoding="utf8"))
    s=read(args.detail);e=read(args.detail_export)
    expected="75b755795aa4c86ab935e1469959456febcb578dd47f3ee0a599d88b2fb84dae"
    if s["sentenceCheckpointSha256"]!=expected or sha(args.detail/"sentence-checkpoint.pt")!=expected or s["acousticSha256"]!="f2b8936b05656fb66bfe16663e9b8e870ad519704cc0eceab841cd12f87558ce" or s["vocoderSha256"]!="ae7ef03d63254ba36a4a969c8ddd792569218d2857b7796d2f3150eb706a1b78" or s["tokens"]!=c.tokens or s["phraseSha256"]!=c.new.sha or s["corpusSha256"]!=c.old.sha:raise ValueError("Changed voice lineage")
    a=SentenceAcoustic(len(c.tokens));v=SpectralVocoder()
    saved=torch.load(args.detail/"sentence-checkpoint.pt",map_location="cpu",weights_only=True)
    for name,model,key in (("acoustic",a,"model"),("vocoder",v,"vocoder")):
        if sha(args.detail/(name+".pt"))!=s[name+"Sha256"]:raise ValueError("Changed saved voice weights")
        weights=torch.load(args.detail/(name+".pt"),map_location="cpu",weights_only=True)
        if set(weights)!=set(saved[key]) or any(not torch.equal(x,saved[key][k]) for k,x in weights.items()):raise ValueError("Changed saved optimizer lineage")
        model.load_state_dict(weights,strict=True)
    if saved.get("synthetic") is not True or saved.get("step")!=768 or e["acousticSha256"]!=s["acousticSha256"] or e["vocoderSha256"]!=s["vocoderSha256"]:raise ValueError("Changed completed sentence checkpoint")
    teacher=SentenceAcoustic(len(c.tokens)).eval();teacher.load_state_dict(a.state_dict(),strict=True)
    for p in teacher.parameters():p.requires_grad_(False)
    earlier=SentenceAcoustic(len(c.tokens)).eval()
    if sha(args.earlier/"acoustic.pt")!="6daf493162e3aceeda504afe8e76932358e20729e13290beabe7986f01a80f2e":raise ValueError("Changed earlier timing teacher")
    earlier.load_state_dict(torch.load(args.earlier/"acoustic.pt",map_location="cpu",weights_only=True),strict=True)
    for p in earlier.parameters():p.requires_grad_(False)
    original=[param for name,param in a.named_parameters() if not name.startswith(("duration_rate.","blend."))]
    opt=torch.optim.AdamW([*original,*v.parameters()],lr=.00015)
    opt.add_param_group({"params":a.blend.parameters(),"lr":.001})
    opt.add_param_group({"params":a.duration_rate.parameters(),"lr":.00006})
    opt.load_state_dict(saved["optimizer"])
    def set_phase(duration):
        for name,p in a.named_parameters():
            p.requires_grad_(name.startswith(("duration.","duration_rate.","blend.")) if duration else name.startswith(("project.","dec.","mel.","token_duration.")))
        for p in v.parameters():p.requires_grad_(not duration)
        opt.param_groups[0]["lr"]=.00010 if duration else .00007
        opt.param_groups[1]["lr"]=.00018 if duration else 0.
        opt.param_groups[2]["lr"]=.00010 if duration else 0.
    set_phase(True)
    args.out.mkdir(parents=True,exist_ok=False)
    (args.out/"sentence-training-plan.json").write_text(json.dumps({lang:[{k:c.qrecord(loc)[k] for k in ("lang","voice","phrase","phones","nativeSha256")} for loc in pool] for lang,pool in c.qtrain.items()},ensure_ascii=False,indent=2),encoding="utf8")
    (args.out/"v2-voice-plan.json").write_text(json.dumps({lang:[{k:c.v2rows[loc][1][k] for k in ("lang","voice","phrase","phones","nativeSha256")} for loc in pool] for lang,pool in c.v2train.items()},ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_V4_VOICE_DATA "+json.dumps({"selectedVoices":VOICE,"newTrain":{k:len(v) for k,v in c.v2train.items()},"newHeld":{":".join(k):len(v) for k,v in c.v2dev.items()},"excluded":c.excluded}),flush=True)
    print("OA_V4_VOICE_START "+json.dumps({"newNativeTrainingRows":{k:len(v) for k,v in c.qtrain.items()},"newHeld":{":".join(k):len(v) for k,v in c.qdev.items()},"steps":STEPS}),flush=True)
    start=time.perf_counter();last=[]
    def checkpoint(step):
        path=args.out/"sentence-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"model":a.state_dict(),"vocoder":v.state_dict(),"optimizer":opt.state_dict(),"step":step,"initialAcousticSha256":s["acousticSha256"],"initialCheckpointSha256":expected,"v2ManifestSha256":PIN,"v2Decks":c.v2decks,"rng":torch.get_rng_state()},tmp)
        tmp.replace(path)
    for step in range(STEPS):
        if step==DURATION_STEPS:set_phase(False)
        p,n,lang,pos,nf,m,l,new=c.batch(step+2048)
        pred,d,alignment,valid_tokens=a.detailed(p,n,lang,pos)
        if step<DURATION_STEPS:
            # Only timing heads train, so spectral generation is unchanged.
            # Real target durations, plus training-only earlier Spanish/v2
            # English replay, prevent another broad shared-rate shift.
            with torch.no_grad():
                _,old_d=teacher(p,n,lang,pos);_,earlier_d=earlier(p,n,lang,pos)
                anchor=torch.where(new,old_d,earlier_d)
            log_error=nn.functional.smooth_l1_loss(d,nf.float().log(),reduction="none")
            relative=nn.functional.smooth_l1_loss(d.exp()/nf.float(),torch.ones_like(d),reduction="none")
            absolute=nn.functional.smooth_l1_loss(d.exp()/100,nf.float()/100,reduction="none")
            errors=log_error+.6*relative+.35*absolute
            balanced=torch.stack([errors[(lang==k)&(new==j)].mean() for k in (0,1) for j in (False,True)]).mean()
            replay=nn.functional.smooth_l1_loss(d,anchor)
            loss=balanced+.6*replay
            if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite duration repair")
            opt.zero_grad(set_to_none=True);loss.backward()
            nn.utils.clip_grad_norm_(a.parameters(),5.,error_if_nonfinite=True);opt.step()
            if (step+1)%64==0:print("OA_VOICE_TIMING_STEP "+json.dumps({"step":step+1,"loss":float(loss.detach()),"relative":float(relative.mean())}),flush=True)
            if (step+1)%128==0:checkpoint(step+1)
            continue
        sp=v(m);end=v(pred)
        mask=(torch.arange(m.shape[1])[None,:]<nf[:,None])[:,:,None]
        def mae(x,y,mask):return ((x-y).abs()*mask).sum()/(mask.sum().clamp(min=1)*x.shape[-1])
        ml=mae(pred,m,mask);sl=mae(sp,l,mask);joint=mae(end,l,mask)
        dl=nn.functional.smooth_l1_loss(d,nf.float().log())+.25*nn.functional.smooth_l1_loss(d.exp()/100,nf.float()/100)
        # Explicit time and frequency contrast at multiple scales. Penalize
        # smoothing away local formant transitions; weak alignment, no
        # assertion of actual measured phoneme timing.
        td=pred.sum()*0
        for lag in (1,3,7):
            valid=mask[:,lag:]&mask[:,:-lag]
            td+=mae(pred[:,lag:]-pred[:,:-lag],m[:,lag:]-m[:,:-lag],valid)/3
        fd=mae(pred[:,:,2:]-pred[:,:,:-2],m[:,:,2:]-m[:,:,:-2],mask)
        # Emphasize local above-background spectral peaks rather than
        # increasing average volume or sharpening all noise.
        bg=lambda x:nn.functional.avg_pool1d(x.transpose(1,2),9,stride=1,padding=4,count_include_pad=False).transpose(1,2)
        peak=mae((pred-bg(pred)).relu(),(m-bg(m)).relu(),mask)
        aligned,contrast=phone_contrast(pred,m,alignment,mask,p,valid_tokens)
        with torch.no_grad():
            current_m,_=teacher(p,n,lang,pos);earlier_m,_=earlier(p,n,lang,pos)
            replay_m=torch.where(new[:,None,None],current_m,earlier_m)
        replay=mae(pred,replay_m,mask)
        # Per-frame relative spectral shape and second temporal differences
        # emphasize phonetic transitions without increasing output loudness.
        shape=mae(pred-pred.mean(-1,keepdim=True),m-m.mean(-1,keepdim=True),mask)
        curvature=mae(pred[:,2:]-2*pred[:,1:-1]+pred[:,:-2],m[:,2:]-2*m[:,1:-1]+m[:,:-2],mask[:,2:]&mask[:,1:-1]&mask[:,:-2])
        loss=ml+sl+.65*joint+.45*td+.2*fd+.35*peak+.25*aligned+.25*contrast+.35*shape+.2*curvature+.45*replay
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite voice objective")
        opt.zero_grad(set_to_none=True);loss.backward()
        nn.utils.clip_grad_norm_([*a.parameters(),*v.parameters()],5.,error_if_nonfinite=True);opt.step()
        last.append([float(z.detach()) for z in (loss,ml,sl,joint,td,fd,peak,aligned,contrast,shape,curvature,replay)])
        if (step+1)%128==0:print("OA_V4_VOICE_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist()}),flush=True);last=[]
        if (step+1)%128==0:checkpoint(step+1)
    if len(c.v2seen)!=sum(len(v) for v in c.v2train.values()):raise ValueError("Not every new target sampled")
    a.eval();v.eval();args.exportout.mkdir(parents=True,exist_ok=False)
    for name,model in (("acoustic",a),("vocoder",v)):torch.save(model.state_dict(),args.out/(name+".pt"))
    checkpoint(STEPS)
    # Resume the exact phase model and optimizer retained in the quality run.
    # Train on generated acoustic+vocoder conditions, with true target
    # spectra mixed in; no native phase or reference timing at inference.
    if sha(args.detail/"phase.pt")!=s["phaseSha256"] or sha(args.phase_source/"checkpoint.pt")!="4d6b4533ffd4fa2f8a0f5322065161b2682ab1ca0a0c2ddd5f52992c9950139c":raise ValueError("Changed phase lineage")
    phase=NeuralPhase();phase_state=torch.load(args.phase_source/"checkpoint.pt",map_location="cpu",weights_only=True)
    phase.load_state_dict(torch.load(args.detail/"phase.pt",map_location="cpu",weights_only=True),strict=True)
    if phase_state.get("stage")!="wave_phase" or phase_state.get("step")!=256 or any(not torch.equal(t,phase_state["wavePhase"][k]) for k,t in phase.state_dict().items()):raise ValueError("Changed phase optimizer state")
    phaseopt=torch.optim.AdamW(phase.parameters(),lr=.00012);phaseopt.load_state_dict(phase_state["optimizer"])
    for group in phaseopt.param_groups:group["lr"]=.00012
    def save_phase(step):
        path=args.out/"phase-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"phase":phase.state_dict(),"optimizer":phaseopt.state_dict(),"step":step,"initialCheckpointSha256":"4d6b4533ffd4fa2f8a0f5322065161b2682ab1ca0a0c2ddd5f52992c9950139c","initialPhaseSha256":s["phaseSha256"],"acousticSha256":sha(args.out/"acoustic.pt"),"vocoderSha256":sha(args.out/"vocoder.pt"),"rng":torch.get_rng_state()},tmp);tmp.replace(path)
    phase_seen=set();metrics=[]
    for step in range(PHASE_STEPS):
        rng=np.random.default_rng(SEED+50000+step);lang=("en","es")[step%2]
        if step%4<2:
            pool=c.v2train[lang];loc=pool[int(rng.integers(len(pool)))];r,native=c.v2native(loc);_,m,l=c.v2example(loc);phase_seen.add(("v2",loc))
        else:
            pool=c.qtrain[lang];loc=pool[int(rng.integers(len(pool)))];r,native=c.qnative(loc);_,m,l=c.qexample(loc);phase_seen.add(("original",loc))
        m=torch.from_numpy(m.copy())[None];l=torch.from_numpy(l.copy())[None]
        p=torch.tensor([r["phones"]]);n=torch.tensor([len(r["phones"])]);ll=torch.tensor([0 if lang=="en" else 1]);pos=torch.linspace(0,1,l.shape[1])[None]
        ns=(l.shape[1]-1)*HOP
        target=torch.from_numpy(np.pad(native[:ns],(0,max(0,ns-len(native)))).astype(np.float32))[None]
        with torch.no_grad():
            generated,_=a(p,n,ll,pos)
            cond_m=generated if step%3!=0 else m
            cond_l=v(cond_m) if step%5!=0 else l
        ph=phase(cond_m,cond_l);x=waveform_from_phase(cond_l,ph)
        win=torch.from_numpy(WIN)
        mag=torch.stft(x,n_fft=FFT,hop_length=HOP,win_length=FFT,window=win,center=True,return_complex=True).abs().transpose(1,2)
        want=torch.exp((cond_l.clamp(0,1)-1)*LOG_RANGE)*SCALE
        consistency=(torch.log(mag.clamp(min=1e-7))-torch.log(want.clamp(min=1e-7))).abs().mean()/LOG_RANGE
        dist=sum(spectral_distance(x,target,k) for k in (256,512,1024))/3
        # Preserve energy envelope in addition to multi-resolution spectra.
        envelope=lambda y:nn.functional.avg_pool1d(y.square()[:,None],160,stride=80).clamp(min=1e-8).sqrt().log()
        env=(envelope(x)-envelope(target)).abs().mean()/LOG_RANGE
        loss=dist+.65*consistency+.2*env
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite phase continuation")
        phaseopt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(phase.parameters(),5.,error_if_nonfinite=True);phaseopt.step()
        metrics.append([float(y.detach()) for y in (loss,dist,consistency,env)])
        if (step+1)%32==0:print("OA_V4_PHASE_STEP "+json.dumps({"step":step+1,"loss":np.mean(metrics,0).tolist(),"distinctTargets":len(phase_seen)}),flush=True);metrics=[]
        if (step+1)%64==0:save_phase(step+1)
    phase.eval();torch.save(phase.state_dict(),args.out/"phase.pt")
    torch.onnx.export(phase,(torch.zeros(1,60,MELS),torch.zeros(1,60,BINS)),str(args.exportout/"phase.onnx"),input_names=["mel","linear"],output_names=["phase"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"},"phase":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(a,(phones,n,lang,pos),str(args.exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    torch.onnx.export(v,(torch.zeros(1,60,MELS),),str(args.exportout/"vocoder.onnx"),input_names=["mel"],output_names=["linear"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    manifest={**s,"durationArchitecture":"sentence-alignment-shared-bilingual-v1","sentenceSteps":STEPS,"priorSentenceSteps":768,"phaseContinuationSteps":PHASE_STEPS,"phaseDistinctTrainingTargets":len(phase_seen),"phaseCheckpointSha256":sha(args.out/"phase-checkpoint.pt"),"durationRepairSteps":DURATION_STEPS,"spectralDetailSteps":STEPS-DURATION_STEPS,"v2ManifestSha256":PIN,"v2TargetVoices":VOICE,"v2NativeTrainingRows":{k:len(v) for k,v in c.v2train.items()},"v2DistinctNativeRowsSampled":len(c.v2seen),"v2VoicePlanSha256":sha(args.out/"v2-voice-plan.json"),"newNativeTrainingRows":{k:len(v) for k,v in c.qtrain.items()},"distinctNewNativeRowsSampled":len(c.seen),"sentenceTrainingPlanSha256":sha(args.out/"sentence-training-plan.json"),"initialAcousticSha256":s["acousticSha256"],"sentenceCheckpointSha256":sha(args.out/"sentence-checkpoint.pt"),"acousticParameters":count(a),"vocoderParameters":count(v),"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Group-balanced timing and spectral replay on exact v3 weights/optimizer; separate phase continuation from exact retained phase optimizer, on generated and true spectral conditions. No human intelligibility acceptance. No human intelligibility or operational acceptance."}
    for name in ("acoustic","vocoder","phase"):
        manifest[name+"Sha256"]=sha(args.out/(name+".pt"))
        manifest[name+"OnnxSha256"]=sha(args.exportout/(name+".onnx"))
        manifest[name+"OnnxBytes"]=(args.exportout/(name+".onnx")).stat().st_size
    for root in (args.out,args.exportout):(root/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_V4_VOICE_TRAIN "+json.dumps({k:v for k,v in manifest.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
