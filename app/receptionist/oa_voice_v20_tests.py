import unittest,torch
from oa_voice_v20_gradient import combine,backward
class Tests(unittest.TestCase):
    def test_conflict(self):
        a=torch.tensor([1.,0.]);b=torch.tensor([-1.,1.])
        g,c=combine([a],[b]);self.assertTrue(c);self.assertGreaterEqual(float(g[0]@a),-1e-6);self.assertGreaterEqual(float(g[0]@b),-1e-6)
    def test_actual_backward(self):
        p=torch.tensor([1.,1.],requires_grad=True)
        c=backward(p[0],-p[0]+p[1],[p]);self.assertTrue(c);self.assertTrue(bool(torch.isfinite(p.grad).all()));self.assertGreater(float(p.grad.abs().sum()),0)
if __name__=="__main__":unittest.main()
