import unittest
from oa_v3_channel_objective import perturb,consistency,torch
from oa_full_hybrid_model import FullListener,attach_full_ctc
from oa_segment_model import pack
from oa_sequence import np,BANDS,UNKNOWN
class ChannelTests(unittest.TestCase):
    def test_no_frame_removal(self):
        f=torch.zeros(2,80,BANDS);z=perturb(f,torch.tensor([80,51]))
        self.assertEqual(f.shape,z.shape);self.assertTrue(torch.equal(z[1,51:],f[1,51:]));self.assertTrue(torch.equal(f,torch.zeros_like(f)))
    def test_gradients(self):
        t=["<blank>","<unseen>","a","b"," ","c","d","e"]
        m=FullListener(t);o=torch.optim.AdamW(m.parameters());attach_full_ctc(m,o)
        ex=[(np.random.default_rng(i).uniform(-1,1,(100,BANDS)).astype(np.float32),{"lang":l,"label":UNKNOWN,"phones":[2,2,3,4,5,6,7]*2}) for i,l in enumerate(("en","es"))]
        loss,_=consistency(m,pack(ex,t));self.assertTrue(torch.isfinite(loss));loss.backward()
        self.assertGreater(float(m.full_ctc.weight.grad.abs().sum()),0.);self.assertGreater(float(m.q.weight.grad.abs().sum()),0.)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
