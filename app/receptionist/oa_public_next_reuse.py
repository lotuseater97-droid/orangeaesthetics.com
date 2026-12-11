"""Exact sealed feature reuse. Trust only the externally pinned store index.
No raw recordings, no cache fallbacks on corrupt files, no tolerance."""
import json
from pathlib import Path
from oa_public_feature_store import Reader
from oa_sequence import digest
def reopen(root,tokens,pin,identity):
    root=Path(root)
    if digest(root/"index.json")!=pin:raise ValueError("Changed cached index")
    return Reader(root,identity,tokens,pin)
def reusable(root,tokens,parent,prefix,pin,builder):
    path=parent/(prefix+"-index.json")
    if digest(path)!=pin:raise ValueError("Changed retained index "+prefix)
    idx=json.loads(path.read_text())
    if digest(parent/(prefix+"-corpus-manifest.json"))!=idx["corpusManifestSha256"]:raise ValueError("Changed retained corpus "+prefix)
    if root.exists():r=reopen(root,tokens,pin,idx["identity"])
    else:r=builder()
    if digest(r.root/"index.json")!=pin or digest(r.root/"corpus-manifest.json")!=idx["corpusManifestSha256"]:raise ValueError("Exact reconstruction differs "+prefix)
    print("OA_PUBLIC_NEXT_STORE "+json.dumps({"prefix":prefix,"index":pin,"rows":sum(len(g) for g in r.groups.values())}),flush=True)
    return r

def choose_parent(p,c,clinic):
    # Diagnostic development cohorts, never official test. Fixed selection
    # criterion; does not alter learned weights or operational eligibility.
    decisions={}
    for lang in ("en","es"):
        keys=[lang+":clean",lang+":telephone"]
        def vals(m):return [sum(m[k]["sentenceAR"][s] for k in keys) for s in ("wordEdits","unfinished")]
        prev,after=vals(p["after"]),vals(c["after"])
        def clinic_vals(name):
            g=[v for k,v in clinic["groups"].items() if k.startswith(lang+":") and k.endswith(":"+name+":sentenceAR")]
            if not g:raise ValueError("Missing independent clinic cohort")
            return [sum(v[s] for v in g) for s in ("wordEdits","unfinished")]
        b,a=clinic_vals("second2880"),clinic_vals("combinedCandidate")
        decisions[lang]={"humanBefore":prev,"humanAfter":after,"clinicBefore":b,"clinicAfter":a,"pass":all(y<=x for x,y in zip(prev+b,after+a))}
    use=all(v["pass"] for v in decisions.values())
    return use,decisions
