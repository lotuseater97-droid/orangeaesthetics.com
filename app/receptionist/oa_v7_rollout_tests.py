import unittest
from oa_v7_rollout_objective import advance,oracle,rollout,torch
from oa_context_listener_model import ContextListener
from oa_full_hybrid_model import attach_full_ctc
from oa_segment_model import pack
from oa_sequence import np,BANDS,UNKNOWN
class Tests(unittest.TestCase):
    def test_alignment_and_terminal(self):
        t=[2,3,4];r=list(range(4))
        self.assertEqual(oracle(r,0,t,8),2)
        r=advance(r,2,t);self.assertEqual(oracle(r,1,t,8),3)
        r=advance(r,7,t);self.assertIn(oracle(r,2,t,8),[3,4])
        r=list(range(4))
        for x in t:r=advance(r,x,t)
        self.assertEqual(oracle(r,3,t,8),8)
    def test_actual_histories_and_gradient(self):
        model=ContextListener(["<blank>","<unseen>","a","b"," ","c","d","e"]);opt=torch.optim.AdamW(model.parameters());attach_full_ctc(model,opt)
        for k,p in model.named_parameters():p.requires_grad_(k.startswith(("emb.","gru.","q.","k.","out.")))
        b=pack([(np.random.default_rng(i).uniform(-1,1,(80+i,BANDS)).astype(np.float32),{"lang":"en","label":UNKNOWN,"phones":[2,3,4,5,6,7]}) for i in range(2)],["<blank>","<unseen>","a","b"," ","c","d","e"])
        loss,report=rollout(model,b);loss.backward()
        self.assertTrue(bool(torch.isfinite(loss)));self.assertGreater(report["rolloutTokens"],0)
        self.assertGreater(float(model.out[-1].weight.grad.abs().sum()),0);self.assertTrue(all(p.grad is None for p in model.parameters() if not p.requires_grad))
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
