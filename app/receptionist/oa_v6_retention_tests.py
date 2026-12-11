"""Retention must supervise train symbols without changing frozen teacher."""
import unittest,copy
from oa_v6_retention_objective import retention,exposure,torch
from oa_context_listener_model import ContextListener
from oa_full_hybrid_model import attach_full_ctc
from oa_segment_model import pack
from oa_sequence import np,BANDS,UNKNOWN
class Tests(unittest.TestCase):
    def test_finite_gradient_and_frozen_teacher(self):
        torch.manual_seed(19)
        tokens=["<blank>","<unseen>","a","b"," ","c","d","e"]
        model=ContextListener(tokens);opt=torch.optim.AdamW(model.parameters());attach_full_ctc(model,opt)
        teacher=copy.deepcopy(model).eval();teacher.requires_grad_(False)
        rows=[(np.random.default_rng(i).uniform(-1,1,(100+i,BANDS)).astype(np.float32),{"lang":"en","label":UNKNOWN,"phones":[2,2,3,4,5,6,7]*2}) for i in range(2)]
        b=pack(rows,tokens)
        r,_=retention(model,teacher,b);e=exposure(model,b);loss=r+e
        self.assertTrue(torch.isfinite(loss));loss.backward()
        self.assertTrue(all(p.grad is None for p in teacher.parameters()))
        self.assertGreater(float(model.out[-1].weight.grad.abs().sum()),0.)
        self.assertTrue(all(torch.isfinite(p.grad).all() for p in model.parameters() if p.grad is not None))
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
