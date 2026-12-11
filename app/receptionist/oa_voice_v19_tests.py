import unittest
import torch
from oa_voice_v19_objective import spectral_detail
class Tests(unittest.TestCase):
    def test_spectral_detail_grad(self):
        m=torch.randn(1,12,4,requires_grad=True);l=torch.randn(1,12,8,requires_grad=True)
        tm=torch.zeros_like(m);tl=torch.zeros_like(l)
        x,y=spectral_detail(m,l,tm,tl,tm,tl)
        self.assertGreater(float(x),0);self.assertEqual(float(y),0);x.backward()
        self.assertTrue(bool(torch.isfinite(m.grad).all()));self.assertGreater(float(m.grad.abs().sum()),0)
if __name__=="__main__":unittest.main()
