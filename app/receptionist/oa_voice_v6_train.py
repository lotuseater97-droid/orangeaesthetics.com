"""Continue exact v5 voice with train-only duration teacher selection and native span contrast."""
import argparse,json,time
from pathlib import Path
from shutil import copyfile
from oa_voice_sentence_train import SentenceAcoustic,phone_contrast
from oa_voice_quality_train import NeuralPhase,waveform_from_phase,spectral_distance
from oa_voice_math import HOP,FFT,WIN,SCALE,LOG_RANGE
from oa_voice_detail_train import torch,nn,np,sha,WIDTH,MELS,BINS,count
from oa_voice_v2_data import PIN,VOICE
from oa_voice_v5_alignment import AlignedVoiceData,weak_alignment_loss, PIN as ALIGNMENT_PIN
from oa_voice_v6_objective import balanced_timing,native_span_contrast
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_own_voice_train import SpectralVocoder
SEED=20261273
STEPS=768
PHASE_STEPS=0
DURATION_STEPS=384
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","detail","detail_export","earlier","listener","challenge_en","challenge_es","en_v2","es_v2","out","exportout"):p.add_argument("--"+n,type=Path,required=True)
    args=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=AlignedVoiceData(Corpus(args.old),CompleteCorpus(args.phrase,args.plan),args.en_v2,args.es_v2,args.listener,args.challenge_en,args.challenge_es)
    read=lambda root:json.loads((root/"manifest.json").read_text(encoding="utf8"))
    s=read(args.detail);e=read(args.detail_export)
    expected="99c52f9390001010b69eec93c3580a601d9fc877e43f6e40a5f815db454b9f78"
    if s["sentenceCheckpointSha256"]!=expected or sha(args.detail/"sentence-checkpoint.pt")!=expected or s["acousticSha256"]!="a0fedbd006b74d94d55ba9e1637ee5fde4b0860e16797132b3bf9f7c9dbad044" or s["vocoderSha256"]!="e13be2154ed910fa9db3424756e757b48651003503d5694bd4faa021521a8703" or s["tokens"]!=c.tokens or s["phraseSha256"]!=c.new.sha or s["corpusSha256"]!=c.old.sha:raise ValueError("Changed voice lineage")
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
    if sha(args.earlier/"acoustic.pt")!="f2afba6e39718d80f02dcf7f1d3a9c9561a0e1ca24b0377b42b18d281890d86b":raise ValueError("Changed earlier timing teacher")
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
    print("OA_V6_VOICE_DATA "+json.dumps({"selectedVoices":VOICE,"newTrain":{k:len(v) for k,v in c.v2train.items()},"newHeld":{":".join(k):len(v) for k,v in c.v2dev.items()},"excluded":c.excluded}),flush=True)
    print("OA_V6_VOICE_START "+json.dumps({"newNativeTrainingRows":{k:len(v) for k,v in c.qtrain.items()},"newHeld":{":".join(k):len(v) for k,v in c.qdev.items()},"steps":STEPS}),flush=True)
    start=time.perf_counter();last=[];teacherCounts=[0,0];timingGroups=[]
    def checkpoint(step):
        path=args.out/"sentence-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"model":a.state_dict(),"vocoder":v.state_dict(),"optimizer":opt.state_dict(),"step":step,"initialAcousticSha256":s["acousticSha256"],"initialCheckpointSha256":expected,"v2ManifestSha256":PIN,"v2Decks":c.v2decks,"rng":torch.get_rng_state()},tmp)
        tmp.replace(path)
    for step in range(STEPS):
        if step==DURATION_STEPS:set_phase(False)
        p,n,lang,pos,nf,m,l,groups,idx,confidence=c.batch(step+3840)
        new=groups==0
        pred,d,alignment,valid_tokens=a.detailed(p,n,lang,pos)
        if step<DURATION_STEPS:
            # Only timing heads train, so spectral generation is unchanged.
            # Real target durations, plus training-only earlier Spanish/v2
            # English replay, prevent another broad shared-rate shift.
            with torch.no_grad():
                _,old_d=teacher(p,n,lang,pos);_,earlier_d=earlier(p,n,lang,pos)
                # Pick the closer retained teacher on this native TRAIN row only.
                use_old=(old_d.exp()-nf).abs()<=(earlier_d.exp()-nf).abs()
                anchor=torch.where(use_old,old_d,earlier_d)
                teacherCounts[0]+=int(use_old.sum());teacherCounts[1]+=int((~use_old).sum())
            log_error=nn.functional.smooth_l1_loss(d,nf.float().log(),reduction="none")
            relative=nn.functional.smooth_l1_loss(d.exp()/nf.float(),torch.ones_like(d),reduction="none")
            absolute=nn.functional.smooth_l1_loss(d.exp()/100,nf.float()/100,reduction="none")
            errors=log_error+.6*relative+.35*absolute
            balanced,means=balanced_timing(errors,lang,groups)
            timingGroups.append(means.tolist())
            replay=nn.functional.smooth_l1_loss(d,anchor)
            loss=balanced+.65*replay
            if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite duration repair")
            opt.zero_grad(set_to_none=True);loss.backward()
            nn.utils.clip_grad_norm_(a.parameters(),5.,error_if_nonfinite=True);opt.step()
            if (step+1)%64==0:print("OA_V6_VOICE_TIMING_STEP "+json.dumps({"step":step+1,"loss":float(loss.detach()),"relative":float(relative.mean()),"groupLosses":np.mean(timingGroups,0).tolist(),"teacherChoices":teacherCounts}),flush=True);timingGroups=[]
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
            replay_m=current_m
        replay=mae(pred,replay_m,mask)
        # Per-frame relative spectral shape and second temporal differences
        # emphasize phonetic transitions without increasing output loudness.
        shape=mae(pred-pred.mean(-1,keepdim=True),m-m.mean(-1,keepdim=True),mask)
        curvature=mae(pred[:,2:]-2*pred[:,1:-1]+pred[:,:-2],m[:,2:]-2*m[:,1:-1]+m[:,:-2],mask[:,2:]&mask[:,1:-1]&mask[:,:-2])
        weak=weak_alignment_loss(alignment,idx,confidence)
        native,neighbor=native_span_contrast(pred,m,idx,confidence,p,valid_tokens)
        loss=ml+sl+.65*joint+.45*td+.2*fd+.35*peak+.20*aligned+.20*contrast+.35*shape+.2*curvature+.65*replay+.16*weak+.40*native+.35*neighbor
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite voice objective")
        opt.zero_grad(set_to_none=True);loss.backward()
        nn.utils.clip_grad_norm_([*a.parameters(),*v.parameters()],5.,error_if_nonfinite=True);opt.step()
        last.append([float(z.detach()) for z in (loss,ml,sl,joint,td,fd,peak,aligned,contrast,shape,curvature,replay,weak,native,neighbor)])
        if (step+1)%128==0:print("OA_V6_VOICE_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist()}),flush=True);last=[]
        if (step+1)%128==0:checkpoint(step+1)
    if len(c.v2seen)!=sum(len(v) for v in c.v2train.values()):raise ValueError("Not every new target sampled")
    a.eval();v.eval();args.exportout.mkdir(parents=True,exist_ok=False)
    for name,model in (("acoustic",a),("vocoder",v)):torch.save(model.state_dict(),args.out/(name+".pt"))
    checkpoint(STEPS)
    if sha(args.detail/"phase.pt")!=s["phaseSha256"] or sha(args.detail_export/"phase.onnx")!=s["phaseOnnxSha256"] or sha(args.detail/"phase-checkpoint.pt")!="97c2ddf629c8b58e9341e34de2605b8ae0b93dcf007698fca5023a512f51cb2d":raise ValueError("Changed exact retained phase")
    copyfile(args.detail/"phase.pt",args.out/"phase.pt");copyfile(args.detail/"phase-checkpoint.pt",args.out/"phase-checkpoint.pt");copyfile(args.detail_export/"phase.onnx",args.exportout/"phase.onnx")
    if c.alignStats["weightedFrames"]==0:raise ValueError("No usable weak alignment targets")
    (args.out/"weak-alignment-evidence.json").write_text(json.dumps({"synthetic":True,"listenerSha256":ALIGNMENT_PIN,"stats":c.alignStats,"trainingOnly":True}),encoding="utf8")
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(a,(phones,n,lang,pos),str(args.exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    torch.onnx.export(v,(torch.zeros(1,60,MELS),),str(args.exportout/"vocoder.onnx"),input_names=["mel"],output_names=["linear"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    manifest={**s,"durationArchitecture":"sentence-alignment-shared-bilingual-v1","sentenceSteps":STEPS,"priorSentenceSteps":768,"phaseContinuationSteps":0,"phaseDistinctTrainingTargets":0,"weakAlignmentListenerSha256":ALIGNMENT_PIN,"weakAlignmentStats":c.alignStats,"phaseCheckpointSha256":sha(args.out/"phase-checkpoint.pt"),"durationTeacherChoices":teacherCounts,"durationRepairSteps":DURATION_STEPS,"spectralDetailSteps":STEPS-DURATION_STEPS,"v2ManifestSha256":PIN,"v2TargetVoices":VOICE,"v2NativeTrainingRows":{k:len(v) for k,v in c.v2train.items()},"v2DistinctNativeRowsSampled":len(c.v2seen),"v2VoicePlanSha256":sha(args.out/"v2-voice-plan.json"),"newNativeTrainingRows":{k:len(v) for k,v in c.qtrain.items()},"distinctNewNativeRowsSampled":len(c.seen),"sentenceTrainingPlanSha256":sha(args.out/"sentence-training-plan.json"),"initialAcousticSha256":s["acousticSha256"],"sentenceCheckpointSha256":sha(args.out/"sentence-checkpoint.pt"),"acousticParameters":count(a),"vocoderParameters":count(v),"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Exact v5 acoustic optimizer; train-only v4/v5 closer-teacher duration selection and worst-group weighted timing; native weak CTC span contrast and v5 spectral replay; retained v4 phase weights and optimizer unchanged. No human intelligibility acceptance. No human intelligibility or operational acceptance."}
    for name in ("acoustic","vocoder","phase"):
        manifest[name+"Sha256"]=sha(args.out/(name+".pt"))
        manifest[name+"OnnxSha256"]=sha(args.exportout/(name+".onnx"))
        manifest[name+"OnnxBytes"]=(args.exportout/(name+".onnx")).stat().st_size
    for root in (args.out,args.exportout):(root/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_V6_VOICE_TRAIN "+json.dumps({k:v for k,v in manifest.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
