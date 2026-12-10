"""Save exact acoustic optimizer archives to owner-selected local storage.

Requires an already authenticated GitHub CLI account with repository access.
No new storage, credentials in arguments/logs, uploading, or training.
"""
import argparse,hashlib,json,subprocess
from pathlib import Path
REPO="lotuseater97-droid/orangeaesthetics.com"
ARTIFACTS=[
    {"run":48508647415,"id":16385264099,"name":"oa-sequence-training-checkpoint","sha256":"93035c5123003b8886fd7c3085dc4b0db611e44f936fa29479a255cc879ce021","step":192},
    {"run":48511275792,"id":16390413478,"name":"oa-sequence-more-checkpoint","sha256":"3f45499e4bd225279e43950c112643a6550f0eec7ae16883711d57c9d2623af0","step":1024},
    {"run":48521164429,"id":16392632294,"name":"oa-align-checkpoint","sha256":"3ca0ac21040165fa5ae90ad2f3f481c8727a89575591cf216d3dc7de4ef782b1","step":384},
]
def sha(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def verify(folder,artifact):
    p=folder/"checkpoint.pt";m=folder/"checkpoint.json"
    if p.is_symlink() or m.is_symlink() or not p.is_file() or not m.is_file():raise ValueError("Missing exact optimizer files")
    row=json.loads(m.read_text(encoding="utf8"))
    if row.get("sha256")!=artifact["sha256"] or row.get("step")!=artifact["step"] or sha(p)!=artifact["sha256"]:raise ValueError("Optimizer checkpoint hash/step mismatch")
    return {"bytes":p.stat().st_size,"sha256":artifact["sha256"],"step":artifact["step"],"run":artifact["run"],"artifact":artifact["id"]}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--destination",type=Path,required=True)
    a=p.parse_args();root=a.destination.resolve();root.mkdir(parents=True,exist_ok=True);saved=[]
    for art in ARTIFACTS:
        folder=root/str(art["run"])/art["name"]
        if not folder.exists():
            folder.parent.mkdir(parents=True,exist_ok=True)
            # Verify exact ID/name and availability using existing gh auth.
            raw=subprocess.check_output(["gh","api",f"repos/{REPO}/actions/artifacts/{art['id']}"],text=True)
            metadata=json.loads(raw)
            if metadata.get("id")!=art["id"] or metadata.get("name")!=art["name"] or metadata.get("expired") is not False or metadata.get("workflow_run",{}).get("id")!=art["run"]:raise ValueError("Changed or expired GitHub artifact")
            tmp=folder.with_name(folder.name+".partial")
            if tmp.exists():raise ValueError("Previous partial download exists; inspect and remove only that partial directory before retry")
            subprocess.run(["gh","run","download",str(art["run"]),"--repo",REPO,"--name",art["name"],"--dir",str(tmp)],check=True)
            verify(tmp,art);tmp.rename(folder)
        result=verify(folder,art);saved.append(result);print("VERIFIED",folder,result["sha256"],flush=True)
    (root/"optimizer-recovery-verified.json").write_text(json.dumps({"synthetic":True,"verified":saved},indent=2),encoding="utf8")
if __name__=="__main__":main()
