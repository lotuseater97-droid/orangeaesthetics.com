import unittest
import torch
from oa_acoustic_first_model import Acoustic,decode,objective,edits
from oa_sequence import BANDS
from oa_human_corpus import ALPHABET
class Tests(unittest.TestCase):
    def test_acoustic_shape_gradient_and_padding(self):
        torch.set_num_threads(2)
        for kind in ("conformer","conv_gru"):
            with self.subTest(kind=kind):
                torch.manual_seed(12);m=Acoustic(kind);m.eval()
                f=torch.randn(2,41,BANDS);n=torch.tensor([31,41]);f[0,31:]=9
                z,k=m(f,n);self.assertEqual(k.tolist(),[16,21]);self.assertTrue(bool(torch.isfinite(z).all()))
                single,_=m(f[:1,:31],n[:1]);self.assertTrue(torch.allclose(single[0,:16],z[0,:16],atol=2e-5,rtol=1e-5))
                loss=objective(z,k,[[1,2,2],[3,2,4]])
                loss.backward();self.assertGreater(float(m.front.weight.grad.abs().sum()),0.)
                self.assertGreater(float(m.out.weight.grad.abs().sum()),0.)
                with self.assertRaises(ValueError):objective(z,k,[[1]*18,[2]])
    def test_ctc_repeated_token(self):
        lp=torch.full((1,6,len(ALPHABET)),-20.)
        for t,j in enumerate((2,2,0,2,3,0)):lp[0,t,j]=0
        self.assertEqual(decode(lp,torch.tensor([6])),[ALPHABET[2]*2+ALPHABET[3]])
    def test_edits(self):
        self.assertEqual(edits(["one","two"],["one","three","four"]),(2,1,0,1))
        self.assertEqual(edits(["one","two"],["one"]),(1,0,1,0))
if __name__=="__main__":unittest.main()
