import unittest,torch
from oa_public_sixth_objective import boundary_loss,word_boundary
class TestBoundaries(unittest.TestCase):
    def test_actual_blank_and_token_gradients(self):
        z=torch.randn(15,5,requires_grad=True);loss,n=boundary_loss(z.log_softmax(-1),[1,2,1],2)
        self.assertTrue(bool(torch.isfinite(loss)));loss.backward();self.assertGreater(float(z.grad.abs().sum()),0)
    def test_true_word_boundary(self):
        z=torch.randn(1,5,6,requires_grad=True);loss,n=word_boundary(z,torch.tensor([[1,2,3,5,0]]),2,5)
        self.assertEqual(n,1);loss.backward();self.assertGreater(float(z.grad.abs().sum()),0);self.assertTrue(bool(torch.isfinite(z.grad).all()))
class ManifestBindingTests(unittest.TestCase):
    def test_lexical_manifest_not_rebound_to_module(self):
        import ast
        from pathlib import Path
        tree=ast.parse(Path(__file__).with_name("oa_public_sixth_learning.py").read_text())
        main=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="main")
        stores=[n for n in ast.walk(main) if isinstance(n,ast.Name) and n.id=="lm" and isinstance(n.ctx,ast.Store)]
        self.assertEqual(len(stores),1,"Lexical manifest must not be rebound during model setup")

if __name__=="__main__":unittest.main()
