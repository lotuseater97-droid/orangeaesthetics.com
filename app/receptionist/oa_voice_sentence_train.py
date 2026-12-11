"""Resume the own speaking model on a broader native complete-sentence corpus.
Original voice weights and optimizer preserved; no external runtime teacher."""
import argparse,json,time
from pathlib import Path
from shutil import copyfile
from oa_voice_detail_train import DetailAcoustic,torch,nn,np,sha,WIDTH,MELS,BINS,count
from oa_voice_sentence_data import SentenceVoiceData
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_own_voice_train import SpectralVocoder
SEED=20261243
STEPS=768
class SentenceAcoustic(DetailAcoustic):
    def detailed(self,phones,lengths,lang,positions):
        x,valid=self.encoded(phones,lengths,lang)
        pooled=x.sum(1)/lengths[:,None].to(x.dtype)
        a=self.duration(pooled).squeeze(-1);b=self.rate(x,valid)
        inputs=torch.cat((pooled,lengths.float().log()[:,None]/5,lang.float()[:,None],(a-b)[:,None]),1)
        w=torch.sigmoid(self.blend(inputs).squeeze(-1))
        # Retain additive Spanish duration head rather than the previous
        # mixture that regressed. Distill old timing on retained train rows.
        dur=torch.where(lang==1,b,w*a+(1-w)*b)
        d=(.5+1.5*torch.sigmoid(self.token_duration(x).squeeze(-1)))*valid
        d=d/d.sum(-1,keepdim=True).clamp(min=1e-6)
        end=d.cumsum(-1);start=end-d;center=start+d*.5
        u=positions[:,:,None];dist=(u-center[:,None,:])/(d[:,None,:]*.7+.002)
        weights=(-.5*dist.square()).masked_fill(~valid[:,None,:],-10000.).softmax(-1)
        frac=((u-start[:,None,:])/d[:,None,:].clamp(min=1e-6)).clamp(0.,1.)
        z=self.project(torch.cat((weights@x,positions[:,:,None],(weights*frac).sum(-1)[:,:,None]),-1))
        for layer in self.dec:z=z+nn.functional.gelu(layer(z.transpose(1,2)).transpose(1,2))
        return torch.sigmoid(self.mel(z)),dur,weights,valid
    def forward(self,phones,lengths,lang,positions):
        mel,dur,_,_=self.detailed(phones,lengths,lang,positions)
        return mel,dur
def phone_contrast(pred,target,weights,mask,phones,valid):
    # Pool real and generated spectra into learned monotonic token regions.
    # The reference regions are weak learned alignments, not measured phone
    # timestamps. Detach alignment in this auxiliary objective to avoid
    # moving the region merely to satisfy its discriminative comparison.
    w=weights.detach()*mask
    w=w/w.sum(1,keepdim=True).clamp(min=1e-6)
    a=w.transpose(1,2)@pred;b=w.transpose(1,2)@target
    pos=(a-b).abs().mean(-1)
    near=(a[:,:-1]-b[:,1:]).abs().mean(-1)
    real=(b[:,:-1]-b[:,1:]).abs().mean(-1)
    eligible=valid[:,:-1]&valid[:,1:]&(phones[:,:-1]!=phones[:,1:])&(real>.035)
    contrast=(nn.functional.relu(.015+pos[:,:-1]-near)*eligible).sum()/eligible.sum().clamp(min=1)
    aligned=(pos*valid).sum()/valid.sum().clamp(min=1)
    return aligned,contrast

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","detail","detail_export","out","exportout"):p.add_argument("--"+n,type=Path,required=True)
    args=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=SentenceVoiceData(Corpus(args.old),CompleteCorpus(args.phrase,args.plan))
    read=lambda root:json.loads((root/"manifest.json").read_text(encoding="utf8"))
    s=read(args.detail);e=read(args.detail_export)
    expected="507792ea6708adf4f3761ef80d95d0bdc84ee3de84fdfc96dcb0015b6a0a7f20"
    if s["detailCheckpointSha256"]!=expected or sha(args.detail/"detail-checkpoint.pt")!=expected or s["acousticSha256"]!="e7d475218bf682049422129a8a5464db68d6723abb808f3f4e74f8cbd0f3d383" or s["vocoderSha256"]!="c108cbeebd779bdfdb63a6086e026f16ce06d1aca3193639cb0cc45401b13e60" or s["tokens"]!=c.tokens or s["phraseSha256"]!=c.new.sha or s["corpusSha256"]!=c.old.sha:raise ValueError("Changed voice lineage")
    a=SentenceAcoustic(len(c.tokens));v=SpectralVocoder()
    saved=torch.load(args.detail/"detail-checkpoint.pt",map_location="cpu",weights_only=True)
    for name,model,key in (("acoustic",a,"model"),("vocoder",v,"vocoder")):
        if sha(args.detail/(name+".pt"))!=s[name+"Sha256"]:raise ValueError("Changed saved voice weights")
        weights=torch.load(args.detail/(name+".pt"),map_location="cpu",weights_only=True)
        if set(weights)!=set(saved[key]) or any(not torch.equal(x,saved[key][k]) for k,x in weights.items()):raise ValueError("Changed saved optimizer lineage")
        model.load_state_dict(weights,strict=True)
    teacher=SentenceAcoustic(len(c.tokens)).eval();teacher.load_state_dict(a.state_dict(),strict=True)
    for p in teacher.parameters():p.requires_grad_(False)
    original=[param for name,param in a.named_parameters() if not name.startswith(("duration_rate.","blend."))]
    opt=torch.optim.AdamW([*original,*v.parameters()],lr=.00015)
    opt.add_param_group({"params":a.blend.parameters(),"lr":.001});opt.load_state_dict(saved["optimizer"])
    for group in opt.param_groups:group["lr"]=.00015
    opt.param_groups[1]["lr"]=.0005
    for name,param in a.named_parameters():param.requires_grad_(not name.startswith(("duration_rate.","duration.")))
    args.out.mkdir(parents=True,exist_ok=False)
    (args.out/"sentence-training-plan.json").write_text(json.dumps({lang:[{k:c.qrecord(loc)[k] for k in ("lang","voice","phrase","phones","nativeSha256")} for loc in pool] for lang,pool in c.qtrain.items()},ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_SENTENCE_VOICE_START "+json.dumps({"newNativeTrainingRows":{k:len(v) for k,v in c.qtrain.items()},"newHeld":{":".join(k):len(v) for k,v in c.qdev.items()},"steps":STEPS}),flush=True)
    start=time.perf_counter();last=[]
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
        loss=ml+sl+.65*joint+.45*dl+.45*td+.2*fd+.35*peak+.25*aligned+.25*contrast+.4*replay
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite voice objective")
        opt.zero_grad(set_to_none=True);loss.backward()
        nn.utils.clip_grad_norm_([*a.parameters(),*v.parameters()],5.,error_if_nonfinite=True);opt.step()
        last.append([float(z.detach()) for z in (loss,ml,sl,joint,dl,td,fd,peak,aligned,contrast,replay)])
        if (step+1)%128==0:print("OA_SENTENCE_VOICE_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist()}),flush=True);last=[]
    a.eval();v.eval();args.exportout.mkdir(parents=True,exist_ok=False)
    for name,model in (("acoustic",a),("vocoder",v)):torch.save(model.state_dict(),args.out/(name+".pt"))
    if sha(args.detail/"phase.pt")!=s["phaseSha256"] or sha(args.detail_export/"phase.onnx")!=s["phaseOnnxSha256"]:raise ValueError("Changed phase")
    copyfile(args.detail/"phase.pt",args.out/"phase.pt");copyfile(args.detail_export/"phase.onnx",args.exportout/"phase.onnx")
    torch.save({"synthetic":True,"model":a.state_dict(),"vocoder":v.state_dict(),"optimizer":opt.state_dict(),"step":STEPS,"initialAcousticSha256":s["acousticSha256"],"rng":torch.get_rng_state()},args.out/"sentence-checkpoint.pt")
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(a,(phones,n,lang,pos),str(args.exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    torch.onnx.export(v,(torch.zeros(1,60,MELS),),str(args.exportout/"vocoder.onnx"),input_names=["mel"],output_names=["linear"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    manifest={**s,"durationArchitecture":"sentence-alignment-shared-bilingual-v1","sentenceSteps":STEPS,"newNativeTrainingRows":{k:len(v) for k,v in c.qtrain.items()},"distinctNewNativeRowsSampled":len(c.seen),"sentenceTrainingPlanSha256":sha(args.out/"sentence-training-plan.json"),"initialAcousticSha256":s["acousticSha256"],"sentenceCheckpointSha256":sha(args.out/"sentence-checkpoint.pt"),"acousticParameters":count(a),"vocoderParameters":count(v),"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Expanded full native sentences, learned relative alignment and token-region contrast, preserved prior approved replies and additive ES head; phase frozen. No human intelligibility acceptance."}
    for name in ("acoustic","vocoder","phase"):
        manifest[name+"Sha256"]=sha(args.out/(name+".pt"))
        manifest[name+"OnnxSha256"]=sha(args.exportout/(name+".onnx"))
        manifest[name+"OnnxBytes"]=(args.exportout/(name+".onnx")).stat().st_size
    for root in (args.out,args.exportout):(root/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_SENTENCE_VOICE_TRAIN "+json.dumps({k:v for k,v in manifest.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
