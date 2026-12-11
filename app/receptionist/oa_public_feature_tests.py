"""Integrity, isolation and actual interrupted optimization equivalence."""
import hashlib,json,tempfile,unittest
from pathlib import Path
from oa_public_feature_store import Writer,Reader,sha_array,write_json
from oa_public_resume_state import init,draw,restore
from oa_human_corpus import ALPHABET,ids,LANGS
from oa_sequence import np,canonical_hash,digest,BANDS
from oa_full_hybrid_model import torch,nn

class Tests(unittest.TestCase):
    def make(self,root):
        tokens=["<blank>","<unseen>","a","b"]
        identity={"sourceManifestSha256":"fixture-source"}
        w=Writer(root,identity,tokens);records=[];sources=[]
        for l in LANGS:
            for p in ("train","validation"):
                source=canonical_hash([l,p]);sources.append({"lang":l,"partition":p,"sha256":source})
                for i in range(65 if p=="train" else 2):
                    f=np.full((40+i%4,BANDS),.05+i*.001,dtype="<f4")
                    tf=f.copy();tf[:,0]=.25
                    text=("one" if p=="train" else "two") if l=="en" else ("uno" if p=="train" else "dos")
                    r={"lang":l,"part":p,"id":p+str(i),"speaker":l+p+str(i%3),"sourceSha256":source,"row":i,"seconds":1.5,"textSha256":canonical_hash(text),"pcmSha256":canonical_hash([l,p,i]),"featureSha256":sha_array(f),"telephoneFeatureSha256":sha_array(tf),"weakPhoneAvailable":True}
                    w.groups[(l,p)].append((f,tf,ids(text),[2,3],r));records.append(r)
        report={"publicHumanASROnly":True,"testReserved":True,"testAudioDecoded":False,"sourceManifestSha256":identity["sourceManifestSha256"],"sources":{"sources":sources},"records":records,"selected":{":".join(k):g.stats() for k,g in w.groups.items()}}
        w.seal(report)
        return identity,tokens
    def test_store_and_corruption(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)/"store";identity,tokens=self.make(root)
            r=Reader(root,identity,tokens,digest(root/"index.json"));g=r.groups[("en","train")]
            self.assertEqual(len(g),65);self.assertEqual(g[64][4]["row"],64)
            self.assertEqual(g[-1][0].shape,(40,BANDS))
            self.assertFalse(g[64][0].flags.writeable)
            with self.assertRaises(ValueError):Reader(root,{"sourceManifestSha256":"other"},tokens)
            f=root/"en-train-000001"/"rows.json";f.write_text(f.read_text()+" ")
            with self.assertRaises(ValueError):Reader(root,identity,tokens)
    def test_exact_interrupted_training(self):
        sizes={"en":13,"es":11};seed=113
        torch.manual_seed(72);model=nn.Sequential(nn.Linear(4,6),nn.Dropout(.2),nn.Linear(6,1));opt=torch.optim.AdamW(model.parameters(),lr=.004)
        rng,decks,seen=init(seed)
        def step(m,o,r,d,s):
            loc=draw(r,d,s,sizes)
            x=torch.tensor([[float(i),float(l=="es"),1.,.5] for l,i in loc])
            o.zero_grad(set_to_none=True);loss=(m(x).square()).mean();loss.backward();o.step()
        for _ in range(7):step(model,opt,rng,decks,seen)
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/"adapter-checkpoint.pt";expected={"baseWeightsSha256":"fixture","corpusManifestSha256":"corpus"}
            torch.save({**expected,"step":7,"model":model.state_dict(),"optimizer":opt.state_dict(),"rng":torch.get_rng_state(),"numpyRng":rng.bit_generator.state,"decks":decks,"seen":{l:sorted(v) for l,v in seen.items()}},p)
            write_json(p.parent/"checkpoint.json",{"step":7,"sha256":digest(p)})
            for _ in range(6):step(model,opt,rng,decks,seen)
            candidate=nn.Sequential(nn.Linear(4,6),nn.Dropout(.2),nn.Linear(6,1));co=torch.optim.AdamW(candidate.parameters(),lr=.004)
            n,r,d,s=restore(p,candidate,co,expected,sizes,seed,13);self.assertEqual(n,7)
            for _ in range(6):step(candidate,co,r,d,s)
            self.assertEqual(decks,d);self.assertEqual(seen,s)
            for k,v in model.state_dict().items():self.assertTrue(torch.equal(v,candidate.state_dict()[k]))
            for k,v in opt.state_dict()["state"].items():
                for n,x in v.items():self.assertTrue(torch.equal(x,co.state_dict()["state"][k][n]) if torch.is_tensor(x) else x==co.state_dict()["state"][k][n])
            with self.assertRaises(ValueError):restore(p,candidate,co,{**expected,"corpusManifestSha256":"changed"},sizes,seed,13)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
