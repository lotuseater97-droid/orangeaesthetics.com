import unittest
from oa_voice_v6_objective import balanced_timing,native_span_contrast,torch
class Tests(unittest.TestCase):
    def test_group_balance(self):
        e=torch.arange(8,dtype=torch.float32,requires_grad=True)/8
        loss,means=balanced_timing(e,torch.tensor([0]*4+[1]*4),torch.tensor([0,1,2,3]*2))
        self.assertTrue(torch.isfinite(loss));self.assertGreater(float(loss),float(means.mean()))
        self.assertGreater(float(torch.autograd.grad(loss,e)[0].min()),0)
    def test_weak_native_span_loss(self):
        pred=torch.tensor([[[.1,.8],[.2,.8],[.8,.1],[.8,.2]]],requires_grad=True)
        target=pred.detach().clone();idx=torch.tensor([[0,0,1,1]])
        phones=torch.tensor([[2,3]]);valid=torch.ones_like(phones,dtype=torch.bool)
        a,b=native_span_contrast(pred,target,idx,torch.ones(1,4),phones,valid)
        self.assertLess(float(a+b),1e-6)
        wrong=pred.flip(1)
        a,b=native_span_contrast(wrong,target,idx,torch.ones(1,4),phones,valid)
        self.assertGreater(float(a+b),.1);(a+b).backward()
        self.assertTrue(torch.isfinite(pred.grad).all())
if __name__=="__main__":unittest.main()
