import unittest
import numpy as np
from oa_ctc_path_objective import viterbi,aligned_objective,torch
from oa_full_hybrid_model import FullListener,SEM,attach_full_ctc
from oa_sequence import BANDS,UNKNOWN
from oa_segment_model import pack
class PathTests(unittest.TestCase):
    def test_repeat_requires_blank(self):
        s=np.full((5,6),-15.);s[np.arange(5),[2,2,0,2,3]]=0.
        p,ids=viterbi(s,[2,2,3]);self.assertEqual(ids.tolist(),[2,2,0,2,3])
        self.assertEqual(p.tolist(),[1,1,2,3,5])
        with self.assertRaises(ValueError):viterbi(s[:3],[2,2,3])
    def test_gradient(self):
        tokens=["<blank>","<unseen>","a","b"," ","c","d","e"]
        model=FullListener(tokens);opt=torch.optim.AdamW(model.parameters());attach_full_ctc(model,opt)
        ex=[(np.random.default_rng(i).uniform(-1,1,(100,BANDS)).astype(np.float32),{"lang":l,"label":UNKNOWN,"phones":[2,2,3,4,5,6,7]*2}) for i,l in enumerate(("en","es"))]
        b=pack(ex,tokens);s=torch.zeros(2,len(SEM));s[:,0]=1
        loss,parts=aligned_objective(model,b,s,torch.tensor([True,True]),True,True)
        self.assertTrue(torch.isfinite(loss));loss.backward()
        self.assertGreater(float(model.full_ctc.weight.grad.abs().sum()),0.)
        self.assertGreater(float(model.q.weight.grad.abs().sum()),0.)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
