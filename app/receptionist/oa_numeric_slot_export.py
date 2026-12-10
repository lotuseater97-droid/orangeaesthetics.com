"""Export exact learned-length acoustic candidate to one CPU numeric graph."""
import argparse,json
from pathlib import Path
from oa_slot_model import SlotListener,ARCH,torch,nn
from oa_sequence import BANDS,MAX_PHONE_TOKENS,LABELS,digest
class Numeric(nn.Module):
    def __init__(self,m):
        super().__init__();self.m=m
    def forward(self,f,l,lang):
        x,v,n,intent,d,h,_=self.m.encode(f,l,lang)
        count=self.m.count_logits(h,d,n).argmax(-1)+1
        logits,_,_,_=self.m.slots(x,v,n,h,count,MAX_PHONE_TOKENS)
        return logits.argmax(-1),count,intent
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--training",type=Path,required=True);p.add_argument("--out",type=Path,required=True);a=p.parse_args()
    torch.set_num_threads(2);m=json.loads((a.training/"manifest.json").read_text(encoding="utf8"));w=a.training/"weights.pt"
    if m.get("synthetic") is not True or m["architecture"]!=ARCH or m["labels"]!=[list(x) for x in LABELS] or m["initialWeightsSha256"]!="d244f467ab9a82162969a1b1a3d2902a1e95283b6b57159862251614a332445c" or digest(w)!=m["weightsSha256"] or w.stat().st_size>25*1024*1024:raise ValueError("Changed exact slot lineage")
    model=SlotListener(m["tokens"]);model.load_state_dict(torch.load(w,map_location="cpu",weights_only=True),strict=True);model.eval()
    if sum(p.numel() for p in model.parameters())!=m["parameters"]:raise ValueError("Changed parameter count")
    a.out.mkdir(parents=True,exist_ok=False);path=a.out/"slot.onnx"
    args=(torch.zeros(1,110,BANDS),torch.tensor([110]),torch.tensor([0]))
    with torch.no_grad():
        torch.onnx.export(Numeric(model),args,str(path),input_names=["frames","lengths","language"],output_names=["ids","count","intent"],dynamic_axes={"frames":{0:"batch",1:"frames"},"lengths":{0:"batch"},"language":{0:"batch"},"ids":{0:"batch"},"count":{0:"batch"},"intent":{0:"batch"}},opset_version=17,dynamo=False)
    out={**m,"numericSha256":digest(path),"numericBytes":path.stat().st_size,"numericFormat":"onnx-fp32-slot","diagnosticOnly":True}
    (a.out/"manifest.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_SLOT_NUMERIC_EXPORT "+json.dumps({k:out[k] for k in ("parameters","weightsSha256","numericSha256","numericBytes")}),flush=True)
if __name__=="__main__":main()
