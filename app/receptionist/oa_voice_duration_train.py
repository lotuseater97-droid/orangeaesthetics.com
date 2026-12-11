"""Learn additive utterance duration from exact prior voice, frozen spectra.
No frame-oracle inference, no new corpus, no pretrained model. The additional
per-token rate sums to total frames; these are not measured phone timestamps.
"""
import argparse,json,time
from pathlib import Path
from shutil import copyfile
from oa_voice_quality_train import Mixed,AlignedAcoustic,NeuralPhase,torch,nn,np,sha,WIDTH,MELS,BINS,count,BASE_CORPUS
from oa_own_voice_data import Corpus
from oa_complete_corpus import CompleteCorpus
from oa_own_voice_train import SpectralVocoder
from oa_voice_runtime import bounded_frames
BASE_CHECKPOINT="4d6b4533ffd4fa2f8a0f5322065161b2682ab1ca0a0c2ddd5f52992c9950139c"
SEED=20261233
STEPS=600
class DurationAcoustic(AlignedAcoustic):
    def __init__(self,tokens):
        super().__init__(tokens)
        self.duration_rate=nn.Linear(WIDTH,1)
        nn.init.zeros_(self.duration_rate.weight)
        nn.init.constant_(self.duration_rate.bias,4.)
    def encoded(self,phones,lengths,lang):
        valid=torch.arange(phones.shape[1],device=phones.device)[None,:]<lengths[:,None]
        x=(self.emb(phones)+self.lang(lang)[:,None,:])*valid[:,:,None]
        for layer in self.enc:x=(x+nn.functional.gelu(layer(x.transpose(1,2)).transpose(1,2)))*valid[:,:,None]
        return x,valid
    def rate(self,x,valid):
        # Sum positive frame contributions; unlike a mean-pooled prediction,
        # explicit sequence length is retained. No reference times at runtime.
        rate=.2+nn.functional.softplus(self.duration_rate(x).squeeze(-1))
        return (rate*valid).sum(-1).clamp(min=1.).log()
    def forward(self,phones,lengths,lang,positions):
        x,valid=self.encoded(phones,lengths,lang)
        dur=self.rate(x,valid)
        z,local=self.alignment(x,valid,positions)
        z=self.project(torch.cat([z,positions[:,:,None],local[:,:,None]],-1))
        for layer in self.dec:z=z+nn.functional.gelu(layer(z.transpose(1,2)).transpose(1,2))
        return torch.sigmoid(self.mel(z)),dur
def train(c,initial,export,out,exportout):
    torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    m=json.loads((initial/"manifest.json").read_text(encoding="utf8"))
    em=json.loads((export/"manifest.json").read_text(encoding="utf8"))
    if m["synthetic"] is not True or m["checkpointSha256"]!=BASE_CHECKPOINT or sha(initial/"checkpoint.pt")!=BASE_CHECKPOINT or m["corpusSha256"]!=BASE_CORPUS or m["phraseSha256"]!=c.new.sha or m["tokens"]!=c.tokens:raise ValueError("Changed quality voice lineage")
    a=DurationAcoustic(len(c.tokens))
    if sha(initial/"acoustic.pt")!=m["acousticSha256"] or em["acousticSha256"]!=m["acousticSha256"]:raise ValueError("Changed prior acoustic")
    missing,extra=a.load_state_dict(torch.load(initial/"acoustic.pt",map_location="cpu",weights_only=True),strict=False)
    if set(missing)!={"duration_rate.weight","duration_rate.bias"} or extra:raise ValueError("Unexpected architecture change")
    a.eval()
    for n,p in a.named_parameters():p.requires_grad_(n.startswith("duration_rate."))
    # Cache frozen encoder representations on training rows ONLY. All four
    # language/corpus groups receive equal sampling despite different sizes.
    groups={}
    for lang in ("en","es"):
        for name,locs,reader in (("original",c.old.groups[(lang,"train")],c.old.example),("response",c.groups[lang],c.new.rexample)):
            rows=[]
            for loc in locs:
                r,mel,_=reader(loc);phones=torch.tensor([r["phones"]]);length=torch.tensor([phones.shape[1]])
                with torch.no_grad():x,valid=a.encoded(phones,length,torch.tensor([0 if lang=="en" else 1]))
                rows.append((x[0].clone(),len(mel)))
            if not rows:raise ValueError("Missing training group")
            groups[(lang,name)]=rows
    opt=torch.optim.AdamW(a.duration_rate.parameters(),lr=.008,weight_decay=.001)
    rng=np.random.default_rng(SEED);start=time.perf_counter()
    for step in range(STEPS):
        chosen=[g[int(rng.integers(len(g)))] for g in groups.values() for _ in range(8)]
        losses=[]
        for x,frames in chosen:
            d=a.rate(x[None],torch.ones(1,len(x),dtype=torch.bool))[0]
            # Relative error + absolute-time objective, robust to differing
            # synthetic speaker rates; protect short and long utterances.
            target=torch.tensor(float(frames))
            losses.append(nn.functional.smooth_l1_loss(d,target.log())+ .25*nn.functional.smooth_l1_loss(d.exp()/100,target/100))
        loss=torch.stack(losses).mean()
        if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite duration loss")
        opt.zero_grad(set_to_none=True);loss.backward()
        nn.utils.clip_grad_norm_(a.duration_rate.parameters(),5.,error_if_nonfinite=True);opt.step()
        if step==0 or (step+1)%100==0:print("OA_DURATION_STEP "+json.dumps({"step":step+1,"loss":float(loss.detach())}),flush=True)
    out.mkdir(parents=True,exist_ok=False);exportout.mkdir(parents=True,exist_ok=False)
    torch.save(a.state_dict(),out/"acoustic.pt")
    torch.save({"synthetic":True,"model":a.state_dict(),"optimizer":opt.state_dict(),"step":STEPS,"initialCheckpointSha256":BASE_CHECKPOINT,"rng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state},out/"duration-checkpoint.pt")
    for name in ("vocoder","phase"):
        if sha(initial/(name+".pt"))!=m[name+"Sha256"] or sha(export/(name+".onnx"))!=em[name+"OnnxSha256"]:raise ValueError("Changed frozen voice component")
        copyfile(initial/(name+".pt"),out/(name+".pt"));copyfile(export/(name+".onnx"),exportout/(name+".onnx"))
    m={**m,"durationArchitecture":"positive-token-rate-sum-v1","durationSteps":STEPS,"initialCheckpointSha256":BASE_CHECKPOINT,"acousticParameters":count(a),"acousticSha256":sha(out/"acoustic.pt"),"durationCheckpointSha256":sha(out/"duration-checkpoint.pt"),"durationTrainingGroups":{":".join(k):len(v) for k,v in groups.items()},"limitation":"Frozen spectral/phase weights; independently learned total utterance duration, no human quality acceptance."}
    (out/"manifest.json").write_text(json.dumps(m,indent=2,ensure_ascii=False),encoding="utf8")
    phones=torch.tensor([[2,3,4,5]]);n=torch.tensor([4]);lang=torch.tensor([0]);pos=torch.linspace(0,1,60)[None]
    torch.onnx.export(a,(phones,n,lang,pos),str(exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    for name in ("acoustic","vocoder","phase"):
        m[name+"OnnxSha256"]=sha(exportout/(name+".onnx"));m[name+"OnnxBytes"]=(exportout/(name+".onnx")).stat().st_size
    (exportout/"manifest.json").write_text(json.dumps(m,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_DURATION_TRAIN "+json.dumps({k:v for k,v in m.items() if k!="tokens"}),flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("old","phrase","plan","initial","export","out","exportout"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();train(Mixed(Corpus(a.old),CompleteCorpus(a.phrase,a.plan)),a.initial,a.export,a.out,a.exportout)
