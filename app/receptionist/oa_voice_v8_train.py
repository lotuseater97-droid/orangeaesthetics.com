"""Actual native v5 voice learning; retain all v7 weights and optimizer groups."""
import argparse,json,time,copy
from pathlib import Path
from shutil import copyfile
from oa_voice_v8_data import V5VoiceData,VOICE,PIN
from oa_voice_v8_model import CorpusResidualVoice,EnglishResidualVoice
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_own_voice_train import SpectralVocoder
from oa_voice_detail_train import torch,nn,np,sha,count
STEPS=768
DURATION=256
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True)
    for k in ("old","phrase","plan","detail","detail_export","listener","challenge_en","challenge_es","en_v2","es_v2","en_v5","es_v5","out","exportout"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(20261285)
    c=V5VoiceData(Corpus(a.old),CompleteCorpus(a.phrase,a.plan),a.en_v2,a.es_v2,a.listener,a.challenge_en,a.challenge_es,a.en_v5,a.es_v5)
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
    def phase(timing):
        for k,p in net.named_parameters():p.requires_grad_(k.startswith("v5_duration.") if timing else k.startswith("v5_") and not k.startswith("v5_duration."))
        for g in opt.param_groups[:5]:g["lr"]=0.
        opt.param_groups[5]["lr"]=.00025 if timing else 0.
        opt.param_groups[6]["lr"]=0. if timing else .0002
    a.out.mkdir(parents=True,exist_ok=False)
    plan={lang:[{key:c.native[k][1][key] for key in ("lang","voice","phrase","phones","nativeSha256")} for k in pool] for lang,pool in c.nativeTrain.items()}
    (a.out/"v5-native-plan.json").write_text(json.dumps(plan,ensure_ascii=False,indent=2),encoding="utf8")
    def checkpoint(step):
        path=a.out/"sentence-checkpoint.pt";tmp=path.with_suffix(".tmp")
        torch.save({"synthetic":True,"step":step,"model":net.state_dict(),"vocoder":v.state_dict(),"optimizer":opt.state_dict(),"initialAcousticSha256":w,"initialCheckpointSha256":chk,"v5ManifestSha256":PIN,"rng":torch.get_rng_state(),"decks":c.decks,"seen":sorted(c.nativeSeen)},tmp);tmp.replace(path)
    phase(True);losses=[];start=time.perf_counter()
    for step in range(STEPS):
        if step==DURATION:phase(False)
        p,n,lang,pos,nf,mel,lin,new=c.batch_v5(step)
        pred,d,_,_=net.detailed(p,n,lang,pos)
        with torch.no_grad():tm,td=teacher(p,n,lang,pos)
        mask=(torch.arange(mel.shape[1])[None,:]<nf[:,None])[:,:,None]
        def mae(x,y,m):return ((x-y).abs()*m).sum()/(m.sum().clamp(min=1)*x.shape[-1])
        timing=nn.functional.smooth_l1_loss(d,nf.float().log(),reduction="none")+.5*nn.functional.smooth_l1_loss(d.exp()/100,nf.float()/100,reduction="none")
        if step<DURATION:
            loss=torch.stack([timing[(lang==i)&(new==j)].mean() for i in (0,1) for j in (False,True)]).mean()+.7*nn.functional.smooth_l1_loss(d[~new],td[~new])
        else:
            spectral=mae(pred,mel,mask);joint=mae(v(pred),lin,mask)
            detail=mae(pred[:,1:]-pred[:,:-1],mel[:,1:]-mel[:,:-1],mask[:,1:]&mask[:,:-1])
            shape=mae(pred-pred.mean(-1,keepdim=True),mel-mel.mean(-1,keepdim=True),mask)
            replay=mae(pred[~new],tm[~new],mask[~new])
            loss=spectral+.8*joint+.6*detail+.35*shape+.8*replay
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite native voice objective")
        opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step();losses.append(float(loss.detach()))
        if (step+1)%128==0:
            checkpoint(step+1);print("OA_V8_VOICE_STEP "+json.dumps({"step":step+1,"loss":float(np.mean(losses)),"nativeSeen":len(c.nativeSeen)}),flush=True);losses=[]
    if c.nativeSeen!={k for pool in c.nativeTrain.values() for k in pool}:raise ValueError("Incomplete v5 native training coverage")
    if any(not torch.equal(net.state_dict()[k],x) for k,x in old.items()) or any(not torch.equal(v.state_dict()[k],x) for k,x in saved["vocoder"].items()):raise ValueError("Frozen v7 weights changed")
    net.eval();v.eval();a.exportout.mkdir(parents=True,exist_ok=False)
    torch.save(net.state_dict(),a.out/"acoustic.pt");checkpoint(STEPS)
    for name in ("vocoder","phase"):
        if sha(a.detail/(name+".pt"))!=m[name+"Sha256"] or sha(a.detail_export/(name+".onnx"))!=m[name+"OnnxSha256"]:raise ValueError("Changed retained waveform model")
        copyfile(a.detail/(name+".pt"),a.out/(name+".pt"));copyfile(a.detail_export/(name+".onnx"),a.exportout/(name+".onnx"))
    if sha(a.detail/"phase-checkpoint.pt")!=m["phaseCheckpointSha256"]:raise ValueError("Changed phase optimizer")
    copyfile(a.detail/"phase-checkpoint.pt",a.out/"phase-checkpoint.pt")
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(net,(phones,n,lang,pos),str(a.exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    result={**m,"durationArchitecture":"sentence-bilingual-v5-corpus-residual-v3","sentenceSteps":STEPS,"priorSentenceSteps":m["sentenceSteps"],"durationRepairSteps":DURATION,"spectralDetailSteps":STEPS-DURATION,"optimizedLanguages":["en","es"],"v5ManifestSha256":PIN,"v5TargetVoices":VOICE,"v5NativeTrainingRows":{k:len(v) for k,v in c.nativeTrain.items()},"v5DistinctNativeRowsSampled":len(c.nativeSeen),"v5VoicePlanSha256":sha(a.out/"v5-native-plan.json"),"initialAcousticSha256":w,"initialCheckpointSha256":chk,"sentenceCheckpointSha256":sha(a.out/"sentence-checkpoint.pt"),"acousticSha256":sha(a.out/"acoustic.pt"),"acousticOnnxSha256":sha(a.exportout/"acoustic.onnx"),"acousticOnnxBytes":(a.exportout/"acoustic.onnx").stat().st_size,"acousticParameters":count(net),"newAdapterParameters":sum(p.numel() for k,p in net.named_parameters() if k.startswith("v5_")),"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Exact frozen v7 backbone and prior optimizer groups; new bilingual independent residuals learned from one selected synthetic native voice per language, old train-only spectral replay; no human naturalness or operational acceptance."}
    for root in (a.out,a.exportout):(root/"manifest.json").write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_V8_VOICE_TRAIN "+json.dumps({k:v for k,v in result.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
