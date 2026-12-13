"""Export only retained learned GRU and intent inference tensors.
Single unpadded sequence wrappers preserve the trained bidirectional GRUs.
Voice files are exact retained V18 exports, never trained or replaced here.
"""
import argparse,hashlib,json,shutil
from pathlib import Path
import torch
from torch import nn
import numpy as np
import onnx
import onnxruntime as ort
from oa_acoustic_first_model import Acoustic
from oa_context_intent_learn import Intent,state_hash,batch
from oa_human_corpus import ALPHABET
GRU="98ba9257ae8caf158b20aca2c9f025f9220bfad4c58782f69119b93aa492929d"
INTENT="37ae0c218c3c435f3696dded14f86694bab47985b35768e837ff05b1c1dd98bd"
INTENT_STATE="25dc032557d798bb6848ab8b478ea3e9f334abdf24ff852ee9db6d87978b06eb"
VOICE={"acoustic":"0b98eb6904ac8acb8eebe874d8e9c93dd8bbd05078f82f79382d77980cba2a3d","vocoder":"bc359bb6ff8902d370fc4c02308757fa7b14a89a81cc798a53bb16fd326ce9d9","phase":"6294286147c33ff9126b04b0d8ebdb6c000e7332601abe025def5aa2b959e4e0"}
def sha(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
class Hear(nn.Module):
    def __init__(self,net):super().__init__();self.net=net
    def forward(self,x):
        m=self.net
        h=m.front_norm(m.front(x.transpose(1,2)).transpose(1,2));valid=torch.ones_like(h[:,:,0],dtype=torch.bool)
        for block in m.blocks:h=h+block(h,valid)
        h,_=m.rnn(h)
        return m.out(h).log_softmax(-1)
class Think(nn.Module):
    def __init__(self,net):super().__init__();self.net=net
    def forward(self,w,g,l):
        m=self.net;ge=m.sub(g).sum(2)/g.ne(0).sum(2).clamp(min=1)[:,:,None]
        h=torch.cat((m.word(w),ge,m.pos(torch.arange(w.shape[1],device=w.device))[None].expand(len(w),-1,-1),m.lang(l)[:,None].expand(-1,w.shape[1],-1)),2)
        h=torch.cat([nn.functional.gelu(c(h.transpose(1,2)).transpose(1,2)) for c in m.conv],2)
        h,_=m.rnn(h)
        return m.out(torch.cat((h.amax(1),h.mean(1)),1))
def export(model,args,path,names,axes):
    torch.onnx.export(model,args,str(path),input_names=names,output_names=["scores"],dynamic_axes=axes,opset_version=17,do_constant_folding=True)
    onnx.checker.check_model(str(path),full_check=True)
    opt=ort.SessionOptions();opt.intra_op_num_threads=1;opt.inter_op_num_threads=1
    return ort.InferenceSession(str(path),sess_options=opt,providers=["CPUExecutionProvider"])
def parity(expected,*outputs):
    errors=[]
    for x in outputs:
        if x.shape!=expected.shape or not np.isfinite(x).all() or not np.allclose(x,expected,rtol=1e-4,atol=1e-4) or not np.array_equal(x.argmax(-1),expected.argmax(-1)):raise ValueError("Export inference parity failed")
        errors.append(float(np.max(np.abs(x-expected))))
    return errors
@torch.no_grad()
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic-only",action="store_true",required=True)
    for k in ("gru","intent","voice","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(20263302)
    if sha(a.gru/"weights.pt")!=GRU or sha(a.intent/"checkpoint.pt")!=INTENT:raise ValueError("Changed exact compact parents")
    g=Acoustic("conv_gru").eval();g.load_state_dict(torch.load(a.gru/"weights.pt",map_location="cpu",weights_only=True),strict=True)
    s=torch.load(a.intent/"checkpoint.pt",map_location="cpu",weights_only=True);i=Intent().eval();i.load_state_dict(s["model"],strict=True)
    if s["steps"]!=1138 or s["canExecute"] is not False or state_hash(i)!=INTENT_STATE:raise ValueError("Changed intent lineage")
    vm=json.loads((a.voice/"manifest.json").read_text(encoding="utf8"))
    if vm["acousticSha256"]!="0dbb99b1b98e3a9c5d4facef7c1eb0085e07f35ac0d24d4fb37b8db0db46e54e" or any(sha(a.voice/(k+".onnx"))!=v or vm[k+"OnnxSha256"]!=v for k,v in VOICE.items()):raise ValueError("Changed preferred V18 voice")
    a.out.mkdir(parents=True,exist_ok=False);voice=a.out/"voice";voice.mkdir()
    for n in ["manifest.json",*(k+".onnx" for k in VOICE)]:shutil.copyfile(a.voice/n,voice/n)
    h=Hear(g).eval();t=Think(i).eval();x=torch.randn(1,160,40);w,sub,n,lang=batch([{"lang":"en","prior":"what is the cost"}]);w=w[:,:int(n[0])];sub=sub[:,:int(n[0])]
    hs=export(h,(x,),a.out/"hearing.onnx",["frames"],{"frames":{1:"frames"},"scores":{1:"output_frames"}})
    ts=export(t,(w,sub,lang),a.out/"thinking.onnx",["words","subwords","language"],{"words":{1:"words"},"subwords":{1:"words"}})
    proof=[]
    for frames in (64,160,401,799):
        x=torch.randn(1,frames,40);expected=g(x,torch.tensor([frames]))[0].numpy();proof.append({"kind":"hearing","frames":frames,"maxAbsErrors":parity(expected,h(x).numpy(),hs.run(None,{"frames":x.numpy()})[0])})
    for lang,text in (("en","price"),("en","i want to make a service request"),("es","cuanto cuesta"),("es","quisiera solicitar una cita para una consulta")):
        w,sub,n,l=batch([{"lang":lang,"prior":text}]);expected=i(w,sub,n,l).numpy();w=w[:,:int(n[0])];sub=sub[:,:int(n[0])]
        proof.append({"kind":"thinking","words":int(n[0]),"maxAbsErrors":parity(expected,t(w,sub,l).numpy(),ts.run(None,{"words":w.numpy(),"subwords":sub.numpy(),"language":l.numpy()})[0])})
    sizes={k:sum(p.numel() for p in m.parameters()) for k,m in (("hearing",g),("thinking",i))}
    sizes["speaking"]=sum(vm[k+"Parameters"] for k in ("acoustic","vocoder","phase"))
    if sizes!={"hearing":1233444,"thinking":153547,"speaking":1728034}:raise ValueError("Changed retained capacities")
    models={p.relative_to(a.out).as_posix():{"sha256":sha(p),"bytes":p.stat().st_size} for p in a.out.rglob("*.onnx")}
    report={"schema":"oa-compact-offline-probe-v1","syntheticOnly":True,"canExecute":False,"promotionAllowed":False,"parameters":sizes,"totalParameters":sum(sizes.values()),"modelFiles":models,"modelBytes":sum(v["bytes"] for v in models.values()),"alphabet":ALPHABET,"exportParity":proof,"hearingParent":GRU,"thinkingParent":INTENT,"voiceParent":vm["acousticSha256"]}
    (a.out/"manifest.json").write_text(json.dumps(report,indent=2),encoding="utf8");print("OA_COMPACT_EXPORT",json.dumps(report),flush=True)
if __name__=="__main__":main()
