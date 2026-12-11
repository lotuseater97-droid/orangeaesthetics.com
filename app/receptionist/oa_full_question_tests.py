import unittest
from unittest.mock import patch
from oa_full_question_model import FullListener,SEM,pack,full_objective,torch
from oa_sequence import np,LANGS,LABELS,UNKNOWN,BANDS,MAX_PHONE_TOKENS
TOKENS=["<blank>","<unseen>","a","b"," ","ˈ","c","d"]
def example(lang,n):
    p=[2,3,4,5,6,7]*n
    return np.random.default_rng(n).uniform(-1,1,(len(p)*4,BANDS)).astype(np.float32),{"lang":lang,"label":UNKNOWN,"phones":p}
class FullTests(unittest.TestCase):
    def test_bilingual_full_gradients(self):
        m=FullListener(TOKENS)
        b=pack([example("en",7),example("es",8)],TOKENS)
        target=torch.zeros(2,len(SEM));target[0,0]=1;target[1,2]=1
        loss,_=full_objective(m,b,target,torch.tensor([True,True]),True)
        loss.backward();self.assertTrue(torch.isfinite(loss))
        for v in (m.front.weight,m.count_head.weight,m.gru.weight_ih_l0,m.out[-1].weight,m.semantic.weight):
            self.assertGreater(float(v.grad.abs().sum()),0.)
    def test_actual_eos_required(self):
        m=FullListener(TOKENS).eval();b=pack([example("en",7)],TOKENS)
        def fake(x,v,n,counts,h,prev,start=0):
            z=torch.full((len(x),1,m.v+2),-100.);z[:,:,2]=100.
            return z,h,None,None
        with patch.object(m,"guided_logits",side_effect=fake),torch.no_grad():
            seq,_,done=m.decode(*b[:3])
        self.assertEqual(len(seq[0]),MAX_PHONE_TOKENS);self.assertEqual(done,[False])
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
