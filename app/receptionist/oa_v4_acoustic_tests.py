import unittest
from oa_v4_acoustic_objective import channel_consistency,torch
class Tests(unittest.TestCase):
    def test_native_consistency_and_label_protection(self):
        target=torch.tensor([[2,3,-100]]*4)
        z=torch.zeros((4,3,5),requires_grad=True)
        with torch.no_grad():z[0,0,2]=10;z[0,1,0]=10
        loss=channel_consistency(z,target,[(0,1,2,3)])
        self.assertGreater(float(loss),0);loss.backward()
        self.assertEqual(float(z.grad[0].abs().sum()),0)
        self.assertEqual(float(z.grad[:,1:].abs().sum()),0)
        self.assertGreater(float(z.grad[1:,0].abs().sum()),0)
        with self.assertRaises(ValueError):channel_consistency(z,target,[(0,1,2)])
        t=target.clone();t[1,0]=1
        with self.assertRaises(ValueError):channel_consistency(z,t,[(0,1,2,3)])
if __name__=="__main__":unittest.main()
