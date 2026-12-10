import unittest
from oa_align_train import monotonic_targets,frame_loss,np,torch,collapse_ctc
class AlignmentTests(unittest.TestCase):
    def test_blank_dominated_logits_keep_all_repeated_phones(self):
        logits=np.full((32,8),-10.);logits[:,0]=30.
        for weight in (0.,.2,.55):
            y=monotonic_targets(logits,[2,2,4,3,3],weight)
            self.assertEqual(collapse_ctc(y),(2,2,4,3,3))
            self.assertTrue((y!=0).any())
    def test_impossible_path_fails(self):
        with self.assertRaises(ValueError):monotonic_targets(np.zeros((2,5)),[2,2],.2)
    def test_frame_objective_gradient_penalizes_blank(self):
        ph=torch.zeros(1,12,6,requires_grad=True)
        with torch.no_grad():ph[:,:,0]=8.
        loss=frame_loss(ph,torch.tensor([12]),torch.tensor([2,3,3]),torch.tensor([3]),.2)
        loss.backward()
        self.assertTrue(torch.isfinite(ph.grad).all());self.assertGreater(float(ph.grad[:,:,0].sum()),0)
if __name__=="__main__":unittest.main()
