"""Spanish V24: fixed-size V22 continuation with measured nonlinear train-only update acceptance."""
import argparse,json,time,copy
from pathlib import Path
from shutil import copyfile
from oa_voice_v8_data import V5VoiceData,VOICE,PIN
from oa_voice_v8_model import CorpusResidualVoice,EnglishResidualVoice
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_own_voice_train import SpectralVocoder
from oa_voice_detail_train import torch,nn,np,sha,count
from oa_voice_v11_objective import objective,spanish_spectral_parameter,wave_objective,NeuralPhase
from oa_voice_math import spec,HOP
from oa_voice_v22_objective import native_phone_feedback
from oa_voice_v17_objective import dynamics
from oa_voice_v19_objective import spectral_detail
from oa_voice_v23_step import step as projected_step
from oa_voice_v24_guard import guarded_step
from oa_context_listener_eval import load as load_listener
STEPS=512
DURATION=0
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("old","phrase","plan","detail","detail_export","listener","phone_teacher","challenge_en","challenge_es","en_v2","es_v2","en_v5","es_v5","resume","out","exportout"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(20261285)
    c=V5VoiceData(Corpus(a.old),CompleteCorpus(a.phrase,a.plan),a.en_v2,a.es_v2,a.listener,a.challenge_en,a.challenge_es,a.en_v5,a.es_v5)
    recognizer,rm=load_listener(a.phone_teacher)
    if rm["weightsSha256"]!="7f9eebfc05a4cc34a182363dd10e9c3a3bdf1e432d27495d71e0324d1b5d65ba" or sha(a.phone_teacher/"checkpoint.pt")!="43a13c3d2e5ca53331f4e9e1acdf1c034bc11b819f7834e17007a25644b48038" or rm["tokens"]!=c.tokens:raise ValueError("Changed exact independent own phone teacher")
    recognizer.eval();recognizer.requires_grad_(False)
    m=json.loads((a.detail/"manifest.json").read_text(encoding="utf8"))
    w="d4323658b5ae5f8586696b5831450543849b5913c3f325c12d912988ea01b9dd";chk="dd554e7f9fce97f1d395de880809d7850ca127f107aaa22a2488d2a3129bb40e"
    if m["acousticSha256"]!=w or m["sentenceCheckpointSha256"]!=chk or sha(a.detail/"acoustic.pt")!=w or sha(a.detail/"sentence-checkpoint.pt")!=chk or m["tokens"]!=c.tokens:raise ValueError("Changed exact voice checkpoint")
    saved=torch.load(a.detail/"sentence-checkpoint.pt",map_location="cpu",weights_only=True)
    old=torch.load(a.detail/"acoustic.pt",map_location="cpu",weights_only=True)
    if set(old)!=set(saved["model"]) or any(not torch.equal(x,saved["model"][k]) for k,x in old.items()):raise ValueError("Changed optimizer model identity")
    net=CorpusResidualVoice(len(c.tokens));v=SpectralVocoder()
    missing,extra=net.load_state_dict(old,strict=False)
    if extra or set(missing)!={k for k in net.state_dict() if k.startswith("v5_")}:raise ValueError("Unexpected residual architecture")
    if sha(a.detail/"vocoder.pt")!=m["vocoderSha256"]:raise ValueError("Changed vocoder")
    v.load_state_dict(saved["vocoder"],strict=True)
    teacher=EnglishResidualVoice(len(c.tokens)).eval();teacher.load_state_dict(old,strict=True)
    for p in teacher.parameters():p.requires_grad_(False)
    for p in v.parameters():p.requires_grad_(False)
    original=[p for k,p in net.named_parameters() if not k.startswith(("duration_rate.","blend.","en_","v5_"))]
    opt=torch.optim.AdamW([*original,*v.parameters()],lr=.00015)
    opt.add_param_group({"params":net.blend.parameters(),"lr":.001})
    opt.add_param_group({"params":net.duration_rate.parameters(),"lr":.00006})
    opt.add_param_group({"params":net.en_duration.parameters(),"lr":.0003})
    opt.add_param_group({"params":[p for k,p in net.named_parameters() if k.startswith("en_") and not k.startswith("en_duration.")],"lr":.0002})
    opt.load_state_dict(saved["optimizer"])
    opt.add_param_group({"params":net.v5_duration.parameters(),"lr":.00025})
    opt.add_param_group({"params":[p for k,p in net.named_parameters() if k.startswith("v5_") and not k.startswith("v5_duration.")],"lr":.0002})
    vm=json.loads((a.resume/"manifest.json").read_text(encoding="utf8"))
    vw="57088d136e67d8440947016b8a7ff0d8e989db833dd71158679b88ee6eba78f8"
    vc="ca5b666af9e5d4f635b63e90c9aea0727915d1f04bc779286d980834ea64c179"
    if vm.get("acousticSha256")!=vw or vm.get("sentenceCheckpointSha256")!=vc or vm.get("sentenceSteps")!=512 or vm.get("v5ManifestSha256")!=PIN or vm.get("tokens")!=c.tokens or sha(a.resume/"acoustic.pt")!=vw or sha(a.resume/"sentence-checkpoint.pt")!=vc or sha(a.resume/"v5-native-plan.json")!="8a2b54d5f0d4374817cd19a60da660165fb05ca7df46af4907eaef2dc596010f":raise ValueError("Changed exact V22 voice lineage")
    vs=torch.load(a.resume/"sentence-checkpoint.pt",map_location="cpu",weights_only=True)
    vw_state=torch.load(a.resume/"acoustic.pt",map_location="cpu",weights_only=True)
    if vs["step"]!=512 or set(vw_state)!=set(vs["model"]) or any(not torch.equal(x,vs["model"][k]) for k,x in vw_state.items()):raise ValueError("V22 optimizer model changed")
    if any(not torch.equal(x,vs["vocoder"][k]) for k,x in v.state_dict().items()):raise ValueError("V22 frozen vocoder changed")
    net.load_state_dict(vw_state,strict=True);opt.load_state_dict(vs["optimizer"])
    previous=copy.deepcopy(net).eval();previous.requires_grad_(False)
    phase=NeuralPhase().eval()
    if sha(a.detail/"phase.pt")!=m["phaseSha256"] or sha(a.resume/"phase.pt")!=m["phaseSha256"]:raise ValueError("Changed frozen phase lineage")
    phase.load_state_dict(torch.load(a.resume/"phase.pt",map_location="cpu",weights_only=True),strict=True);phase.requires_grad_(False)
    phase_initial=copy.deepcopy(phase.state_dict())
    # Resume the retained sampler remainder, but count new distinct presentations separately.
    if set(vs["decks"])!={"en","es"} or any(len(set(d))!=len(d) or not set(d)<=set(c.nativeTrain[l]) for l,d in vs["decks"].items()):raise ValueError("Changed retained voice sampler decks")
    c.decks={l:list(d) for l,d in vs["decks"].items()};torch.set_rng_state(vs["rng"])
    for k,p in net.named_parameters():p.requires_grad_(spanish_spectral_parameter(k))
    for g in opt.param_groups:g["lr"]=0.
    opt.param_groups[6]["lr"]=.000015
    a.out.mkdir(parents=True,exist_ok=False)
    plan={"es":[{key:c.native[k][1][key] for key in ("lang","voice","phrase","phones","nativeSha256")} for k in c.nativeTrain["es"]]}
    (a.out/"v5-native-plan.json").write_text(json.dumps(plan,ensure_ascii=False,indent=2),encoding="utf8")
    def checkpoint(step):
        path=a.out/"sentence-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"step":step,"model":net.state_dict(),"vocoder":v.state_dict(),"optimizer":opt.state_dict(),"initialAcousticSha256":vw,"initialCheckpointSha256":vc,"v5ManifestSha256":PIN,"rng":torch.get_rng_state(),"decks":c.decks,"seen":sorted(c.nativeSeen & set(c.nativeTrain["es"])),"guardStats":guard_stats,"guardRows":guard_rows,"acceptedWaveRows":sorted(wave_accepted_seen)},tmp);tmp.replace(path)
    losses=[];start=time.perf_counter();waveStats={"batches":0,"spectralSum":0.,"consistencySum":0.,"envelopeSum":0.};wave_seen=set();phonetic={"presentations":0,"currentSum":0.,"priorSum":0.,"arCurrentSum":0.,"arPriorSum":0.,"historyTokens":0,"earlyStops":0,"occurrencePresentations":0,"occurrenceLossSum":0.,"priorOccurrenceLossSum":0.,"unusable":0,"nativeOccurrencePresentations":0,"nativeOccurrenceLossSum":0.,"parentNativeOccurrenceLossSum":0.};phonetic_seen=set()
    guard_stats={"accepted":0,"rejected":0,"pairedAccepted":0,"trials":0,"scaleSum":0.};guard_rows=[];wave_accepted_seen=set()
    wave_rng=np.random.default_rng(20262320);wave_deck=[];spectral_retention_sum=0.;dynamic_stats={"presentations":0,"lossSum":0.,"parentLossSum":0.};detail_stats={"presentations":0,"lossSum":0.,"parentLossSum":0.};gradient_stats={"pairedSteps":0,"projected":0,"nonzero":0,"rawSpectralDot":0.,"rawPhoneDot":0.,"actualSpectralDot":0.,"actualPhoneDot":0.,"roundingNorm":0.};params=[p for p in net.parameters() if p.requires_grad]
    for step in range(STEPS):
        phone_term=None
        p,n,lang,pos,nf,mel,lin,new=c.batch_v5(3840+step)
        keep=lang==1
        p,n,lang,pos,nf,mel,lin,new=(q[keep] for q in (p,n,lang,pos,nf,mel,lin,new))
        pred,d,_,_=net.detailed(p,n,lang,pos)
        with torch.no_grad():
            tm,td=teacher(p,n,lang,pos)
            pm,pd=previous(p,n,lang,pos)
        if not torch.equal(d,pd):raise ValueError("Spanish timing changed")
        mask=(torch.arange(mel.shape[1])[None,:]<nf[:,None])[:,:,None]
        linear=v(pred)
        loss=objective(pred,linear,mel,lin,mask,tm,pm,new)
        if step%2==0:
            # Distinct train-only native waveform presentations, no held data.
            pool=c.nativeTrain["es"]
            if not wave_deck:wave_deck=wave_rng.permutation(pool).tolist()
            k=wave_deck.pop();wave_seen.add(k)
            r,x=c.native_audio(k);mm,ll=spec(x);frames=len(mm)
            pp=torch.tensor([r["phones"]]);pn=torch.tensor([len(r["phones"])]);pl=torch.tensor([1]);positions=torch.linspace(0,1,frames)[None]
            pmel,pdur=net(pp,pn,pl,positions);plinear=v(pmel)
            target_len=(frames-1)*HOP
            target=torch.from_numpy(np.pad(x[:target_len],(0,max(0,target_len-len(x)))).astype(np.float32))[None]
            extra,stats=wave_objective(pmel,plinear,phase,target);loss=loss+.35*extra
            with torch.no_grad():oldmel,_=previous(pp,pn,pl,positions);oldlinear=v(oldmel)
            # Direct native-aligned spectral targets complement the waveform/CTC signals.
            native_mel=torch.from_numpy(mm)[None];native_linear=torch.from_numpy(ll)[None]
            current_mel=(pmel-native_mel).abs().mean();current_linear=(plinear-native_linear).abs().mean()
            prior_mel=(oldmel-native_mel).abs().mean();prior_linear=(oldlinear-native_linear).abs().mean()
            retention=(current_mel-prior_mel).clamp(min=0)+(current_linear-prior_linear).clamp(min=0)
            loss=loss+.55*current_mel+.35*current_linear+1.10*retention
            detail_loss,prior_detail=spectral_detail(pmel,plinear,native_mel,native_linear,oldmel,oldlinear)
            loss=loss+.25*detail_loss+.65*(detail_loss-prior_detail).clamp(min=0)
            detail_stats["presentations"]+=1;detail_stats["lossSum"]+=float(detail_loss.detach());detail_stats["parentLossSum"]+=float(prior_detail)
            spectral_retention_sum+=float(retention.detach())
            dynamic,parent_dynamic=dynamics(pmel,plinear,native_mel,native_linear,oldmel,oldlinear)
            loss=loss+.25*dynamic+.55*(dynamic-parent_dynamic).clamp(min=0)
            dynamic_stats["presentations"]+=1;dynamic_stats["lossSum"]+=float(dynamic.detach());dynamic_stats["parentLossSum"]+=float(parent_dynamic)
            feedback=native_phone_feedback(pmel,plinear,phase,recognizer,r["phones"],oldmel,oldlinear,target)
            if feedback is None:phonetic["unusable"]+=1
            else:
                term,current,prior,ar_current,ar_prior,tokens,early,occ,oldocc,matched,oldmatched=feedback;phone_term=.05*term
                phonetic["nativeOccurrencePresentations"]+=len(r["phones"]);phonetic["nativeOccurrenceLossSum"]+=matched;phonetic["parentNativeOccurrenceLossSum"]+=oldmatched
                phonetic["occurrencePresentations"]+=len(r["phones"]);phonetic["occurrenceLossSum"]+=occ;phonetic["priorOccurrenceLossSum"]+=oldocc
                phonetic["historyTokens"]+=tokens;phonetic["earlyStops"]+=early
                phonetic["arCurrentSum"]+=ar_current;phonetic["arPriorSum"]+=ar_prior
                phonetic["presentations"]+=1;phonetic["currentSum"]+=current;phonetic["priorSum"]+=prior;phonetic_seen.add(k)
            waveStats["batches"]+=1;waveStats["spectralSum"]+=stats["spectral"];waveStats["consistencySum"]+=stats["consistency"];waveStats["envelopeSum"]+=stats["envelope"]
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite Spanish voice objective")
        def proposal():
            opt.zero_grad(set_to_none=True)
            if phone_term is not None:return projected_step(loss,phone_term,params,opt)
            loss.backward();nn.utils.clip_grad_norm_(params,5.,error_if_nonfinite=True);opt.step();return {}
        def measure():
            was=net.training;net.eval()
            try:
                mel_now,_=net(p,n,lang,pos);linear_now=v(mel_now)
                def masked_mae(x,y):
                    w=mask.expand_as(x)
                    return ((x-y).abs()*w).sum()/w.sum()
                result=[masked_mae(mel_now,mel),masked_mae(linear_now,lin)]
                if step%2==0:
                    nm,_=net(pp,pn,pl,positions);nl=v(nm)
                    result.extend([(nm-native_mel).abs().mean(),(nl-native_linear).abs().mean()])
                    if phone_term is not None:
                        # Measure nonlinear phonetic objective on the very same
                        # original train target, never a held comparison.
                        f=native_phone_feedback(nm,nl,phase,recognizer,r["phones"],oldmel,oldlinear,target)
                        if f is None:raise ValueError("Changed valid train phone feedback")
                        result.append(.05*f[0])
                return result
            finally:net.train(was)
        update,checked=guarded_step(params,opt,proposal,measure)
        guard_stats["accepted"]+=checked["accepted"];guard_stats["rejected"]+=checked["rejected"];guard_stats["trials"]+=checked["trials"];guard_stats["scaleSum"]+=checked["scale"]
        if step%2==0 and checked["accepted"]:wave_accepted_seen.add(k)
        if phone_term is not None:
            guard_stats["pairedAccepted"]+=checked["accepted"];gradient_stats["pairedSteps"]+=1
            for key,val in update.items():gradient_stats[key]+=val
        guard_rows.append({"attempt":step+1,"paired":phone_term is not None,**checked})
        losses.append(float(loss.detach())+(float(phone_term.detach()) if phone_term is not None else 0.))
        if (step+1)%128==0:
            checkpoint(step+1);print("OA_V24_SPANISH_STEP "+json.dumps({"step":step+1,"loss":float(np.mean(losses)),"spanishNativeSeen":len(c.nativeSeen & set(c.nativeTrain["es"]))}),flush=True);losses=[]
    if c.nativeSeen & set(c.nativeTrain["es"])!=set(c.nativeTrain["es"]):raise ValueError("Incomplete Spanish native training coverage")
    if any(not torch.equal(net.state_dict()[k],x) for k,x in vw_state.items() if not spanish_spectral_parameter(k)) or any(not torch.equal(v.state_dict()[k],x) for k,x in vs["vocoder"].items()):raise ValueError("Frozen V22 weights changed")
    if all(torch.equal(net.state_dict()[k],x) for k,x in vw_state.items() if spanish_spectral_parameter(k)):raise ValueError("No Spanish learned parameter change")
    if wave_seen!=set(c.nativeTrain["es"]):raise ValueError("Incomplete waveform deck coverage")
    if guard_stats["accepted"]<64 or guard_stats["pairedAccepted"]<32 or guard_stats["accepted"]+guard_stats["rejected"]!=STEPS or not wave_accepted_seen or count(net)!=vm["acousticParameters"]:raise ValueError("Insufficient actual accepted same-capacity learning")
    if waveStats["batches"]!=STEPS//2 or any(p.grad is not None for p in phase.parameters()) or any(not torch.equal(v,phase.state_dict()[k]) for k,v in phase_initial.items()):raise ValueError("Incomplete waveform learning or changed phase")
    if gradient_stats["nonzero"]<=0 or gradient_stats["pairedSteps"]!=phonetic["presentations"] or detail_stats["presentations"]!=STEPS//2 or phonetic["nativeOccurrencePresentations"]<=0 or phonetic["occurrencePresentations"]<=0 or dynamic_stats["presentations"]!=STEPS//2 or phonetic["historyTokens"]<=0 or phonetic["presentations"]<128 or any(p.grad is not None for p in recognizer.parameters()) or sha(a.phone_teacher/"weights.pt")!=rm["weightsSha256"]:raise ValueError("Incomplete actual phone-feedback learning or teacher modified")
    net.eval();v.eval();a.exportout.mkdir(parents=True,exist_ok=False)
    torch.save(net.state_dict(),a.out/"acoustic.pt");checkpoint(STEPS)
    for name in ("vocoder","phase"):
        if sha(a.detail/(name+".pt"))!=m[name+"Sha256"] or sha(a.detail_export/(name+".onnx"))!=m[name+"OnnxSha256"]:raise ValueError("Changed retained waveform model")
        copyfile(a.detail/(name+".pt"),a.out/(name+".pt"));copyfile(a.detail_export/(name+".onnx"),a.exportout/(name+".onnx"))
    if sha(a.detail/"phase-checkpoint.pt")!=m["phaseCheckpointSha256"]:raise ValueError("Changed phase optimizer")
    copyfile(a.detail/"phase-checkpoint.pt",a.out/"phase-checkpoint.pt")
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(net,(phones,n,lang,pos),str(a.exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    historical={k:m[k] for k in ("steps","additionalSteps","checkpointSha256","acousticOptimizerSha256","durationCheckpointSha256","detailCheckpointSha256") if k in m}
    result={**m,"historicalV7Training":historical,"legacyTrainingFieldsAreHistorical":True,"currentSentenceOptimizerContainerSha256":sha(a.out/"sentence-checkpoint.pt"),"trainingPhase":"spanish-v24-nonlinear-train-guard","proposalGradientStats":gradient_stats,"nonlinearGuardStats":guard_stats,"acceptedOptimizerSteps":guard_stats["accepted"],"attemptedOptimizerSteps":STEPS,"acceptedDistinctWaveformRows":len(wave_accepted_seen),"spectralDetailStats":detail_stats,"temporalDynamicsStats":dynamic_stats,"phoneticTrainingStats":{**phonetic,"distinctRows":len(phonetic_seen),"teacherSha256":rm["weightsSha256"]},"waveformTrainingStats":{**waveStats,"distinctWaveformRows":len(wave_seen),"nativeSpectralRetentionSum":spectral_retention_sum},"durationArchitecture":"sentence-bilingual-v5-corpus-residual-v3","sentenceSteps":STEPS,"priorSentenceSteps":vm["sentenceSteps"],"durationRepairSteps":0,"spectralDetailSteps":STEPS,"optimizedLanguages":["es"],"v5ManifestSha256":PIN,"v5TargetVoices":VOICE,"v5NativeTrainingRows":{"es":len(c.nativeTrain["es"])},"v5DistinctNativeRowsSampled":len(c.nativeSeen & set(c.nativeTrain["es"])),"v5VoicePlanSha256":sha(a.out/"v5-native-plan.json"),"initialAcousticSha256":vw,"initialCheckpointSha256":vc,"sentenceCheckpointSha256":sha(a.out/"sentence-checkpoint.pt"),"acousticSha256":sha(a.out/"acoustic.pt"),"acousticOnnxSha256":sha(a.exportout/"acoustic.onnx"),"acousticOnnxBytes":(a.exportout/"acoustic.onnx").stat().st_size,"acousticParameters":count(net),"newAdapterParameters":sum(p.numel() for k,p in net.named_parameters() if k.startswith("v5_")),"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Exact V22 optimizer continuation. Train-only matched phonetic occurrence representations of actual synthesized and native-rate synthetic target waveforms, contrast across distinct phones, frozen own listener, existing spectral and transcript supervision. Project proposed AdamW displacement, then backtrack and measure actual train-only spectral and phonetic objectives; rejected proposals restore the complete optimizer. Count accepted updates separately from attempts and report accepted waveform rows. No guarantee of held improvement. V18-V23 retained separately. English/duration/vocoder/phase unchanged. No human intelligibility or runtime acceptance claim."}
    for root in (a.out,a.exportout):(root/"manifest.json").write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_V24_SPANISH_TRAIN "+json.dumps({k:v for k,v in result.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
