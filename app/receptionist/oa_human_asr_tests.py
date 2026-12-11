"""Targeted isolation, split, alphabet and gradient contracts."""
import unittest
from oa_human_corpus import textnorm,ids,verify_partitions,telephone
from oa_human_asr_train import Adapter,torch,ctc
from oa_segment_model import WIDTH

class Tests(unittest.TestCase):
    def test_text(self):
        self.assertEqual(textnorm("¡SÍ, mañana!"),"sí mañana")
        self.assertNotEqual(ids("si"),ids("sí"))
    def test_speaker_isolation(self):
        rows=[{"lang":l,"part":p,"id":p,"speaker":p,"text":"example"} for l in ("en","es") for p in ("train","validation","test")]
        self.assertEqual(len(verify_partitions(rows)),6)
        rows[1]["speaker"]="train"
        with self.assertRaises(ValueError):verify_partitions(rows)
    def test_joint_gradient_and_initial_phone_parity(self):
        torch.manual_seed(17)
        model=Adapter(9);x=torch.randn(2,20,WIDTH);v=torch.ones(2,20,dtype=torch.bool)
        logits=torch.randn(2,20,9);logits[:,:,1]=-1e4
        lp=logits.log_softmax(-1);ch,ph=model(x,v,lp)
        self.assertTrue(torch.allclose(lp,ph,atol=1e-5))
        n=torch.tensor([20,20]);loss=ctc(ch,[[2,3,4],[3,4]],n)+ctc(ph,[[2,3,4],[4,5]],n)
        self.assertTrue(torch.isfinite(loss));loss.backward()
        self.assertGreater(float(model.chars.weight.grad.abs().sum()),0)
        self.assertGreater(float(model.phones.weight.grad.abs().sum()),0)
        self.assertTrue(all(torch.isfinite(p.grad).all() for p in model.parameters() if p.grad is not None))

if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
