import unittest
from oa_public_joint_model import Joint,Pieces,pieces_from_train,torch,nn,ctc
from oa_human_asr_train import Adapter,WIDTH,BANDS
from oa_human_corpus import ALPHABET,ids
from oa_public_selected_corpus import derived_record,verify_derived_report,PILOT_CORPUS
from oa_sequence import np

class Tests(unittest.TestCase):
    def test_immutable_original_feature_receipts(self):
        r={"featureSha256":"old-clean","telephoneFeatureSha256":None,"weakPhoneAvailable":False,"pcmSha256":"exact-pcm","id":"exact-row"}
        f=np.zeros((40,40),dtype="<f4")
        n=derived_record(r,f,None,ids("hi"),[])
        old={"records":[r],"sourceManifestSha256":"fixed"}
        d={**old,"records":[n],"pilotCorpusManifestSha256":PILOT_CORPUS,"featureDerivation":"same-source-recomputed-v2","recomputedHashDifferences":{"clean":1,"telephone":0}}
        self.assertEqual(verify_derived_report(d,old),{"clean":1,"telephone":0})
        self.assertEqual(r["featureSha256"],"old-clean")
        d["records"][0]["pcmSha256"]="changed"
        with self.assertRaises(ValueError):verify_derived_report(d,old)
    def test_train_only_pieces_and_roundtrip(self):
        groups={("en","train"):[(None,None,ids("the green tree"),[],{})],("es","train"):[(None,None,ids("la niña mañana"),[],{})],("en","validation"):[(None,None,ids("zzzzzz"),[],{})]}
        table=pieces_from_train(groups);p=Pieces(table)
        self.assertNotIn("zz",table["en"])
        for l,t in (("en","the new tree"),("es","mañana la niña")):
            self.assertEqual(p.decode(l,p.encode(l,t)),t)
    def test_exact_retained_initial_and_joint_gradients(self):
        torch.manual_seed(14);a=Adapter(9);p=Pieces({"en":ALPHABET+["the"],"es":ALPHABET+["la"]})
        model=Joint(a,p)
        frames=torch.randn(2,40,BANDS);lengths=torch.tensor([40,36]);lang=torch.tensor([0,1]);x=torch.randn(2,20,WIDTH);v=torch.arange(20)[None,:]<(lengths[:,None]+1)//2
        z=torch.randn(2,20,9);z[:,:,1]=-1e4;lp=z.log_softmax(-1)
        ch,ph=a(x,v,lp);c,d,s=model(frames,lengths,lang,x,v,lp)
        self.assertTrue(torch.equal(ch,c));self.assertTrue(torch.equal(ph,d))
        n=(lengths+1)//2
        loss=ctc(c,[ids("the"),ids("la")],n)+ctc(s[0][:1],[p.encode("en","the")],n[:1])+ctc(s[1][1:],[p.encode("es","la")],n[1:])
        loss.backward()
        self.assertTrue(bool(torch.isfinite(loss)));self.assertGreater(float(model.out.weight.grad.abs().sum()),0)
        self.assertGreater(float(a.chars.weight.grad.abs().sum()),0)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
