"""Frozen legacy direct-ASR comparison on sealed, evaluation-only 40-band features.
No transcript, target length, or evaluation score enters decoding or optimization.
"""
import argparse,json,math
from pathlib import Path
import torch
from oa_direct_es_complement import models
from oa_whisper_pilot_learning import read,tensor_hash
from oa_whisper_frontend_probe import state_hash,write
from oa_human_asr_train import batch,full_logp,collapse
from oa_human_corpus import ALPHABET,LANGS,digest
from oa_phone_metrics import edit_distance
from oa_gru_word_boundary import held
from types import SimpleNamespace
PIN="dac416f290173d7e1a987fe513247d953dbec8891054199896c0765e270d3256"
STATE="592e4b145d0a3617a2fba006d8985c6369cfdad41b40f4e47b3bd6591d33f4cf"
OPT="02081de507cd91b5d68a2eb812c977a9d5e32c1b89f2d42c7c832db09bd85cc4"
INDEX="619b571f22bdc3ddb1fcb631ec4687483cd019a44ce3fe09905396167f169ef9"
def stats(rows,mode):
    words=sum(len(r["reference"].split()) for r in rows);chars=sum(len(r["reference"]) for r in rows)
    w=sum(edit_distance(r["reference"].split(),r["hypotheses"][mode].split()) for r in rows)
    c=sum(edit_distance(r["reference"],r["hypotheses"][mode]) for r in rows)
    return {"rows":len(rows),"words":words,"chars":chars,"wordEdits":w,"charEdits":c,"WER":w/words,"CER":c/chars,"exact":sum(r["reference"]==r["hypotheses"][mode] and (mode!="sentenceAR" or r["naturalEOS"]) for r in rows),"unfinished":sum(not r["naturalEOS"] for r in rows) if mode=="sentenceAR" else None}
@torch.no_grad()
def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("prior","parent","candidate","gru","archive","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    base,bm,pieces,net,opt,*_=models(a);del opt
    if digest(a.candidate/"final.pt")!=PIN:raise ValueError("Changed direct candidate")
    s=torch.load(a.candidate/"final.pt",map_location="cpu",weights_only=True);m=read(a.candidate/"final-manifest.json")
    if s["step"]!=6033 or s["heldTraining"] is not False or s["canExecute"] is not False or s["promotionAllowed"] is not False or s["exactNextStepRecovery"] is not True or m["checkpointSha256"]!=PIN or len(s["optimizer"]["state"])!=94 or tensor_hash(s["optimizer"])!=OPT:raise ValueError("Changed direct lineage")
    net.load_state_dict(s["model"],strict=True);net.eval().requires_grad_(False);base.eval().requires_grad_(False)
    if state_hash(net)!=STATE or digest(a.archive/"index.json")!=INDEX:raise ValueError("Changed frozen identity")
    groups,capture=held(SimpleNamespace(parent=a.gru,archive=a.archive))
    rows=[];out={}
    for group,items in groups.items():
        lang=group[1];li=LANGS.index(lang);rr=[]
        for j in range(0,len(items),8):
            b=items[j:j+8]
            f,n0,l=batch([(f,None,[],[],r) for r,f,_ in b]);x,v,n,*_=base.encode(f,n0,l);lp=full_logp(base,x)
            ch,ph,sw,mem=net(f,n0,l,x,v,lp)
            ar,done=net.sentences[li].decode(mem,v)
            for i,(r,_,_) in enumerate(b):
                k=int(n[i]);h={"grapheme":"".join(ALPHABET[t] for t in collapse(ch[i,:k])),"subword":pieces.decode(lang,collapse(sw[li][i,:k])),"sentenceAR":pieces.decode(lang,ar[i])}
                rr.append({**r,"hypotheses":h,"naturalEOS":bool(done[i])})
        rows.extend(rr);out[":".join(group)]={k:stats(rr,k) for k in ("grapheme","subword","sentenceAR")}
        print("OA_DIRECT6033_FROZEN",group,out[":".join(group)],flush=True)
    if len(rows)!=690 or state_hash(net)!=STATE:raise ValueError("Incomplete or changed frozen direct model")
    a.out.mkdir(parents=True,exist_ok=False)
    write(a.out/"evaluation.json",{"schema":"oa-direct6033-frozen-v1","checkpointSha256":PIN,"stateSha256":STATE,"heldIndexSha256":INDEX,"groups":out,"overall":{k:stats(rows,k) for k in ("grapheme","subword","sentenceAR")},"rows":rows,"heldTraining":False,"canExecute":False,"promotionAllowed":False,"limitations":"Previously exposed development cohorts; no independent caller acceptance. Natural EOS only, no forced termination."})
if __name__=="__main__":main()
