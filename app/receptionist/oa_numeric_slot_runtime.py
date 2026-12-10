"""Local numeric-only compact acoustic inference, synthetic diagnostic only."""
import json
from collections import defaultdict
from pathlib import Path
import onnxruntime as ort
from oa_sequence import np,LANGS,LABELS,MAX_PHONE_TOKENS,MAX_FRAMES,BANDS,digest,decide,softmax
ARCH="oa-compact-monotonic-slot-v1"
class NumericSlot:
    def __init__(self,root):
        root=Path(root);m=json.loads((root/"manifest.json").read_text(encoding="utf8"));p=root/"slot.onnx"
        if m.get("synthetic") is not True or m.get("diagnosticOnly") is not True or m["architecture"]!=ARCH or m["labels"]!=[list(x) for x in LABELS] or m["numericFormat"]!="onnx-fp32-slot" or not 0<p.stat().st_size<=25*1024*1024 or digest(p)!=m["numericSha256"]:raise ValueError("Changed numeric slot candidate")
        self.m=m;self.lex=defaultdict(set);self.phrases=defaultdict(set)
        if m["tokens"][:2]!=["<blank>","<unseen>"] or len(set(m["tokens"]))!=len(m["tokens"]):raise ValueError("Invalid IPA inventory")
        for l,rs in m["lexicon"].items():
            for r in rs:
                key=(l,tuple(r["phones"]));self.lex[key].add(r["label"]);self.phrases[key].add(r["phrase"])
        opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1;opts.enable_cpu_mem_arena=False;opts.enable_mem_pattern=False
        self.session=ort.InferenceSession(str(p),sess_options=opts,providers=["CPUExecutionProvider"])
    def predict(self,f,lang,context):
        if lang not in LANGS or f.ndim!=2 or f.shape[1]!=BANDS or not 1<=len(f)<=MAX_FRAMES or not np.isfinite(f).all():raise ValueError("Invalid bounded features")
        ids,n,z=self.session.run(None,{"frames":f[None].astype(np.float32),"lengths":np.array([len(f)],dtype=np.int64),"language":np.array([LANGS.index(lang)],dtype=np.int64)})
        if ids.shape!=(1,MAX_PHONE_TOKENS) or n.shape!=(1,) or not 1<=int(n[0])<=MAX_PHONE_TOKENS or z.shape!=(1,len(LABELS)) or not np.isfinite(z).all():raise ValueError("Invalid numeric slot output")
        seq=ids[0,:int(n[0])].tolist()
        if any(type(t) is not int or not 2<=t<len(self.m["tokens"]) for t in seq):raise ValueError("Invalid complete IPA output")
        raw=decide(z[0],seq,lang,context,self.lex)
        phrases=self.phrases.get((lang,tuple(seq)),set())
        return {"phones":seq,"guess":list(LABELS[int(softmax(z[0]).argmax())]),"accepted":raw["decision"]=="accepted","canonical":raw["text"],"confidence":raw["confidence"],"score":raw.get("modelScore"),"margin":raw.get("margin"),"lexicalText":next(iter(phrases)) if len(phrases)==1 else ""}
