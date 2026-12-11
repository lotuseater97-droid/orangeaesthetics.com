"""Learn independent bilingual subword language models from exact train text."""
import argparse,json,math,time
from pathlib import Path
from oa_public_text_mask_data import load,write
from oa_public_language_decoder import inventory,sequences,Ngram,NeuralLM,batch_lm,nll,ngram_nll,torch,nn,np
from oa_human_corpus import LANGS
from oa_sequence import digest
EPOCHS=8
SEED=20261312

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--public-human-asr-only",action="store_true",required=True)
    for k in ("data","out"):p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2);torch.set_num_interop_threads(1);torch.manual_seed(SEED)
    m=load(a.data);texts=json.loads((a.data/"transcripts.json").read_text(encoding="utf8"));pieces=inventory(texts)
    a.out.mkdir(parents=True,exist_ok=False);write(a.out/"subwords.json",pieces.table)
    report={};start=time.perf_counter()
    for i,l in enumerate(LANGS):
        train=sequences(texts,pieces,"train",l);held=sequences(texts,pieces,"validation",l);size=len(pieces.table[l])
        if len(train)!=m["counts"][l+":train"]["textRows"] or len(held)!=m["counts"][l+":validation"]["textRows"] or not train or not held:raise ValueError("Changed train/validation text coverage")
        ng=Ngram(size,train);write(a.out/(l+"-ngram.json"),ng.serialized())
        model=NeuralLM(size);opt=torch.optim.AdamW(model.parameters(),lr=.002,weight_decay=.001)
        before=nll(model,held);baseline=ngram_nll(ng,held);rng=np.random.default_rng(SEED+i);steps=0;seen=set();initial={k:v.clone() for k,v in model.state_dict().items()}
        for epoch in range(EPOCHS):
            order=rng.permutation(len(train));losses=[];model.train()
            for j in range(0,len(order),24):
                ix=order[j:j+24].tolist();seen.update(ix);x,y=batch_lm([train[k] for k in ix],size)
                z=model(x);loss=nn.functional.cross_entropy(z.transpose(1,2),y,ignore_index=0)
                if not bool(torch.isfinite(loss)):raise ValueError("Nonfinite language objective")
                opt.zero_grad(set_to_none=True);loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5.,error_if_nonfinite=True);opt.step();steps+=1;losses.append(float(loss.detach()))
            print("OA_PUBLIC_LM_EPOCH "+json.dumps({"lang":l,"epoch":epoch+1,"steps":steps,"meanLoss":sum(losses)/len(losses),"distinct":len(seen)}),flush=True)
        if len(seen)!=len(train) or all(torch.equal(v,model.state_dict()[k]) for k,v in initial.items()):raise ValueError("No genuine complete train learning")
        after=nll(model,held)
        w=a.out/(l+"-weights.pt");c=a.out/(l+"-checkpoint.pt")
        torch.save(model.state_dict(),w);torch.save({"model":model.state_dict(),"optimizer":opt.state_dict(),"epoch":EPOCHS,"steps":steps,"torchRng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"sourceManifestSha256":digest(a.data/"manifest.json"),"subwordsSha256":digest(a.out/"subwords.json"),"lang":l,"canExecute":False},c)
        report[l]={"trainRows":len(train),"heldRows":len(held),"trainSubwordTokens":sum(len(s)+1 for s in train),"steps":steps,"epochs":EPOCHS,"parameters":sum(p.numel() for p in model.parameters()),"before":before,"ngram":baseline,"after":after,"weightsSha256":digest(w),"checkpointSha256":digest(c),"ngramSha256":digest(a.out/(l+"-ngram.json"))}
    result={"schema":"oa-independent-public-language-v1","publicHumanASROnly":True,"canExecute":False,"diagnosticOnly":True,"testReserved":True,"promotionAllowed":False,"sourceManifestSha256":digest(a.data/"manifest.json"),"subwordsSha256":digest(a.out/"subwords.json"),"newOriginalHours":0,"languages":report,"elapsedSeconds":round(time.perf_counter()-start,2),"limitations":"Train-derived text only, no audio recognition claim. Held transcript next-token metrics are not WER. CTC prefix decoder tested separately, requires frozen same-audio comparison before integration."}
    write(a.out/"manifest.json",result);print("OA_PUBLIC_LM_RESULT "+json.dumps(result),flush=True)
if __name__=="__main__":main()
