import unittest
from oa_slot_model import SlotListener,slot_objective,torch,nn
from oa_segment_model import pack,np,BANDS
from oa_sequence import LABELS,MAX_PHONE_TOKENS
TOKENS=["<blank>","<unseen>","a","b"," ","ˈ","ː","c"]
def sample(p,n=60):
    l,y=LABELS[0];return np.random.default_rng(1).uniform(-1,1,(n,BANDS)).astype(np.float32),{"lang":l,"label":y,"phones":p}
class SlotTests(unittest.TestCase):
    def test_supervision_and_gradients(self):
        torch.manual_seed(4);m=SlotListener(TOKENS);b=pack([sample([5,2,4,3]),sample([2,2,7],48)],TOKENS)
        loss,_=slot_objective(m,b);loss.backward();self.assertTrue(torch.isfinite(loss))
        for p in (m.front.weight,m.count_head.weight,m.slot_out.weight,m.slot_query.weight):
            self.assertGreater(float(p.grad.abs().sum()),0.)
    def test_inference_uses_predicted_count_not_oracle_or_autoregression(self):
        m=SlotListener(TOKENS).eval();b=pack([sample([5,2,4,3]),sample([2,2,7])],TOKENS)
        with torch.no_grad():
            m.count_head.weight.zero_();m.count_head.bias.fill_(-100.);m.count_head.bias[5]=100.
            m.slot_out.weight.zero_();m.slot_out.bias.fill_(-100.);m.slot_out.bias[2]=100.
            seq,_,done=m.decode(*b[:3])
        self.assertEqual(seq,[[2]*6,[2]*6]);self.assertEqual(done,[True,True])
        with self.assertRaises(ValueError):m.decode(*b[:3],max_tokens=3)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
