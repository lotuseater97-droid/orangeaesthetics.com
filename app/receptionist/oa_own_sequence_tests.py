import unittest
import torch
from oa_own_sequence_model import Tokenizer,Recognizer,pack_targets,generate,BOS,EOS,NOSPEECH,MAX_DECODE
from oa_acoustic_first_model import objective
class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):torch.set_num_threads(2)
    def test_tokenizer_and_eos(self):
        t=Tokenizer.learn(["hello hello hello","mañana mañana mañana","sí señor"])
        self.assertTrue(t.merges);self.assertEqual(t.interpret(t.target("es","mañana señor"),True)["text"],"mañana señor")
        self.assertTrue(t.interpret([NOSPEECH,EOS],True)["valid"])
        self.assertFalse(t.interpret([NOSPEECH],False)["valid"])
        with self.assertRaises(ValueError):t.encode("∑")
    def test_causal_and_acoustic_gradient(self):
        torch.manual_seed(1);t=Tokenizer.learn(["hola hola hola","hello hello hello"])
        m=Recognizer("joint",len(t.pieces));m.eval()
        p,y=pack_targets([t.target("en","hello"),t.target("es","hola")])
        f=torch.randn(2,80,80);n=torch.tensor([72,80]);h,v,lp,n0=m.encoder(f,n)
        z=m.decoder(p,h,v)
        other=p.clone();other[:,2:]=BOS
        self.assertTrue(torch.allclose(z[:,:2],m.decoder(other,h,v)[:,:2],atol=2e-5,rtol=1e-5))
        self.assertFalse(torch.allclose(z,m.decoder(p,h.flip(0),v.flip(0))))
        loss=objective(lp,n0,[[1,2,2],[3,4]])+torch.nn.functional.cross_entropy(z.transpose(1,2),y,ignore_index=0)
        loss.backward()
        self.assertGreater(float(m.encoder.stem.weight.grad.abs().sum()),0.)
        self.assertGreater(float(m.decoder.layers[0].multihead_attn.in_proj_weight.grad.abs().sum()),0.)
    def test_unfinished_never_forced(self):
        class Never:
            def __call__(self,p,m,v):
                z=torch.zeros(len(p),len(p[0]),10);z[:,:,6]=1;return z
        a,b=generate(Never(),torch.zeros(1,3,2),torch.ones(1,3,dtype=torch.bool))
        self.assertEqual(len(a[0]),MAX_DECODE);self.assertFalse(b[0]);self.assertNotIn(EOS,a[0])
    def test_matched_encoder_initialization(self):
        torch.manual_seed(5);a=Recognizer("ctc",40)
        torch.manual_seed(5);b=Recognizer("joint",40)
        self.assertTrue(all(torch.equal(x,b.encoder.state_dict()[k]) for k,x in a.encoder.state_dict().items()))
if __name__=="__main__":unittest.main()
