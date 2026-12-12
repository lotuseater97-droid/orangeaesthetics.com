import unittest,torch
from oa_public_lexical_objective import word_cost
class Tests(unittest.TestCase):
    def test_word_and_end_gradient(self):
        z=torch.randn(6,6,requires_grad=True)
        a,b=word_cost(z,[1,2,3,1,2],["","a","b"," ","c","d"],5)
        self.assertTrue(bool(torch.isfinite(a+b)));(a+b).backward()
        self.assertGreater(float(z.grad.abs().sum()),0)
if __name__=="__main__":unittest.main()
