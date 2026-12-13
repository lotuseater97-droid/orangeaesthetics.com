import unittest,torch
from oa_voice_v24_guard import guarded_step
class VoiceGuardTests(unittest.TestCase):
    def test_accepted_nonzero(self):
        p=torch.nn.Parameter(torch.tensor([1.]));o=torch.optim.AdamW([p],lr=.1,weight_decay=0)
        def propose():
            o.zero_grad();p.square().sum().backward();o.step();return {}
        _,r=guarded_step([p],o,propose,lambda:[p.square().sum()])
        self.assertEqual(r["accepted"],1);self.assertLess(float(p.detach()),1.)
    def test_rejected_restores_parameter_and_optimizer(self):
        p=torch.nn.Parameter(torch.tensor([1.]));o=torch.optim.AdamW([p],lr=.1,weight_decay=0)
        def propose():
            o.zero_grad();(-p.square().sum()).backward();o.step();return {}
        _,r=guarded_step([p],o,propose,lambda:[p.square().sum()])
        self.assertEqual(r["rejected"],1);self.assertEqual(float(p.detach()),1.);self.assertFalse(o.state)
    def test_backtracks_nonlinear(self):
        p=torch.nn.Parameter(torch.tensor([1.]));o=torch.optim.AdamW([p],lr=1.,weight_decay=0)
        def propose():
            with torch.no_grad():p.copy_(torch.tensor([-3.]))
            return {}
        _,r=guarded_step([p],o,propose,lambda:[p.square().sum()])
        self.assertEqual(r["scale"],.25);self.assertAlmostEqual(float(p.detach()),0.)
if __name__=="__main__":unittest.main()
