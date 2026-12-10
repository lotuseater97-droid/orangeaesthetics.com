"""Read the exact completed question/approved-response corpus, without regeneration."""
import hashlib,json
from pathlib import Path
from oa_sequence import np,digest,canonical_hash,BANDS,MAX_FRAMES
from oa_voice_math import MELS,BINS,MAX_FRAMES as VOICE_FRAMES
from oa_phrase_frontend import Frontend
from oa_phone_metrics import normalized

CORPUS_SHA="983ea61fbcc34d6b8a75aa676ece72e23c4700d0903d2f9a96edf1c419f2d56b"
FRONT_SHA="012ad00df83d29fe7e73088f26cf67e5bb3593ceae4c30d8163139594c12dcbb"
QUESTIONS_SHA="a91ae923fa1812567462d80edd69e3b56fe545c5a486be2accb9eb164557881d"
VOICES={"en":{"piper:en_US-ljspeech-medium:0","piper:en_GB-vctk-medium:0"},"es":{"piper:es_MX-ald-medium:0","piper:es_ES-sharvard-medium:0"}}
HELD_SOURCE={"piper:en_GB-vctk-medium:0","piper:es_ES-sharvard-medium:0"}
def key(lang,phones):
    return (lang,tuple(phones))
def split(lang,phones,voice):
    # Split by exact full phone sequence, not condition or voice variant.
    # Sources held for the new phrase task are not globally unseen: some
    # were present in the prior short-utterance model training.
    held=int(canonical_hash([lang,list(phones)])[:8],16)%5==0
    if voice in HELD_SOURCE:return "dev_source" if held else "excluded"
    return "dev_phrase" if held else "train"
class CompleteCorpus:
    def __init__(self,root,plan):
        self.root=Path(root);self.sha=digest(self.root/"manifest.json")
        if self.sha!=CORPUS_SHA:raise ValueError("Changed exact full phrase corpus")
        self.front=Frontend(Path(plan)/"frontend.json",FRONT_SHA);self.tokens=self.front.tokens
        if digest(Path(plan)/"questions.json")!=QUESTIONS_SHA:raise ValueError("Changed exact question plan")
        questions=json.loads((Path(plan)/"questions.json").read_text(encoding="utf8"))
        qmap={(r["lang"],r["text"]):r for r in questions}
        rmap={(r["lang"],c["text"]):c["phones"] for r in self.front.m["responses"] for c in r["chunks"]}
        m=json.loads((self.root/"manifest.json").read_text(encoding="utf8"))
        if m.get("synthetic") is not True or m.get("complete") is not True or m.get("schema")!="oa-full-question-response-native-v1" or m.get("frontendSha256")!=FRONT_SHA or m.get("questionsSha256")!=QUESTIONS_SHA or len(m["shards"])!=4:raise ValueError("Invalid completed corpus")
        self.shards=[];self.question={};self.response={};seen=set()
        for sm in m["shards"]:
            ident=sm["identity"];lang=ident["lang"];voice=ident["voice"]
            if voice not in VOICES.get(lang,set()) or voice in seen or ident["frontendSha256"]!=FRONT_SHA or sm.get("complete") is not True:raise ValueError("Invalid source profile")
            seen.add(voice);p=self.root/"shards"/canonical_hash(ident)
            if p.is_symlink() or json.loads((p/"manifest.json").read_text(encoding="utf8"))!=sm:raise ValueError("Changed shard manifest")
            for name in ("native.pcm","rows.json","frames.npy","mel.npy","linear.npy"):
                f=p/name
                if f.is_symlink() or not 0<f.stat().st_size<=180*1024*1024 or digest(f)!=sm["files"][name]:raise ValueError("Changed full phrase shard: "+name)
            rows=json.loads((p/"rows.json").read_text(encoding="utf8"));arrays=[np.load(p/n,mmap_mode="r",allow_pickle=False) for n in ("frames.npy","mel.npy","linear.npy")]
            for a,shape in zip(arrays,((sm["questionFrames"],BANDS),(sm["responseFrames"],MELS),(sm["responseFrames"],BINS))):
                if a.shape!=shape or a.dtype!=np.float16 or not np.isfinite(a).all():raise ValueError("Invalid full phrase array")
            if len(rows)!=sm["utterances"]:raise ValueError("Changed row count")
            k=len(self.shards);self.shards.append((rows,arrays,lang,voice,p))
            native=foff=soff=0;local=set();qn=rn=0
            with (p/"native.pcm").open("rb") as f:
                for i,r in enumerate(rows):
                    text=r["text"];phones=r["phones"];kind=r["kind"]
                    if (kind,text) in local or not 1<=len(phones)<=180 or any(type(t) is not int or not 2<=t<len(self.tokens) for t in phones):raise ValueError("Invalid phrase identity")
                    local.add((kind,text));n=r["nativeBytes"];rate=r["nativeRate"]
                    if type(n) is not int or not 8000<=rate<=48000 or not 0<n<=rate*16 or n%2 or r["nativeOffset"]!=native:raise ValueError("Invalid native range")
                    raw=f.read(n)
                    if len(raw)!=n or hashlib.sha256(raw).hexdigest()!=r["nativeSha256"]:raise ValueError("Changed native audio")
                    native+=n;part=split(lang,phones,voice)
                    if kind=="question":
                        expected=qmap.get((lang,text))
                        if expected is None or expected["phones"]!=phones or expected["labels"]!=r["labels"] or r["listenerCompatible"] is not True:raise ValueError("Changed complete question labels")
                        if [c["condition"] for c in r["conditions"]]!=["clean","phone12db"]:raise ValueError("Changed question conditions")
                        need=len(phones)+sum(a==b for a,b in zip(phones,phones[1:]))
                        for j,c in enumerate(r["conditions"]):
                            n=c["frames"]
                            if c["offset"]!=foff or not 1<=n<=MAX_FRAMES or (n+1)//2<need:raise ValueError("Invalid question feature range")
                            foff+=n;qn+=1
                            if part!="excluded":self.question.setdefault((lang,part),[]).append((k,i,j))
                    elif kind=="response":
                        if rmap.get((lang,text))!=phones or r["conditions"] or r["spectralOffset"]!=soff or not 2<=r["spectralFrames"]<=VOICE_FRAMES:raise ValueError("Changed approved response target")
                        soff+=r["spectralFrames"];rn+=1
                        if part!="excluded":self.response.setdefault((lang,part),[]).append((k,i))
                    else:raise ValueError("Unknown phrase type")
            if (native,foff,soff,qn,rn)!=((p/"native.pcm").stat().st_size,sm["questionFrames"],sm["responseFrames"],sm["questionRows"],sm["responseRows"]):raise ValueError("Incomplete phrase shard")
        if seen!=set.union(*VOICES.values()) or sum(len(x[0]) for x in self.shards)!=1068:raise ValueError("Incomplete full corpus")
        expected={(l,s) for l in VOICES for s in ("train","dev_phrase","dev_source")}
        if set(self.question)!=expected or set(self.response)!=expected:raise ValueError("Missing development groups")
    def qexample(self,loc):
        k,i,j=loc;rows,(f,_,_),lang,voice,_=self.shards[k];r=rows[i];c=r["conditions"][j];a=c["offset"]
        return np.asarray(f[a:a+c["frames"]],dtype=np.float32),{**r,"lang":lang,"voice":voice,"condition":c["condition"],"label":"__unknown__"}
    def rexample(self,loc):
        k,i=loc;rows,(_,m,l),lang,voice,_=self.shards[k];r=rows[i];a=r["spectralOffset"];n=r["spectralFrames"]
        return {**r,"lang":lang,"voice":voice,"phrase":r["text"]},np.asarray(m[a:a+n],dtype=np.float32),np.asarray(l[a:a+n],dtype=np.float32)
