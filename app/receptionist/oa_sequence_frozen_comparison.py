"""Frozen evaluation of the exact successful independent sequence control arms.
No training, reference-conditioned generation, or test decoding. Select the
numerical profile using twelve train originals and hash equality ONLY.
"""
import argparse,json,os,subprocess,sys,tempfile
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np
import torch
from oa_human_corpus import LANGS,digest,canonical_hash,telephone,textnorm
from oa_whisper_frontend_probe import features,sha_bytes,state_hash,write,PILOT_CORPUS,PILOT_SOURCE
from oa_whisper_pilot_learning import immutable,scan,pad,read
from oa_whisper_pilot_profile import KEYS,candidates,environment,exact_match
from oa_own_sequence_model import Tokenizer,Recognizer,generate,MAX_DECODE
from oa_own_sequence_control import scores
from oa_acoustic_first_model import decode
COMPARISON="c1a745ee8d2de302e95612ef782d90942da77bfb835597eaaccf6ceb267b0aef"
DATA="376fa26e0d62442ceb315e03e3bc39c153314fa88baadb60df805495cd139b2d"
TOKENIZER="d81955aaf9dc9ee70c921be21f7dc4a5c7bbe996ce5949b82cdf7f444771312e"
PINS={"ctc":("6f897bb67652eaea94ee053960511889a39d8e67a7a8f643faa124c2733b0393","b330bc85030fab7b5932a73a55e5515ec76e43c4735654c91b562d9d20d3fab8"),"joint":("95df54654a11cb2e3f0033fdb82dac1fae5df8daf1e2f538af507e5f8a697d31","f509e863d84afc1dc837d1bebca73b390b959a996295e45b12271e5f4c8c420a")}

def receipt(a):
    for n,pin in (("comparison.json",COMPARISON),("data-manifest.json",DATA),("tokenizer.json",TOKENIZER)):
        if digest(a.parent/n)!=pin:raise ValueError("Changed own sequence receipt")
    c=read(a.parent/"comparison.json");d=read(a.parent/"data-manifest.json");t=read(a.parent/"tokenizer.json")
    if (c["heldTraining"] is not False or c["heldAudioDecoded"] is not False or c["testReserved"] is not True or c["noExternalPretrainedModel"] is not True or c["canExecute"] is not False or c["promotionAllowed"] is not False or
        c["dataManifestSha256"]!=DATA or c["tokenizerSha256"]!=TOKENIZER or d["heldTraining"] is not False or d["heldAudioDecoded"] is not False or d["testReserved"] is not True or d["canExecute"] is not False or
        d["pilotCorpusSha256"]!=PILOT_CORPUS or d["sourceSha256"]!=PILOT_SOURCE or len(d["selected"])!=12 or t["trainingOnly"] is not True or t["externalTokenizer"] is not False or t["dataManifestSha256"]!=DATA):
        raise ValueError("Changed sequence control split or provenance")
    tok=Tokenizer(t["merges"])
    if tok.manifest()["pieces"]!=t["pieces"]:raise ValueError("Changed tokenizer vocabulary")
    for kind,(pin,weight) in PINS.items():
        models=[m for m in c["models"] if m["kind"]==kind]
        if len(models)!=1:raise ValueError("Missing control arm")
        m=models[0]
        if (m["steps"]!=512 or m["speechRows"]!=12 or m["exactNextStepRecovery"] is not True or m["final"]["ctcGate"] is not True or
            (kind=="joint" and m["final"]["jointGate"] is not True) or m["checkpointSha256"]!=pin or m["weightsSha256"]!=weight or digest(a.parent/(kind+"-final.pt"))!=pin):
            raise ValueError("Unverified exact own sequence parent")
    return d,tok

def profile(a):
    d,_=receipt(a);_,cfg,train=immutable(a);by={(r["lang"],r["id"]):r for r in train}
    selected=[by[(r["lang"],r["id"])] for r in d["selected"]];expected=[r["featureSha256"] for r in d["selected"]]
    if len({(r["lang"],r["id"]) for r in selected})!=12:raise ValueError("Duplicate train control")
    attempts=[];match=None
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);samples=[None]*12
        def consume(i,r,pcm,rate,t):
            c=d["selected"][i]
            if any(c[k]!=r[k] for k in ("lang","id","speaker","pcmSha256","textSha256","seconds")) or c["originalRate"]!=rate:raise ValueError("Changed own sequence original")
            (root/str(i)).write_bytes(pcm);samples[i]={"rate":rate}
        scan(a,cfg,selected,"train",consume);(root/"samples.json").write_text(json.dumps(samples))
        worker=Path(__file__).with_name("oa_whisper_pilot_profile.py")
        for env in candidates():
            try:
                q=subprocess.run([sys.executable,str(worker),"--probe",str(root),"native16"],env=environment(env),capture_output=True,text=True,timeout=90)
                observed=json.loads(q.stdout.splitlines()[-1]) if q.returncode==0 else []
                if not isinstance(observed,list):observed=[]
                n=sum(x==y for x,y in zip(expected,observed));attempts.append({"environment":env,"matchedRows":n,"returncode":q.returncode,"observedHashes":observed})
                if exact_match(expected,observed):match=env;break
            except (ValueError,IndexError,subprocess.TimeoutExpired) as e:attempts.append({"environment":env,"matchedRows":0,"error":type(e).__name__})
    a.out.mkdir(parents=True,exist_ok=True)
    write(a.out/"profile.json",{"schema":"oa-own-sequence-profile-v1","dataSha256":DATA,"comparisonSha256":COMPARISON,"expectedHashes":expected,"matchedHashes":expected if match is not None else None,"environment":match,"attempts":attempts,"trainRows":12,"heldRows":0,"canExecute":False})
    if match is None:raise ValueError("No exact own sequence feature profile; no evaluation")
    if os.environ.get("GITHUB_ENV"):
        with open(os.environ["GITHUB_ENV"],"a") as f:
            for k,v in match.items():f.write(k+"="+v+"\n")

def frozen(a,tok):
    models={}
    for kind,(pin,weight) in PINS.items():
        q=torch.load(a.parent/(kind+"-final.pt"),map_location="cpu",weights_only=True)
        if q["kind"]!=kind or q["step"]!=512 or q["tokenizerSha256"]!=TOKENIZER or q["dataSha256"]!=DATA or q["canExecute"] is not False or q["promotionAllowed"] is not False or q["stateSha256"]!=weight:raise ValueError("Changed sequence weights")
        net=Recognizer(kind,len(tok.pieces));net.load_state_dict(q["model"],strict=True);net.eval()
        if state_hash(net)!=weight:raise ValueError("Changed frozen tensor state")
        models[kind]=net
    return models

@torch.no_grad()
def score_group(models,tok,rows):
    results=[]
    for i in range(0,len(rows),4):
        b=rows[i:i+4];x,n=pad([r[0] for r in b])
        c=models["ctc"];j=models["joint"];_,_,lp,k=c.encoder(x,n);h,v,jlp,jk=j.encoder(x,n)
        ctc=decode(lp,k);joint_ctc=decode(jlp,jk);raw,done=generate(j.decoder,h,v)
        for row,ch,jh,seq,finished in zip(b,ctc,joint_ctc,raw,done):
            ar=tok.interpret(seq,finished)
            results.append({**row[2],"reference":row[1],"ctc":ch,"jointCtc":jh,"jointAr":ar["text"],"naturalEos":ar["finished"],"valid":ar["valid"],"predictedLanguage":ar["language"],"noSpeech":ar["noSpeech"]})
    stats={k:scores([r["reference"] for r in results],[r[k] for r in results]) for k in ("ctc","jointCtc","jointAr")}
    stats.update({"unfinished":sum(not r["naturalEos"] for r in results),"invalid":sum(not r["valid"] for r in results),"wrongLanguage":sum(r["predictedLanguage"]!=r["lang"] for r in results),"speechMisclassifiedAsNoSpeech":sum(r["noSpeech"] for r in results)})
    return stats,results

def evaluate(a):
    from oa_human_asr_train import CHALLENGE_PIN
    d,tok=receipt(a);p=read(a.out/"profile.json");env=p.get("environment");expected=[r["featureSha256"] for r in d["selected"]]
    if (p["schema"]!="oa-own-sequence-profile-v1" or p["dataSha256"]!=DATA or p["comparisonSha256"]!=COMPARISON or p["trainRows"]!=12 or p["heldRows"]!=0 or p["canExecute"] is not False or p["expectedHashes"]!=expected or not exact_match(expected,p["matchedHashes"] or []) or not isinstance(env,dict) or set(env)!=set(KEYS) or any(os.environ.get(k,"")!=v for k,v in env.items())):raise ValueError("Changed exact own sequence profile")
    models=frozen(a,tok);m,cfg,_=immutable(a);selected=[]
    for l in LANGS:selected.extend(sorted([r for r in m["records"] if r["lang"]==l and r["part"]=="validation"],key=lambda r:canonical_hash([r["id"],"fixed-human-dev-v1"]))[:160])
    if Counter(r["lang"] for r in selected)!={"en":160,"es":119}:raise ValueError("Changed human cohort")
    held=defaultdict(list)
    def consume(i,r,pcm,rate,t):
        for chan in ("clean","telephone"):
            if chan=="telephone":
                if r["telephoneFeatureSha256"] is None:continue
                raw=telephone(pcm,rate,int(canonical_hash([r["lang"],r["id"],"phone12db"])[:8],16));sr=8000
            else:raw=pcm;sr=rate
            f=features(raw,sr,"native16")
            held["human:"+r["lang"]+":"+chan].append((f,t,{"lang":r["lang"],"id":r["id"],"cohort":"human","condition":chan,"inputPcmSha256":sha_bytes(raw),"featureSha256":sha_bytes(f.numpy().astype("<f4").tobytes())}))
    scan(a,cfg,selected,"validation",consume);groups={};rows=[]
    for key,b in held.items():groups[key],q=score_group(models,tok,b);rows+=q
    if len(rows)!=558 or sum(v["ctc"]["words"] for v in groups.values())!=14280:raise ValueError("Incomplete human evaluation")
    for l in LANGS:
        root=getattr(a,"challenge_"+l);plan=read(root/"plan.json");old=read(root/"results.json")
        if digest(root/"plan.json")!=CHALLENGE_PIN[l] or len(plan)!=33 or old["failures"]:raise ValueError("Changed clinic cohort")
        refs={(r["text"],r["condition"]):r for r in old["rows"] if r["model"]=="current" and r["decoder"]=="AR"}
        if len(refs)!=66:raise ValueError("Incomplete retained clinic references")
        for chan in ("clean","phone12db"):
            batch=[]
            for i,r in enumerate(plan):
                raw=(root/f"{i}-{chan}.pcm").read_bytes();ref=refs[r["text"],chan]
                if sha_bytes(raw)!=ref["pcmSha256"] or ref["phones"]!=r["phones"]:raise ValueError("Changed clinic PCM")
                f=features(raw,8000,"native16")
                batch.append((f,textnorm(r["text"]),{"lang":l,"id":str(i),"cohort":"clinic","condition":chan,"inputPcmSha256":sha_bytes(raw),"featureSha256":sha_bytes(f.numpy().astype("<f4").tobytes())}))
            groups["clinic:"+l+":"+chan],q=score_group(models,tok,batch);rows+=q
    if len(rows)!=690 or sum(v["ctc"]["words"] for k,v in groups.items() if k.startswith("clinic:"))!=1056 or any(state_hash(net)!=PINS[k][1] for k,net in models.items()):raise ValueError("Incomplete immutable frozen evaluation")
    write(a.out/"evaluation.json",{"schema":"oa-own-sequence-frozen-comparison-v1","profileSha256":digest(a.out/"profile.json"),"parents":PINS,"tokenizerSha256":TOKENIZER,"heldTraining":False,"testReserved":True,"canExecute":False,"promotionAllowed":False,"maximumDecodeGuard":MAX_DECODE,"groups":groups,"rows":rows,"limitations":"Frozen twelve-recording control generalization check, not caller acceptance. The existing 128-token guard can yield unfinished hypotheses; no forced EOS, no held tuning."})
    print("OA_OWN_SEQUENCE_FROZEN",json.dumps(groups),flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument("--public-human-asr-only",action="store_true",required=True);p.add_argument("--phase",choices=("profile","evaluate"),required=True)
    for k in ("pilot","sources","parent","cache","out"):p.add_argument("--"+k,type=Path,required=True)
    for k in ("challenge_en","challenge_es"):p.add_argument("--"+k,type=Path)
    a=p.parse_args();torch.set_num_threads(3);torch.set_num_interop_threads(1);torch.use_deterministic_algorithms(True)
    if a.phase=="profile":profile(a)
    else:
        if a.challenge_en is None or a.challenge_es is None:raise ValueError("Separate frozen evaluation artifacts required")
        evaluate(a)
if __name__=="__main__":main()
