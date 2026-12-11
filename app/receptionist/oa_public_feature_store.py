"""Sealed, reusable public-ASR feature shards; no raw audio or runtime authority.

Store little-endian float32 feature matrices and explicit offsets/targets.
Verify every indexed file and source/split identity before training. A
partial directory is never a valid corpus. Memory-map bounded shards.
"""
import bisect, hashlib, json, math, os, shutil
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from oa_sequence import np, BANDS, canonical_hash, digest
from oa_human_corpus import ALPHABET, LANGS, MAX_PUBLIC_SECONDS, need

SCHEMA="oa-public-feature-store-v1"
PARTS=("train","validation")
CHUNK_ROWS=64
MAX_FRAMES=math.ceil(MAX_PUBLIC_SECONDS*100)+2

def sha_array(a):
    return hashlib.sha256(a.tobytes(order="C")).hexdigest()

def write_json(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding="utf8")

def feature(f,expected,seq,p):
    if f.dtype!=np.dtype("<f4") or f.ndim!=2 or f.shape[1]!=BANDS or not 1<=len(f)<=MAX_FRAMES or not np.isfinite(f).all() or float(f.min())< -1.001 or float(f.max())>1.001:
        raise ValueError("Invalid stored acoustic frame matrix")
    if sha_array(f)!=expected or max(need(seq),need(p))>(len(f)+1)//2:raise ValueError("Changed feature or CTC alignment")
    return f

def validate_row(f,tf,y,p,r,key,tokens):
    if (r["lang"],r["part"])!=key or not r["id"] or not r["speaker"] or not 1<=float(r["seconds"])<=MAX_PUBLIC_SECONDS:
        raise ValueError("Changed source or split identity")
    if not y or any(type(i) is not int or not 1<=i<len(ALPHABET) for i in y) or any(type(i) is not int or not 2<=i<len(tokens) for i in p):
        raise ValueError("Invalid target inventory")
    if canonical_hash("".join(ALPHABET[i] for i in y))!=r["textSha256"] or bool(p)!=r["weakPhoneAvailable"]:
        raise ValueError("Changed transcript or weak phone identity")
    feature(f,r["featureSha256"],y,p)
    if tf is None:
        if r["telephoneFeatureSha256"] is not None:raise ValueError("Missing telephone feature")
    else:
        feature(tf,r["telephoneFeatureSha256"],y,p)

class WriterGroup:
    def __init__(self,root,key,tokens):
        self.root=root;self.key=key;self.tokens=tokens;self.pending=[];self.entries=[];self.count=0
        self.seconds=0.;self.speakers=set();self.weak=0;self.phone=0
    def __len__(self):return self.count
    def append(self,row):
        f,tf,y,p,r=row
        validate_row(f,tf,y,p,r,self.key,self.tokens)
        self.pending.append(row);self.count+=1;self.seconds+=r["seconds"];self.speakers.add(r["speaker"]);self.weak+=bool(p);self.phone+=tf is not None
        if len(self.pending)>=CHUNK_ROWS:self.flush()
    def flush(self):
        if not self.pending:return
        n=len(self.entries);name="%s-%s-%06d"%(*self.key,n);folder=self.root/name
        folder.mkdir(exist_ok=False)
        clean=[];phone=[];rows=[];c=0;t=0
        for f,tf,y,p,r in self.pending:
            a=len(f);b=0 if tf is None else len(tf)
            rows.append({"record":r,"chars":y,"phones":p,"clean":[c,a],"telephone":[t,b]})
            clean.append(f);c+=a
            if tf is not None:phone.append(tf);t+=b
        np.save(folder/"clean.npy",np.concatenate(clean).astype("<f4",copy=False),allow_pickle=False)
        np.save(folder/"telephone.npy",np.concatenate(phone).astype("<f4",copy=False) if phone else np.zeros((0,BANDS),dtype="<f4"),allow_pickle=False)
        write_json(folder/"rows.json",rows)
        self.entries.append({"name":name,"rows":len(rows),"files":{x:digest(folder/x) for x in ("clean.npy","telephone.npy","rows.json")}})
        self.pending.clear()
    def stats(self):
        return {"rows":self.count,"speakers":len(self.speakers),"hours":self.seconds/3600,"weakPhoneRows":self.weak,"telephoneRows":self.phone}

class Writer:
    def __init__(self,root,identity,tokens):
        self.root=Path(root);self.tmp=self.root.with_name(self.root.name+".building")
        if self.root.exists() or self.tmp.exists():raise ValueError("Refuse existing or incomplete feature store")
        self.tmp.mkdir(parents=True,exist_ok=False)
        self.identity=identity;self.tokens=tokens
        self.groups={(l,p):WriterGroup(self.tmp,(l,p),tokens) for l in LANGS for p in PARTS}
    def seal(self,report):
        for group in self.groups.values():group.flush()
        write_json(self.tmp/"corpus-manifest.json",report)
        index={"schema":SCHEMA,"publicHumanASROnly":True,"diagnosticOnly":True,"canExecute":False,"identity":self.identity,"corpusManifestSha256":digest(self.tmp/"corpus-manifest.json"),"groups":{":".join(k):v.entries for k,v in self.groups.items()}}
        write_json(self.tmp/"index.json",index)
        (self.tmp/"index.sha256").write_text(digest(self.tmp/"index.json")+"\n",encoding="ascii")
        self.tmp.rename(self.root)

class Group:
    def __init__(self,store,key,entries,expected_records):
        self.store=store;self.key=key;self.entries=entries;self.ends=[];self.metadata=[]
        n=0;actual=[]
        for i,e in enumerate(entries):
            expected="%s-%s-%06d"%(*key,i)
            if e["name"]!=expected or not 1<=e["rows"]<=CHUNK_ROWS or set(e["files"])!={"clean.npy","telephone.npy","rows.json"}:raise ValueError("Changed shard identity")
            folder=store.root/e["name"]
            if folder.is_symlink() or not folder.is_dir():raise ValueError("Invalid shard directory")
            for name,h in e["files"].items():
                f=folder/name
                if f.is_symlink() or not f.is_file() or digest(f)!=h:raise ValueError("Changed feature shard payload")
            meta=json.loads((folder/"rows.json").read_text(encoding="utf8"))
            if len(meta)!=e["rows"]:raise ValueError("Changed shard row count")
            n+=len(meta);self.ends.append(n);self.metadata.append(meta)
            actual.extend(r["record"] for r in meta)
            # Verify exact contiguous offsets, shapes and row content once.
            c,t=store.arrays(e["name"])
            ci=ti=0
            for m in meta:
                a,b=m["clean"];x,y=m["telephone"]
                if a!=ci or x!=ti or not 1<=b<=MAX_FRAMES or not 0<=y<=MAX_FRAMES or a+b>len(c) or x+y>len(t):raise ValueError("Invalid shard offsets")
                validate_row(c[a:a+b],t[x:x+y] if y else None,m["chars"],m["phones"],m["record"],key,store.tokens)
                ci+=b;ti+=y
            if ci!=len(c) or ti!=len(t):raise ValueError("Unindexed feature frames")
        if actual!=expected_records:raise ValueError("Changed manifest row order")
    def __len__(self):return self.ends[-1] if self.ends else 0
    def __getitem__(self,i):
        if i<0:i+=len(self)
        if not 0<=i<len(self):raise IndexError(i)
        n=bisect.bisect_right(self.ends,i);j=i-(self.ends[n-1] if n else 0)
        m=self.metadata[n][j];c,t=self.store.arrays(self.entries[n]["name"])
        a,b=m["clean"];x,y=m["telephone"]
        return c[a:a+b],t[x:x+y] if y else None,m["chars"],m["phones"],m["record"]
    def __iter__(self):
        for i in range(len(self)):yield self[i]

class Reader:
    def __init__(self,root,identity,tokens,expected_index=None):
        self.root=Path(root);self.tokens=tokens
        if self.root.is_symlink() or not self.root.is_dir():raise ValueError("Invalid feature store root")
        for name in ("index.json","index.sha256","corpus-manifest.json"):
            if (self.root/name).is_symlink() or not (self.root/name).is_file():raise ValueError("Missing store manifest")
        h=digest(self.root/"index.json")
        if (self.root/"index.sha256").read_text(encoding="ascii").strip()!=h or expected_index is not None and expected_index!=h:raise ValueError("Changed store index")
        self.index=json.loads((self.root/"index.json").read_text(encoding="utf8"))
        if self.index.get("schema")!=SCHEMA or self.index.get("publicHumanASROnly") is not True or self.index.get("diagnosticOnly") is not True or self.index.get("canExecute") is not False or self.index["identity"]!=identity:raise ValueError("Wrong feature store lineage")
        if digest(self.root/"corpus-manifest.json")!=self.index["corpusManifestSha256"]:raise ValueError("Changed corpus manifest")
        self.report=json.loads((self.root/"corpus-manifest.json").read_text(encoding="utf8"))
        if self.report.get("publicHumanASROnly") is not True or self.report.get("testReserved") is not True or self.report.get("testAudioDecoded") is not False or self.report["sourceManifestSha256"]!=identity["sourceManifestSha256"]:raise ValueError("Changed public corpus boundary")
        records=defaultdict(list);speakers=defaultdict(set);audio={};texts=defaultdict(set);ids=set()
        approved={(s["lang"],s["partition"],s["sha256"]) for s in self.report["sources"]["sources"]}
        for r in self.report["records"]:
            k=(r["lang"],r["part"]);rid=(r["lang"],r["id"])
            if k not in {(l,p) for l in LANGS for p in PARTS} or rid in ids or (*k,r["sourceSha256"]) not in approved:raise ValueError("Unapproved or duplicate source row")
            ids.add(rid);records[k].append(r);speakers[k].add(r["speaker"]);texts[k].add(r["textSha256"])
            if r["pcmSha256"] in audio:raise ValueError("Duplicate public PCM")
            audio[r["pcmSha256"]]=k
        for l in LANGS:
            if speakers[(l,"train")]&speakers[(l,"validation")] or texts[(l,"train")]&texts[(l,"validation")]:raise ValueError("Public split leakage")
        if set(self.index["groups"])!={l+":"+p for l in LANGS for p in PARTS}:raise ValueError("Incomplete feature group set")
        self.groups={(l,p):Group(self,(l,p),self.index["groups"][l+":"+p],records[(l,p)]) for l in LANGS for p in PARTS}
        for k,g in self.groups.items():
            rr=records[k];s=self.report["selected"][":".join(k)]
            if s["rows"]!=len(g) or s["speakers"]!=len(speakers[k]) or not math.isclose(s["hours"],sum(r["seconds"] for r in rr)/3600,rel_tol=1e-10) or s["weakPhoneRows"]!=sum(r["weakPhoneAvailable"] for r in rr) or s["telephoneRows"]!=sum(r["telephoneFeatureSha256"] is not None for r in rr):
                raise ValueError("Changed distinct original speech totals")
    @lru_cache(maxsize=4)
    def arrays(self,name):
        folder=self.root/name
        x=np.load(folder/"clean.npy",mmap_mode="r",allow_pickle=False);y=np.load(folder/"telephone.npy",mmap_mode="r",allow_pickle=False)
        if any(z.dtype!=np.dtype("<f4") or z.ndim!=2 or z.shape[1]!=BANDS or len(z)>CHUNK_ROWS*MAX_FRAMES for z in (x,y)):
            raise ValueError("Invalid shard matrix")
        return x,y
