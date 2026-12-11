import unittest
from oa_full_alignment_model import FullListener,SEM,continued_objective,core_batch,torch
from oa_segment_model import pack
from oa_sequence import np,BANDS,UNKNOWN
TOKENS=["<blank>","<unseen>","a","b"," ","ˈ","c","d"]
class AlignedTests(unittest.TestCase):
    def test_actual_core_alignment_gradients(self):
        m=FullListener(TOKENS)
        p=[2,2,3,4,5,6,7]*5
        examples=[(np.random.default_rng(i).uniform(-1,1,(len(p)*4,BANDS)).astype(np.float32),{"lang":lang,"label":UNKNOWN,"phones":p}) for i,lang in enumerate(("en","es"))]
        b=pack(examples,TOKENS);sem=torch.zeros(2,len(SEM));sem[0,0]=1;sem[1,-1]=1
        loss,parts=continued_objective(m,b,sem,torch.tensor([True,True]),True)
        self.assertTrue(torch.isfinite(loss));loss.backward()
        for param in (m.front.weight,m.segment.weight,m.out[-1].weight,m.semantic.weight):
            self.assertGreater(float(param.grad.abs().sum()),0.)
        _,_,n,_,_,_,seg=m.encode(*b[:3])
        logp,flat,lens,rows=core_batch(m,seg,n,b[5],b[6])
        self.assertTrue(all(t in m.core for t in flat.tolist()))
        self.assertEqual(rows[0][:3],[2,2,3])
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
