import unittest,torch
from oa_voice_v21_gradient import combine,backward
from oa_voice_v21_objective import anchor_kl
class Tests(unittest.TestCase):
    def test_conflict_preserves_phonetic_descent(self):
        a=torch.tensor([1.,0.]);b=torch.tensor([-2.,.1])
        g,c=combine([a],[b]);self.assertTrue(c);self.assertGreaterEqual(float(g[0]@b),float(b@b)-1e-5)
    def test_actual_backward(self):
        p=torch.tensor([1.,1.],requires_grad=True)
        self.assertTrue(backward(p[0],-p[0]+p[1],[p]))
        self.assertTrue(bool(torch.isfinite(p.grad).all()))
    def test_anchor(self):
        x=torch.tensor([[0.,1.],[2.,0.]],requires_grad=True)
        parent=torch.tensor([[2.,0.],[0.,2.]],requires_grad=True)
        loss=anchor_kl(x.log_softmax(-1),parent.log_softmax(-1),torch.tensor([True,False]))
        loss.backward()
        self.assertGreater(float(loss),0.);self.assertGreater(float(x.grad[0].abs().sum()),0.)
        self.assertEqual(float(x.grad[1].abs().sum()),0.);self.assertIsNone(parent.grad)
if __name__=="__main__":unittest.main()
