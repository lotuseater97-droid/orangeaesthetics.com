import unittest
from unittest.mock import patch
from oa_eos_recovery_model import recovery_prefixes
from oa_margin_diversity_model import LengthARListener,margin_objective,augment,torch
from oa_segment_model import pack,np,BANDS
from oa_sequence import LABELS,MAX_PHONE_TOKENS
TOKENS=["<blank>","<unseen>","a","b"," ","ˈ","ː","c"]
def sample(p,n=60):
    l,y=LABELS[0]
    return np.random.default_rng(7).uniform(-1,1,(n,BANDS)).astype(np.float32),{"lang":l,"label":y,"phones":p}
class LengthARTests(unittest.TestCase):
    def test_count_and_ar_receive_gradients(self):
        torch.manual_seed(7)
        m=LengthARListener(TOKENS)
        b=pack([sample([5,2,4,3]),sample([2,2,7],48)],TOKENS)
        teacher=LengthARListener(TOKENS).eval()
        for p in teacher.parameters():p.requires_grad_(False)
        loss,_=margin_objective(m,teacher,b)
        loss.backward()
        self.assertTrue(all(p.grad is None for p in teacher.parameters()))
        self.assertTrue(torch.isfinite(loss))
        for p in (m.front.weight,m.count_head.weight,m.gru.weight_ih_l0,m.out[-1].weight,m.slot_out.weight):
            self.assertGreater(float(p.grad.abs().sum()),0.)
    def test_training_only_loop_histories(self):
        m=LengthARListener(TOKENS)
        b=pack([sample([5,2,4,3]),sample([2,2,7],48)],TOKENS)
        hist,end=recovery_prefixes(m,b)
        self.assertTrue(bool((end>b[-1]).all()))
        for i,n in enumerate(b[-1].tolist()):
            tail=hist[i,n+1:int(end[i])+1]
            self.assertTrue(bool(((tail>=2)&(tail<m.v)).all()))
    def test_augmentation_preserves_complete_targets(self):
        ex=sample([5,2,2,4,3],60)
        for i in range(20):
            f,r=augment(ex,np.random.default_rng(i))
            self.assertEqual(r,ex[1])
            self.assertTrue(np.isfinite(f).all())
            pack([(f,r)],TOKENS)
    def test_count_is_not_forced_eos(self):
        m=LengthARListener(TOKENS).eval()
        b=pack([sample([2,2,3]),sample([3,2,7])],TOKENS)
        def logits(x,v,count,counts,h,prev,start=0):
            z=torch.full((len(x),1,m.v+2),-100.)
            z[:,:,m.eos if start==4 else 2]=100.
            return z,h,None,None
        with patch.object(m,"guided_logits",side_effect=logits),torch.no_grad():
            seq,_,done=m.decode(*b[:3])
        self.assertEqual(seq,[[2]*4,[2]*4])
        self.assertEqual(done,[True,True])
    def test_cap_without_eos_is_unfinished(self):
        m=LengthARListener(TOKENS).eval()
        b=pack([sample([2,3,2])],TOKENS)
        def logits(x,v,count,counts,h,prev,start=0):
            z=torch.full((len(x),1,m.v+2),-100.)
            z[:,:,2]=100.
            return z,h,None,None
        with patch.object(m,"guided_logits",side_effect=logits),torch.no_grad():
            seq,_,done=m.decode(*b[:3])
        self.assertEqual(len(seq[0]),MAX_PHONE_TOKENS)
        self.assertEqual(done,[False])
        with self.assertRaises(ValueError):m.decode(*b[:3],max_tokens=3)
if __name__=="__main__":
    torch.set_num_threads(2)
    unittest.main()
