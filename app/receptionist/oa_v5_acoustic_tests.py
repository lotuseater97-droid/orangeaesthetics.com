"""Actual paired objective gradient and preserved full-length target tests."""
import unittest
from oa_v5_acoustic_objective import objective,torch
from oa_context_listener_model import ContextListener
from oa_full_hybrid_model import attach_full_ctc,SEM
from oa_segment_model import pack
from oa_sequence import np,BANDS,UNKNOWN
class Tests(unittest.TestCase):
    def test_train_pair_backward(self):
        torch.manual_seed(17)
        tokens=["<blank>","<unseen>","a","b"," ","c","d","e"]
        m=ContextListener(tokens);opt=torch.optim.AdamW(m.parameters());attach_full_ctc(m,opt)
        ex=[(np.random.default_rng(i).uniform(-1,1,(100+i,BANDS)).astype(np.float32),{"lang":"en","label":UNKNOWN,"phones":[2,2,3,4,5,6,7]*2}) for i in range(4)]
        target=torch.zeros(4,len(SEM));target[:,SEM.index("unknown")]=1.
        loss,parts=objective(m,pack(ex,tokens),target,torch.ones(4,dtype=torch.bool),0,[(0,1,2,3)])
        self.assertTrue(torch.isfinite(loss));loss.backward()
        self.assertGreater(float(m.context.out.weight.grad.abs().sum()),0)
        self.assertTrue(all(torch.isfinite(p.grad).all() for p in m.parameters() if p.grad is not None))
        opt.step()
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
