"""Fetch only explicitly pinned successful workflow artifacts.
Bounded waiting and byte-verified extraction, no untrusted archive paths."""
import argparse,hashlib,io,json,os,time,urllib.request,urllib.error,zipfile
from pathlib import Path,PurePosixPath
RUNS={
 "combined":(48847184424,"66d65d880321d6bf931ec55f2519e03404635e96","oa-public-combined-learning"),
 "clinic":(48847467058,"52ac55be0b3f05f06b22c98be028fb0c828a6f0b","oa-public-combined-clinic-comparison"),
 "fifth":(48847309004,"14acf69ac83d8fdadd4522d8832defff77059ba8","oa-public-fifth-acquisition-receipt"),
 "next":(48852375937,"7570eefb0060afa0015446ab3bf79523f02a6c4a","oa-public-next-learning"),
 "fifthClinic":(48911107875,"ee5675484ec39b2c90633722c5c1b4e6280ca8c1","oa-public-fifth-clinic-comparison"),
 "lexical":(48911186080,"bd1d0c65b1d5fcdc2a9c97b9351939599a36804e","oa-public-lexical-learning"),
 "lexicalClinic":(48923123428,"106576e469787c61879ef5aca57c62bf70a21ba4","oa-public-lexical-clinic-comparison"),
 "sixthEn":(48911107810,"ee5675484ec39b2c90633722c5c1b4e6280ca8c1","oa-public-sixth-language-receipt-en"),
 "sixthEs":(48911107810,"ee5675484ec39b2c90633722c5c1b4e6280ca8c1","oa-public-sixth-language-receipt-es"),
 "sixthLearning":(48936165803,"2f3deabc7a10fd69ec2c2658ea2f07386f398111","oa-public-sixth-learning"),
 "eighthEnglish":(48936615321,"914b306d16d17ae8a1ecadb7db305d29f5736f58","oa-public-eighth-language-receipt-en"),
 "sixthIndependent":(48938217325,"d6f1ddcbdd46f7907ec150b3814da92e35dfc746","oa-public-sixth-independent-comparison")}
LIMIT=100*1024*1024
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
def main():
    p=argparse.ArgumentParser();p.add_argument("--out",type=Path,required=True);a=p.parse_args()
    base="https://api.github.com/repos/"+os.environ["GITHUB_REPOSITORY"]
    if os.environ["GITHUB_REPOSITORY"]!="lotuseater97-droid/orangeaesthetics.com":raise ValueError("Changed repository")
    headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"],"Accept":"application/vnd.github+json","User-Agent":"oa-exact-dependencies"}
    def get(path): 
        with urllib.request.urlopen(urllib.request.Request(base+path,headers=headers),timeout=30) as r:return json.load(r)
    for _ in range(360):
        pending=[]
        for key,(rid,sha,name) in RUNS.items():
            r=get("/actions/runs/"+str(rid))
            if r["head_sha"]!=sha or r["head_branch"]!="feature/receptionist":raise ValueError("Changed dependency source "+key)
            if r["status"]!="completed":pending.append(key)
            elif r["conclusion"]!="success":raise ValueError("Unsuccessful dependency "+key)
        if not pending:break
        time.sleep(30)
    else:raise TimeoutError("Dependency time bound")
    a.out.mkdir(parents=True,exist_ok=False);proof={}
    for key,(rid,sha,name) in RUNS.items():
        found=[x for x in get("/actions/runs/"+str(rid)+"/artifacts?per_page=100")["artifacts"] if x["name"]==name and not x["expired"]]
        if len(found)!=1:raise ValueError("Missing unique exact artifact "+key)
        art=found[0];req=urllib.request.Request(base+"/actions/artifacts/"+str(art["id"])+"/zip",headers=headers)
        try:
            with urllib.request.build_opener(NoRedirect()).open(req,timeout=60) as r:raw=r.read(LIMIT+1)
        except urllib.error.HTTPError as exc:
            loc=exc.headers.get("Location","")
            if exc.code not in (301,302,303,307,308) or not loc.startswith("https://"):raise
            with urllib.request.urlopen(loc,timeout=120) as r:raw=r.read(LIMIT+1)
        h=hashlib.sha256(raw).hexdigest()
        if len(raw)>LIMIT or art.get("digest")!="sha256:"+h:raise ValueError("Changed service ZIP digest "+key)
        root=a.out/key;root.mkdir();files={}
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if sum(i.file_size for i in z.infolist())>2*LIMIT or len(z.infolist())>1000:raise ValueError("Unbounded ZIP")
            for i in z.infolist():
                namepath=PurePosixPath(i.filename)
                if i.is_dir():continue
                if namepath.is_absolute() or ".." in namepath.parts or "\\" in i.filename or len(namepath.parts)!=1 or i.filename in files:raise ValueError("Invalid artifact path")
                data=z.read(i);(root/i.filename).write_bytes(data);files[i.filename]=hashlib.sha256(data).hexdigest()
        proof[key]={"run":rid,"source":sha,"artifact":art["id"],"zipSha256":h,"files":files}
    (a.out/"proof.json").write_text(json.dumps(proof,indent=2))
    print("OA_PUBLIC_NEXT_DEPENDENCIES "+json.dumps({k:{a:b for a,b in v.items() if a!="files"} for k,v in proof.items()}),flush=True)
if __name__=="__main__":main()
