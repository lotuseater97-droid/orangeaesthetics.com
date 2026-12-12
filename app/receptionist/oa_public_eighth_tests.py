import unittest
import numpy as np
import torch
from oa_public_eighth_objective import acoustic_evidence
class Head(torch.nn.Module):
    def __init__(self):
        super().__init__();self.size=4;self.output=torch.nn.Linear(3,6)
class Tests(unittest.TestCase):
    def test_acoustic_gradient_and_repeated_occurrence(self):
        h=Head();m=torch.randn(5,3,requires_grad=True);att=torch.eye(5)[:3].requires_grad_()
        loss,n,w=acoustic_evidence(h,m,att,[1,1,2],np.array([1,2,3,4,5]),["","a"," ","b"])
        self.assertEqual(n,3);self.assertEqual(w,2);loss.backward()
        self.assertGreater(float(h.output.weight.grad.abs().sum()),0.);self.assertGreater(float(m.grad.abs().sum()),0.);self.assertGreater(float(att.grad.abs().sum()),0.)
        self.assertEqual(float(h.output.weight.grad[4:].abs().sum()),0.)
if __name__=="__main__":unittest.main()
