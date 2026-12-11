"""Content-sensitive duration mixture and local acoustic-detail continuation.
Training only: preserved pooled/additive heads, shared spectral model, no
new speaker conditioning or reference duration at inference. Phase retained.
"""
import argparse,json,time
from pathlib import Path
from shutil import copyfile
from oa_voice_duration_train import DurationAcoustic,torch,nn,np,sha,WIDTH,MELS,BINS,count
from oa_voice_quality_train import Mixed
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_own_voice_train import SpectralVocoder
SEED=20261240
STEPS=512
class DetailAcoustic(DurationAcoustic):
    def __init__(self,tokens):
        super().__init__(tokens)
        self.blend=nn.Sequential(nn.Linear(WIDTH+3,24),nn.Tanh(),nn.Linear(24,1))
        nn.init.zeros_(self.blend[-1].weight);nn.init.zeros_(self.blend[-1].bias)
    def forward(self,phones,lengths,lang,positions):
        x,valid=self.encoded(phones,lengths,lang)
        pooled=x.sum(1)/lengths[:,None].to(x.dtype)
        a=self.duration(pooled).squeeze(-1)
        b=self.rate(x,valid)
        inputs=torch.cat((pooled,lengths.float().log()[:,None]/5,lang.float()[:,None],(a-b)[:,None]),1)
        w=torch.sigmoid(self.blend(inputs).squeeze(-1))
        dur=w*a+(1-w)*b
        z,local=self.alignment(x,valid,positions)
        z=self.project(torch.cat([z,positions[:,:,None],local[:,:,None]],-1))
        for layer in self.dec:z=z+nn.functional.gelu(layer(z.transpose(1,2)).transpose(1,2))
        return torch.sigmoid(self.mel(z)),dur
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","quality","shared","out","exportout"):p.add_argument("--"+n,type=Path,required=True)
    args=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    c=Mixed(Corpus(args.old),CompleteCorpus(args.phrase,args.plan))
    read=lambda root:json.loads((root/"manifest.json").read_text(encoding="utf8"))
    q,s=read(args.quality),read(args.shared)
    if q["acousticOptimizerSha256"]!="d94ccfa7ad56cd3940c30f347fba62de810eb6bac904cddcc92936a711a5febb" or sha(args.quality/"acoustic-optimizer.pt")!=q["acousticOptimizerSha256"] or s["acousticSha256"]!="86fd74d33e4cc492f59c0609d91afb9beb216cffe446322d2ae06a893eca080a" or s["acousticOnnxSha256"]!="2dc3ac20bb1c8489e70ca1fbcc3cdbbbc3636ab627565ea14f3e976a8f58a186" or s["tokens"]!=c.tokens or s["phraseSha256"]!=c.new.sha or s["corpusSha256"]!=c.old.sha:raise ValueError("Changed voice lineage")
    a=DetailAcoustic(len(c.tokens));v=SpectralVocoder()
    if sha(args.shared/"acoustic.pt")!=s["acousticSha256"] or sha(args.quality/"vocoder.pt")!=s["vocoderSha256"]:raise ValueError("Changed spectral weights")
    missing,extra=a.load_state_dict(torch.load(args.shared/"acoustic.pt",map_location="cpu",weights_only=True),strict=False)
    if set(missing)!={"blend.0.weight","blend.0.bias","blend.2.weight","blend.2.bias"} or extra:raise ValueError("Unexpected architecture change")
    v.load_state_dict(torch.load(args.quality/"vocoder.pt",map_location="cpu",weights_only=True),strict=True)
    # Resume original optimizer in its original parameter order. Freeze
    # encoder, alignment and both duration heads; only learn blend and
    # refine spectral decoder/vocoder. No loss on held targets.
    original=[param for name,param in a.named_parameters() if not name.startswith(("duration_rate.","blend."))]
    opt=torch.optim.AdamW([*original,*v.parameters()],lr=.00015)
    opt.load_state_dict(torch.load(args.quality/"acoustic-optimizer.pt",map_location="cpu",weights_only=True)["optimizer"])
    for group in opt.param_groups:group["lr"]=.00015
    opt.add_param_group({"params":a.blend.parameters(),"lr":.002})
    for name,param in a.named_parameters():
        param.requires_grad_(name.startswith(("project.","dec.","mel.","blend.")))
    start=time.perf_counter();last=[]
    for step in range(STEPS):
        p,n,lang,pos,nf,m,l=c.batch(step+10000)
        pred,d=a(p,n,lang,pos);sp=v(m);end=v(pred)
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
        loss=ml+sl+.65*joint+.6*dl+.45*td+.2*fd+.4*peak
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite voice objective")
        opt.zero_grad(set_to_none=True);loss.backward()
        nn.utils.clip_grad_norm_([*a.parameters(),*v.parameters()],5.,error_if_nonfinite=True);opt.step()
        last.append([float(z.detach()) for z in (loss,ml,sl,joint,dl,td,fd,peak)])
        if (step+1)%128==0:print("OA_DETAIL_STEP "+json.dumps({"step":step+1,"loss":np.mean(last,0).tolist()}),flush=True);last=[]
    a.eval();v.eval();args.out.mkdir(parents=True,exist_ok=False);args.exportout.mkdir(parents=True,exist_ok=False)
    for name,model in (("acoustic",a),("vocoder",v)):torch.save(model.state_dict(),args.out/(name+".pt"))
    if sha(args.quality/"phase.pt")!=s["phaseSha256"] or sha(args.shared/"phase.onnx")!=s["phaseOnnxSha256"]:raise ValueError("Changed phase")
    copyfile(args.quality/"phase.pt",args.out/"phase.pt");copyfile(args.shared/"phase.onnx",args.exportout/"phase.onnx")
    torch.save({"synthetic":True,"model":a.state_dict(),"vocoder":v.state_dict(),"optimizer":opt.state_dict(),"step":STEPS,"initialAcousticSha256":s["acousticSha256"],"rng":torch.get_rng_state()},args.out/"detail-checkpoint.pt")
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(a,(phones,n,lang,pos),str(args.exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    torch.onnx.export(v,(torch.zeros(1,60,MELS),),str(args.exportout/"vocoder.onnx"),input_names=["mel"],output_names=["linear"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    manifest={**s,"durationArchitecture":"content-sensitive-mixture-v1","detailSteps":STEPS,"initialAcousticSha256":s["acousticSha256"],"detailCheckpointSha256":sha(args.out/"detail-checkpoint.pt"),"acousticParameters":count(a),"vocoderParameters":count(v),"elapsedSeconds":round(time.perf_counter()-start,2),"limitation":"Training-only duration blend and spectral detail refinement; phase frozen. Numerical quality only, no intelligibility acceptance."}
    for name in ("acoustic","vocoder","phase"):
        manifest[name+"Sha256"]=sha(args.out/(name+".pt"))
        manifest[name+"OnnxSha256"]=sha(args.exportout/(name+".onnx"))
        manifest[name+"OnnxBytes"]=(args.exportout/(name+".onnx")).stat().st_size
    for root in (args.out,args.exportout):(root/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_DETAIL_TRAIN "+json.dumps({k:v for k,v in manifest.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
