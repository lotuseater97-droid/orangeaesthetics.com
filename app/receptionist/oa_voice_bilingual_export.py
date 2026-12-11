"""One frozen shared voice, two already trained duration heads.
English uses the prior pooled predictor, Spanish the additive predictor.
No new training or oracle timing. Export a single numeric acoustic graph.
"""
import argparse,json
from pathlib import Path
from shutil import copyfile
from oa_voice_duration_train import DurationAcoustic,torch,sha,count,nn
class BilingualDuration(DurationAcoustic):
    def forward(self,phones,lengths,lang,positions):
        x,valid=self.encoded(phones,lengths,lang)
        en=self.duration(x.sum(1)/lengths[:,None].to(x.dtype)).squeeze(-1)
        es=self.rate(x,valid)
        dur=torch.where(lang==0,en,es)
        z,local=self.alignment(x,valid,positions)
        z=self.project(torch.cat([z,positions[:,:,None],local[:,:,None]],-1))
        for layer in self.dec:z=z+nn.functional.gelu(layer(z.transpose(1,2)).transpose(1,2))
        return torch.sigmoid(self.mel(z)),dur
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("quality","additive","additive_export","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2)
    read=lambda root:json.loads((root/"manifest.json").read_text(encoding="utf8"))
    q,d,e=read(a.quality),read(a.additive),read(a.additive_export)
    if not all(m["synthetic"] is True for m in (q,d,e)) or q["acousticSha256"]!="8598ba94afbd58df0817fa38765f450aca0178f37c238814c8ab1657bf2bccad" or d["acousticSha256"]!="86fd74d33e4cc492f59c0609d91afb9beb216cffe446322d2ae06a893eca080a" or e["acousticSha256"]!=d["acousticSha256"] or d["tokens"]!=q["tokens"]:raise ValueError("Wrong exact duration lineage")
    states=[]
    for root,m in ((a.quality,q),(a.additive,d)):
        f=root/"acoustic.pt"
        if sha(f)!=m["acousticSha256"]:raise ValueError("Changed acoustic weights")
        states.append(torch.load(f,map_location="cpu",weights_only=True))
    old,new=states
    if set(new)-set(old)!={"duration_rate.weight","duration_rate.bias"} or set(old)-set(new) or any(not torch.equal(v,new[k]) for k,v in old.items()):raise ValueError("Shared acoustic weights were changed")
    model=BilingualDuration(len(d["tokens"]));model.load_state_dict(new,strict=True);model.eval()
    a.out.mkdir(parents=True,exist_ok=False)
    torch.save(model.state_dict(),a.out/"acoustic.pt")
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(model,(phones,n,lang,pos),str(a.out/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    m={**e,"durationArchitecture":"shared-bilingual-duration-v1","durationSources":{"en":q["acousticSha256"],"es":d["acousticSha256"]},"acousticParameters":count(model),"acousticSha256":sha(a.out/"acoustic.pt"),"acousticOnnxSha256":sha(a.out/"acoustic.onnx"),"acousticOnnxBytes":(a.out/"acoustic.onnx").stat().st_size,"limitation":"Language-specific trained duration heads on one unchanged shared acoustic encoder/decoder; development candidate, no intelligibility claim."}
    for name in ("vocoder","phase"):
        f=a.additive_export/(name+".onnx")
        if sha(f)!=e[name+"OnnxSha256"] or d[name+"Sha256"]!=q[name+"Sha256"]:raise ValueError("Changed frozen voice")
        copyfile(f,a.out/f.name)
    (a.out/"manifest.json").write_text(json.dumps(m,indent=2,ensure_ascii=False),encoding="utf8")
    print("OA_BILINGUAL_DURATION_EXPORT "+json.dumps({k:v for k,v in m.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
