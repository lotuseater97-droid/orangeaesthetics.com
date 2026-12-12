import unittest
import torch
from oa_whisper_pilot_learning import schedule,tensor_hash,pad
class Tests(unittest.TestCase):
    def test_exact_schedule(self):
        rows=[{"seconds":1.+i%18} for i in range(2500)]
        a=schedule(rows);b=schedule(rows);self.assertEqual(a,b)
        self.assertEqual(sorted(i for q in a for i in q),list(range(len(rows))))
    def test_tensor_optimizer_hash(self):
        p=torch.nn.Parameter(torch.tensor([1.,2.]));o=torch.optim.AdamW([p],lr=.001)
        p.sum().backward();o.step();a=tensor_hash(o.state_dict())
        self.assertEqual(a,tensor_hash(o.state_dict()))
        o.zero_grad();p.square().sum().backward();o.step();self.assertNotEqual(a,tensor_hash(o.state_dict()))
    def test_padding(self):
        a,b=pad([torch.ones(10,80),torch.ones(20,80)])
        self.assertEqual(tuple(a.shape),(2,20,80));self.assertEqual(b.tolist(),[10,20])
        self.assertEqual(float(a[0,10:].abs().sum()),0.)
if __name__=="__main__":unittest.main()
