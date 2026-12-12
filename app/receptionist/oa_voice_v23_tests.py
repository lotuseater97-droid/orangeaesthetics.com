import unittest
import torch
from oa_voice_v23_step import project,step
class Tests(unittest.TestCase):
    def test_two_constraints(self):
        a=torch.tensor([1.,0.,0.],dtype=torch.float64);b=torch.tensor([.5,1.,0.],dtype=torch.float64)
        d=torch.tensor([1.,1.,-1.],dtype=torch.float64)
        q,changed=project(d,a,b);self.assertTrue(changed)
        self.assertLessEqual(float(q@a),1e-9);self.assertLessEqual(float(q@b),1e-9);self.assertAlmostEqual(float(q[2]),-1.)
    def test_opposed(self):
        a=torch.tensor([1.,0.],dtype=torch.float64)
        q,_=project(torch.tensor([1.,2.],dtype=torch.float64),a,-a);self.assertTrue(torch.allclose(q,torch.tensor([0.,2.],dtype=torch.float64)))
    def test_actual_adamw(self):
        p=torch.nn.Parameter(torch.tensor([1.,2.,3.]));o=torch.optim.AdamW([p],lr=.03)
        for _ in range(3):
            o.zero_grad(set_to_none=True)
            s=step(p[0]+p[2],-p[0]+p[2],[p],o)
            self.assertEqual(s["nonzero"],1);self.assertLess(float(p[2]),3.)
        self.assertEqual(int(o.state[p]["step"]),3)
if __name__=="__main__":unittest.main()
