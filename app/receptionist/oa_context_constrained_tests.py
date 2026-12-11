import unittest,torch
from oa_context_replay_constraint import protect,dot
class ConstraintTests(unittest.TestCase):
    def test_both_language_constraints(self):
        anchors=[[torch.tensor([1.,0.,0.])],[torch.tensor([-0.5,1.,0.])]]
        new=[torch.tensor([-1.,-2.,4.])]
        out,changed,skipped=protect(new,anchors)
        self.assertTrue(changed);self.assertTrue(all(float(dot(out,a))>=-1e-8 for a in anchors))
        self.assertTrue(skipped or float(out[0][2])==4.)
    def test_compatible_kept(self):
        a=[torch.tensor([2.,1.])];out,changed,skipped=protect(a,[[torch.tensor([1.,0.])],[torch.tensor([0.,1.])]])
        self.assertTrue(torch.equal(a[0],out[0]));self.assertFalse(changed);self.assertFalse(skipped)
if __name__=="__main__":unittest.main()
