import unittest
import numpy as np
from oa_public_word_objective import forced_path,path_loss,attention_loss,torch
class Tests(unittest.TestCase):
    def test_repeat_and_blank(self):
        labels=[0,2,0,2,3,0]
        z=torch.full((6,4),-8.)
        for i,t in enumerate(labels):z[i,t]=8.
        lp=z.log_softmax(-1)
        path=forced_path(lp,[2,2,3])
        self.assertEqual(path.tolist(),[0,1,2,3,5,6])
        self.assertLess(float(path_loss(lp,[2,2,3],path,3)),.001)
    def test_infeasible(self):
        with self.assertRaises(ValueError):forced_path(torch.zeros(2,4),[2,2])
    def test_gradients(self):
        z=torch.randn(12,5,requires_grad=True);lp=z.log_softmax(-1)
        path=forced_path(lp,[2,3,2]);a=torch.randn(4,12,requires_grad=True)
        loss=path_loss(lp,[2,3,2],path,3)+attention_loss(a.softmax(-1),[2,3,2],path)
        loss.backward()
        self.assertTrue(bool(torch.isfinite(z.grad).all()));self.assertGreater(float(z.grad.abs().sum()),0)
        self.assertTrue(bool(torch.isfinite(a.grad).all()));self.assertGreater(float(a.grad.abs().sum()),0)
if __name__=="__main__":unittest.main()
