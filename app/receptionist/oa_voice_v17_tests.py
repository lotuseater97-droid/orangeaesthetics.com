import unittest
import torch
from oa_voice_v17_objective import dynamics
class Test(unittest.TestCase):
    def test_grad_and_identical(self):
        m=torch.randn(1,12,4,requires_grad=True);l=torch.randn(1,12,7,requires_grad=True)
        tm=torch.zeros_like(m);tl=torch.zeros_like(l)
        a,b=dynamics(m,l,tm,tl,tm,tl)
        self.assertGreater(float(a),0);self.assertEqual(float(b),0)
        a.backward();self.assertTrue(bool(torch.isfinite(m.grad).all()));self.assertGreater(float(m.grad.abs().sum()),0)
if __name__=="__main__":unittest.main()
