import unittest
import torch
from oa_voice_v18_objective import occurrence_loss
class Tests(unittest.TestCase):
    def test_repeated_phone_occurrence_grad(self):
        raw=torch.randn(12,6,requires_grad=True);lp=raw.log_softmax(-1)
        val=occurrence_loss(lp,[2,2,3,4])
        self.assertTrue(bool(torch.isfinite(val)));val.backward()
        self.assertTrue(bool(torch.isfinite(raw.grad).all()));self.assertGreater(float(raw.grad.abs().sum()),0)
if __name__=="__main__":unittest.main()
