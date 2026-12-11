import unittest
from oa_voice_v10_objective import acoustic_from_linear,pronunciation,torch
from oa_full_hybrid_model import FullListener,attach_full_ctc
from oa_voice_math import BINS
class Tests(unittest.TestCase):
    def test_differentiable_approximate_acoustics_and_frozen_listener(self):
        torch.manual_seed(21)
        z=torch.rand(2,96,BINS,requires_grad=True)
        target=torch.rand_like(z);lengths=torch.tensor([96,80])
        f=acoustic_from_linear(z,lengths)
        self.assertEqual(tuple(f.shape),(2,96,40));self.assertTrue(bool(torch.isfinite(f).all()))
        self.assertTrue(bool((f[1,80:]==0).all()))
        listener=FullListener(["<blank>","<unseen>","a","b","c","d"]);o=torch.optim.AdamW(listener.parameters());attach_full_ctc(listener,o);listener.eval();listener.requires_grad_(False)
        p=torch.tensor([[2,3,4,5],[3,4,3,2]]);n=torch.tensor([4,4]);lang=torch.tensor([1,1])
        loss,m=pronunciation(listener,z,target,p,n,lang,lengths)
        self.assertEqual(m["usable"],2);self.assertTrue(bool(torch.isfinite(loss)));loss.backward()
        self.assertGreater(float(z.grad.abs().sum()),0.)
        self.assertTrue(all(q.grad is None for q in listener.parameters()))
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
