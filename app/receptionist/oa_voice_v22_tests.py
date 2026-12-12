import unittest
import torch
from oa_voice_v22_objective import occurrence_vectors,matched_loss
class Tests(unittest.TestCase):
    def test_repeated_occurrences_and_grad(self):
        x=torch.tensor([[1.,0.],[0.,0.],[0.,1.],[1.,1.],[0.,1.]],requires_grad=True)
        v=occurrence_vectors(x,[1,2,3,4,5],[1,1,2]);self.assertEqual(tuple(v.shape),(3,2))
        target=torch.tensor([[0.,1.],[0.,1.],[1.,0.]],requires_grad=True)
        loss=matched_loss(v,target,[1,1,2]);loss.backward()
        self.assertTrue(bool(torch.isfinite(x.grad).all()));self.assertGreater(float(x.grad.abs().sum()),0.);self.assertIsNone(target.grad)
        self.assertEqual(float(x.grad[1].abs().sum()),0.)
    def test_all_equal_phones_have_no_false_negative(self):
        a=torch.tensor([[1.,0.],[1.,0.]])
        self.assertAlmostEqual(float(matched_loss(a,a,[1,1])),0.,places=6)
    def test_incomplete_alignment_fails(self):
        with self.assertRaises(ValueError):occurrence_vectors(torch.ones(2,3),[0,1],[1,2])
if __name__=="__main__":unittest.main()
