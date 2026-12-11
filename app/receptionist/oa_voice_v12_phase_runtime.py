"""Diagnostic-only Spanish phase routing on the exact immutable voice."""
import copy,json
from pathlib import Path
import onnxruntime as ort
from oa_voice_continue_runtime import ContinuedVoice
from oa_voice_math import sha
class SpanishPhaseVoice:
    def __init__(self,base,candidate):
        self.base=ContinuedVoice(base);self.m=self.base.m
        p=Path(candidate);m=json.loads((p/"manifest.json").read_text(encoding="utf8"))
        if m.get("schema")!="oa-spanish-iterative-phase-v1" or m.get("canExecute") is not False or m.get("promotionAllowed") is not False or m["optimizedLanguage"]!="es" or m["steps"]!=256:raise ValueError("Invalid diagnostic phase manifest")
        for a,b in (("baseAcousticOnnxSha256","acousticOnnxSha256"),("baseVocoderOnnxSha256","vocoderOnnxSha256"),("basePhaseOnnxSha256","phaseOnnxSha256")):
            if m[a]!=self.m[b]:raise ValueError("Changed exact base export")
        f=p/"spanish-phase.onnx"
        if not 0<f.stat().st_size<=25*1024*1024 or sha(f)!=m["spanishPhaseOnnxSha256"]:raise ValueError("Changed Spanish phase")
        opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1;opts.enable_cpu_mem_arena=False;opts.enable_mem_pattern=False
        self.spanish=copy.copy(self.base);self.spanish.phase=ort.InferenceSession(str(f),sess_options=opts,providers=["CPUExecutionProvider"])
    def speak(self,phones,lang):
        if lang not in ("en","es"):raise ValueError("Invalid phase language")
        return (self.base if lang=="en" else self.spanish).speak(phones,lang)
