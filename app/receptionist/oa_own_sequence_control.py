"""Bounded original train-only learnability/grounding control.
Both arms: identical 12 immutable original speech recordings, initial encoder,
native 16 kHz log-Mel features, optimizer schedule and synthetic no-speech rows.
Joint arm adds own BPE and a causal cross-attention transcript decoder.
Neither arm sees held/test data. No inference-time transcript/length/language.
"""
import argparse,copy,hashlib,json,math,time
from pathlib import Path
import torch
from torch import nn
from oa_human_corpus import ALPHABET,LANGS,digest,canonical_hash
from oa_acoustic_first_model import objective,decode,edits,valid_mask
from oa_whisper_frontend_probe import prepare,features,state_hash,write,sha_bytes,PILOT_CORPUS,PILOT_SOURCE
from oa_own_sequence_model import Tokenizer,Recognizer,pack_targets,generate,PAD,BOS,EOS,MAX_DECODE
SEED=20262519
STEPS=512

def pad(fs):
    n=torch.tensor([len(f) for f in fs]);x=torch.zeros(len(fs),int(n.max()),80)
    for i,f in enumerate(fs):x[i,:len(f)]=f
    return x,n

def scores(refs,hyps):
    words=sum(len(x.split()) for x in refs);chars=sum(map(len,refs))
    if not words or not chars:raise ValueError("Empty speech reference")
    e=[edits(a.split(),b.split()) for a,b in zip(refs,hyps)]
    ce=sum(edits(a,b)[0] for a,b in zip(refs,hyps))
    return {"rows":len(refs),"wordEdits":sum(z[0] for z in e),"words":words,"WER":sum(z[0] for z in e)/words,"substitutions":sum(z[1] for z in e),"deletions":sum(z[2] for z in e),"insertions":sum(z[3] for z in e),"charEdits":ce,"chars":chars,"CER":ce/chars,"exact":sum(a==b for a,b in zip(refs,hyps)),"empty":sum(not h.strip() for h in hyps)}

def speech_gate(g):
    return all(v["CER"]<=.05 and v["WER"]<=.20 and v["empty"]==0 and v["exact"]>=3 for v in g.values())

def silence(seconds):
    return features(bytes(2*int(16000*seconds)),16000,"native16")

def data(rows,tok):
    fs=[r[4]["native16"] for r in rows];langs=[r[0]["lang"] for r in rows];texts=[r[2] for r in rows]
    y=[r[3] for r in rows]
    targets=[tok.target(l,t) for l,t in zip(langs,texts)]+[tok.target(None,"")]*2
    x,n=pad(fs+[silence(1.),silence(2.)]);p,t=pack_targets(targets)
    return x,n,y,p,t,langs,texts,fs

def loss_step(net,opt,batch):
    x,n,y,p,t,*_=batch;k=len(y);net.train()
    lp,nout,z=net(x,n,p if net.kind=="joint" else None)
    speech=objective(lp[:k],nout[:k],y)
    valid=valid_mask(nout[k:],lp.shape[1]);blank=-(lp[k:,:,0]*valid).sum()/valid.sum()
    ctc=speech+.2*blank;seq=ctc.new_zeros(())
    if z is not None:seq=nn.functional.cross_entropy(z.transpose(1,2),t,ignore_index=PAD)
    loss=ctc+seq
    if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite joint training")
    opt.zero_grad(set_to_none=True);loss.backward();norm=torch.nn.utils.clip_grad_norm_(net.parameters(),5.,error_if_nonfinite=True);opt.step()
    return {"loss":float(loss.detach()),"ctc":float(ctc.detach()),"sequence":float(seq.detach()),"gradientNorm":float(norm)}

def by_lang(langs,refs,hyps):
    return {l:scores([a for a,k in zip(refs,langs) if k==l],[b for b,k in zip(hyps,langs) if k==l]) for l in LANGS}

@torch.no_grad()
def evaluate(net,batch,tok):
    net.eval();x,n,y,p,t,langs,texts,fs=batch;k=len(y)
    # Novel silence durations are diagnostic-only synthetic controls, not new human data.
    z,nz=pad(fs+[silence(.7),silence(1.4)])
    h,v,lp,nout=net.encoder(z,nz);ch=decode(lp,nout)
    result={"ctc":by_lang(langs,texts,ch[:k]),"ctcSilenceEmpty":sum(not s for s in ch[k:]),"ctcRows":[{"language":l,"reference":a,"hypothesis":b} for l,a,b in zip(langs,texts,ch[:k])]}
    result["ctcGate"]=speech_gate(result["ctc"]) and result["ctcSilenceEmpty"]==2
    if net.decoder is None:return result
    raw,done=generate(net.decoder,h,v)
    out=[tok.interpret(a,b) for a,b in zip(raw,done)]
    result["autoregressive"]=by_lang(langs,texts,[d["text"] for d in out[:k]])
    result["autoregressiveRows"]=[{"reference":t,"expectedLanguage":l,**d,"tokens":a} for t,l,d,a in zip(texts,langs,out[:k],raw[:k])]
    result["unfinished"]=sum(not d["finished"] for d in out)
    result["invalid"]=sum(not d["valid"] for d in out)
    result["wrongLanguage"]=sum(d["language"]!=l for d,l in zip(out[:k],langs))
    result["silenceNoSpeech"]=sum(d["valid"] and d["noSpeech"] and not d["text"] for d in out[k:])
    # Compare teacher-forced likelihood of the exact transcript on correct vs
    # same-language mismatched audio. Identical text prefixes in both calls.
    swap=[]
    for i,l in enumerate(langs):
        choices=[j for j,other in enumerate(langs) if other==l and texts[j]!=texts[i]]
        if not choices:raise ValueError("Missing distinct acoustic negative")
        swap.append(choices[0] if choices[0]>i else choices[-1])
    # Memory is indexed, never artificially replaced with text or reference duration.
    p0,t0=p[:k],t[:k]
    correct=net.decoder(p0,h[:k],v[:k]);wrong=net.decoder(p0,h[swap],v[swap])
    mask=t0.ne(PAD)&t0.ne(EOS);mask[:,0]=False
    def per_token(logits):
        a=nn.functional.cross_entropy(logits.transpose(1,2),t0,ignore_index=PAD,reduction="none")
        return (a*mask).sum(1)/mask.sum(1).clamp(min=1)
    good=per_token(correct);bad=per_token(wrong)
    result["audioSwap"]={l:{"rows":sum(k==l for k in langs),"correctAudioPreferred":sum(float(bad[i])>float(good[i]) for i,k in enumerate(langs) if k==l),"meanCorrectNLL":sum(float(good[i]) for i,k in enumerate(langs) if k==l)/sum(k==l for k in langs),"meanSwappedNLL":sum(float(bad[i]) for i,k in enumerate(langs) if k==l)/sum(k==l for k in langs)} for l in LANGS}
    swapGate=all(q["correctAudioPreferred"]>=5 and q["meanCorrectNLL"]<q["meanSwappedNLL"] for q in result["audioSwap"].values())
    result["sequenceGate"]=speech_gate(result["autoregressive"]) and result["unfinished"]==result["invalid"]==result["wrongLanguage"]==0 and result["silenceNoSpeech"]==2 and swapGate
    result["jointGate"]=result["ctcGate"] and result["sequenceGate"]
    return result

def equal(a,b):
    if torch.is_tensor(a):return torch.is_tensor(b) and torch.equal(a,b)
    if type(a)!=type(b):return False
    if isinstance(a,dict):return a.keys()==b.keys() and all(equal(v,b[k]) for k,v in a.items())
    if isinstance(a,(tuple,list)):return len(a)==len(b) and all(equal(x,y) for x,y in zip(a,b))
    return a==b

def save(path,m,o,step,kind,tokpin,datapin):
    torch.save({"schema":"oa-own-sequence-control-v1","kind":kind,"step":step,"model":m.state_dict(),"optimizer":o.state_dict(),"torchRng":torch.get_rng_state(),"stateSha256":state_hash(m),"tokenizerSha256":tokpin,"dataSha256":datapin,"canExecute":False,"promotionAllowed":False},path)
    return digest(path)

def run(a,kind,batch,tok,tokpin,datapin):
    torch.manual_seed(SEED)
    net=Recognizer(kind,len(tok.pieces));opt=torch.optim.AdamW(net.parameters(),lr=.0015,weight_decay=.001)
    initial=state_hash(net);initialEncoder=state_hash(net.encoder);metrics=[];step=0;midpin=None;parity=False;start=time.perf_counter()
    while step<STEPS:
        metrics_step=loss_step(net,opt,batch);step+=1
        if step%64==0:
            score=evaluate(net,batch,tok)
            brief={k:v for k,v in score.items() if not k.endswith("Rows")}
            metrics.append({"step":step,**metrics_step,"scores":brief})
            print("OA_OWN_SEQUENCE_CONTROL "+json.dumps({"kind":kind,**metrics[-1]},allow_nan=False),flush=True)
        if step==256:
            path=a.out/(kind+"-step256.pt");midpin=save(path,net,opt,step,kind,tokpin,datapin)
            q=torch.load(path,map_location="cpu",weights_only=True)
            resumed=Recognizer(kind,len(tok.pieces));o2=torch.optim.AdamW(resumed.parameters())
            resumed.load_state_dict(q["model"],strict=True);o2.load_state_dict(q["optimizer"]);torch.set_rng_state(q["torchRng"])
            if q["step"]!=256 or q["stateSha256"]!=state_hash(resumed) or q["tokenizerSha256"]!=tokpin or q["dataSha256"]!=datapin or q["canExecute"] is not False or not equal(net.state_dict(),resumed.state_dict()) or not equal(opt.state_dict(),o2.state_dict()) or digest(path)!=midpin:raise ValueError("Inexact checkpoint recovery")
            # Counterfactual next step: compare original and recovered trajectories.
            rng=q["torchRng"].clone();torch.set_rng_state(rng)
            original=loss_step(net,opt,batch);expected_rng=torch.get_rng_state().clone()
            torch.set_rng_state(rng);restored=loss_step(resumed,o2,batch)
            parity=original==restored and equal(net.state_dict(),resumed.state_dict()) and equal(opt.state_dict(),o2.state_dict()) and torch.equal(expected_rng,torch.get_rng_state())
            if not parity:raise ValueError("Recovered next optimizer step differs")
            net,opt=resumed,o2;step+=1
            print("OA_OWN_SEQUENCE_RECOVERY "+json.dumps({"kind":kind,"step":step,"midpointSha256":midpin,"exactNextStep":True}),flush=True)
    if initial==state_hash(net) or initialEncoder==state_hash(net.encoder) or not parity:raise ValueError("Missing actual learning/recovery")
    final=a.out/(kind+"-final.pt");pin=save(final,net,opt,step,kind,tokpin,datapin)
    score=evaluate(net,batch,tok);write(a.out/(kind+"-evaluation.json"),score)
    return {"kind":kind,"steps":step,"speechRows":12,"syntheticNoSpeechRows":2,"initialStateSha256":initial,"initialEncoderSha256":initialEncoder,"weightsSha256":state_hash(net),"checkpointSha256":pin,"interruptedCheckpointSha256":midpin,"exactNextStepRecovery":parity,"parameters":sum(p.numel() for p in net.parameters()),"metrics":metrics,"final":{k:v for k,v in score.items() if not k.endswith("Rows")},"elapsedSeconds":round(time.perf_counter()-start,2)}

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",required=True,action="store_true")
    for k in ("pilot","sources","cache","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    a.out.mkdir(parents=True,exist_ok=False)
    rows=prepare(a);tok=Tokenizer.learn([r[2] for r in rows])
    manifest={"schema":"oa-own-sequence-control-data-v1","canExecute":False,"heldTraining":False,"heldAudioDecoded":False,"testReserved":True,"pilotCorpusSha256":PILOT_CORPUS,"sourceSha256":PILOT_SOURCE,"sampleRate":16000,"melBands":80,"selected":[{"lang":r["lang"],"id":r["id"],"speaker":r["speaker"],"pcmSha256":r["pcmSha256"],"textSha256":r["textSha256"],"seconds":r["seconds"],"originalRate":rate,"featureSha256":sha_bytes(fs["native16"].numpy().astype("<f4").tobytes())} for r,rate,text,y,fs in rows]}
    write(a.out/"data-manifest.json",manifest);datapin=digest(a.out/"data-manifest.json")
    write(a.out/"tokenizer.json",{**tok.manifest(),"dataManifestSha256":datapin});tokpin=digest(a.out/"tokenizer.json")
    batch=data(rows,tok);models=[]
    for kind in ("ctc","joint"):
        m=run(a,kind,batch,tok,tokpin,datapin);models.append(m)
        write(a.out/"partial-comparison.json",{"canExecute":False,"promotionAllowed":False,"models":models})
    if models[0]["initialEncoderSha256"]!=models[1]["initialEncoderSha256"]:raise ValueError("Unmatched acoustic initialization")
    write(a.out/"comparison.json",{"schema":"oa-own-sequence-control-v1","diagnosticOnly":True,"canExecute":False,"promotionAllowed":False,"heldTraining":False,"heldAudioDecoded":False,"testReserved":True,"noExternalPretrainedModel":True,"tokenizerSha256":tokpin,"dataManifestSha256":datapin,"models":models,"limitations":"Matched 12-recording train-only memorization and acoustic grounding controls. Synthetic silence is not original human speech. No generalization, caller understanding, streaming endpoint, held accuracy or runtime acceptance claim. No scaling unless actual control and separate evaluation justify it."})
if __name__=="__main__":main()
