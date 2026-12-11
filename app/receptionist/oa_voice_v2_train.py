"""Continue exact own sentence voice on new disjoint fixed-voice bilingual targets."""
import argparse,json,time
from pathlib import Path
from shutil import copyfile
from oa_voice_sentence_train import SentenceAcoustic,phone_contrast
from oa_voice_detail_train import torch,nn,np,sha,WIDTH,MELS,BINS,count
from oa_voice_v2_data import ExpandedVoiceData,PIN,VOICE
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_own_voice_train import SpectralVocoder
SEED=20261251
STEPS=1024
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","detail","detail_export","en_v2","es_v2","out","exportout"):p.add_argument("--"+n,type=Path,required=True)
    args=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=ExpandedVoiceData(Corpus(args.old),CompleteCorpus(args.phrase,args.plan),args.en_v2,args.es_v2)
    read=lambda root:json.loads((root/"manifest.json").read_text(encoding="utf8"))
    s=read(args.detail);e=read(args.detail_export)
    expected="bff49c7da0268f41be9808b946080ca5d44869610dfa3cf1deb88637f8dc245c"
    if s["sentenceCheckpointSha256"]!=expected or sha(args.detail/"sentence-checkpoint.pt")!=expected or s["acousticSha256"]!="77995bdb0acbc38be9b18ec34f062b27ef778b46dddeda137b92cefed5eb12ad" or s["vocoderSha256"]!="ffb1e9b70aba8736d186f199f410dcb551aa6004cf7b0be2a0c5a17f443b2cc5" or s["tokens"]!=c.tokens or s["phraseSha256"]!=c.new.sha or s["corpusSha256"]!=c.old.sha:raise ValueError("Changed voice lineage")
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
    original=[param for name,param in a.named_parameters() if not name.startswith(("duration_rate.","blend."))]
    opt=torch.optim.AdamW([*original,*v.parameters()],lr=.00015)
    opt.add_param_group({"params":a.blend.parameters(),"lr":.001});opt.load_state_dict(saved["optimizer"])
    for group in opt.param_groups:group["lr"]=.00012
    # Add only the formerly frozen additive duration head; retain exact previous moments.
    opt.add_param_group({"params":a.duration_rate.parameters(),"lr":.00006})
    opt.param_groups[1]["lr"]=.0005
    for name,param in a.named_parameters():param.requires_grad_(True)
    args.out.mkdir(parents=True,exist_ok=False)
    (args.out/"sentence-training-plan.json").write_text(json.dumps({lang:[{k:c.qrecord(loc)[k] for k in ("lang","voice","phrase","phones","nativeSha256")} for loc in pool] for lang,pool in c.qtrain.items()},ensure_ascii=False,indent=2),encoding="utf8")
    (args.out/"v2-voice-plan.json").write_text(json.dumps({lang:[{k:c.v2rows[loc][1][k] for k in ("lang","voice","phrase","phones","nativeSha256")} for loc in pool] for lang,pool in c.v2train.items()},ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_V2_VOICE_DATA "+json.dumps({"selectedVoices":VOICE,"newTrain":{k:len(v) for k,v in c.v2train.items()},"newHeld":{":".join(k):len(v) for k,v in c.v2dev.items()},"excluded":c.excluded}),flush=True)
    print("OA_V2_VOICE_START "+json.dumps({"newNativeTrainingRows":{k:len(v) for k,v in c.qtrain.items()},"newHeld":{":".join(k):len(v) for k,v in c.qdev.items()},"steps":STEPS}),flush=True)
    start=time.perf_counter();last=[]
    def checkpoint(step):
        path=args.out/"sentence-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"model":a.state_dict(),"vocoder":v.state_dict(),"optimizer":opt.state_dict(),"step":step,"initialAcousticSha256":s["acousticSha256"],"initialCheckpointSha256":expected,"v2ManifestSha256":PIN,"v2Decks":c.v2decks,"rng":torch.get_rng_state()},tmp)
        tmp.replace(path)
    for step in range(STEPS):
        p,n,lang,pos,nf,m,l,new=c.batch(step)
        pred,d,alignment,valid_tokens=a.detailed(p,n,lang,pos);sp=v(m);end=v(pred)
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
        with torch.no_grad():_,old_d=teacher(p,n,lang,pos)
        replay=nn.functional.smooth_l1_loss(d[~new],old_d[~new])
        loss=ml+sl+.65*joint+.65*dl+.45*td+.2*fd+.35*peak+.25*aligned+.25*contrast+.55*replay
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite voice objective")
        opt.zero_grad(set_to_none=True);loss.backward()
        nn.utils.clip_grad_norm_([*a.parameters(),*v.parameters()],5.,error_if_nonfinite=True);opt.step()
        last.append([float(z.detach()) for z in (loss,ml,sl,joint,dl,td,fd,peak,aligned,contrast,replay)])
        if (step+1)%128==0:print("OA_V2_VOICE_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist()}),flush=True);last=[]
        if (step+1)%128==0:checkpoint(step+1)
    if len(c.v2seen)!=sum(len(v) for v in c.v2train.values()):raise ValueError("Not every new target sampled")
    a.eval();v.eval();args.exportout.mkdir(parents=True,exist_ok=False)
    for name,model in (("acoustic",a),("vocoder",v)):torch.save(model.state_dict(),args.out/(name+".pt"))
    if sha(args.detail/"phase.pt")!=s["phaseSha256"] or sha(args.detail_export/"phase.onnx")!=s["phaseOnnxSha256"]:raise ValueError("Changed phase")
    copyfile(args.detail/"phase.pt",args.out/"phase.pt");copyfile(args.detail_export/"phase.onnx",args.exportout/"phase.onnx")
    checkpoint(STEPS)
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(a,(phones,n,lang,pos),str(args.exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    torch.onnx.export(v,(torch.zeros(1,60,MELS),),str(args.exportout/"vocoder.onnx"),input_names=["mel"],output_names=["linear"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    manifest={**s,"durationArchitecture":"sentence-alignment-shared-bilingual-v1","sentenceSteps":STEPS,"priorSentenceSteps":768,"v2ManifestSha256":PIN,"v2TargetVoices":VOICE,"v2NativeTrainingRows":{k:len(v) for k,v in c.v2train.items()},"v2DistinctNativeRowsSampled":len(c.v2seen),"v2VoicePlanSha256":sha(args.out/"v2-voice-plan.json"),"newNativeTrainingRows":{k:len(v) for k,v in c.qtrain.items()},"distinctNewNativeRowsSampled":len(c.seen),"sentenceTrainingPlanSha256":sha(args.out/"sentence-training-plan.json"),"initialAcousticSha256":s["acousticSha256"],"sentenceCheckpointSha256":sha(args.out/"sentence-checkpoint.pt"),"acousticParameters":count(a),"vocoderParameters":count(v),"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"New fixed per-language synthetic target voice, previous sentence/approved-response replay, learned duration continuation; phase frozen. No human intelligibility or operational acceptance."}
    for name in ("acoustic","vocoder","phase"):
        manifest[name+"Sha256"]=sha(args.out/(name+".pt"))
        manifest[name+"OnnxSha256"]=sha(args.exportout/(name+".onnx"))
        manifest[name+"OnnxBytes"]=(args.exportout/(name+".onnx")).stat().st_size
    for root in (args.out,args.exportout):(root/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_V2_VOICE_TRAIN "+json.dumps({k:v for k,v in manifest.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
