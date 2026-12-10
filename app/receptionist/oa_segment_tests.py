import unittest
from oa_segment_model import Listener,pack,segment_targets,core_indices,objective,torch,np,BANDS,PAD
from oa_sequence import LABELS
from oa_segment_train import gate
TOKENS=["<blank>","<unseen>","a","b"," ","ˈ","ː","c"]
def sample(p,n=60):
    l,y=LABELS[0];return np.random.default_rng(1).uniform(-1,1,(n,BANDS)).astype(np.float32),{"lang":l,"label":y,"phones":p}
class SegmentTests(unittest.TestCase):
    def test_nonacoustic_marks_only_removed_from_segment_objective(self):
        self.assertEqual(core_indices(TOKENS),[2,3,7])
        f,r=sample([5,2,2,4,3,6]);spans=segment_targets(f,r["phones"],core_indices(TOKENS),30)
        self.assertEqual([p for _,_,p in spans],[2,2,3]);self.assertEqual(spans[0][0],0);self.assertEqual(spans[-1][1],30)
        batch=pack([(f,r),sample([2,3])],TOKENS)
        prev,target=batch[4:6];self.assertEqual(target[0].tolist(),[5,2,2,4,3,6,9]);self.assertEqual(prev[0].tolist(),[8,5,2,2,4,3,6]);self.assertEqual(target[1].tolist(),[2,3,9,PAD,PAD,PAD,PAD])
    def test_reject_bad_targets_and_lengths(self):
        for p in ([0,2],[1,3],[8,2],[]):
            with self.assertRaises(ValueError):pack([sample(p)],TOKENS)
        with self.assertRaises(ValueError):pack([sample([2]*20,20)],TOKENS)
    def test_gradients_and_decode_contract(self):
        torch.manual_seed(4);m=Listener(TOKENS);b=pack([sample([5,2,4,3]),sample([2,2,7],48)],TOKENS)
        loss,parts=objective(m,b);loss.backward();self.assertTrue(torch.isfinite(loss))
        for p in (m.front.weight,m.segment.weight,m.emb.weight,m.intent.weight,m.length.weight):
            self.assertGreater(float(p.grad.abs().sum()),0.)
        with torch.no_grad():
            seq,logits,done=m.decode(*b[:3],max_tokens=10)
        self.assertTrue(all(2<=x<len(TOKENS) for row in seq for x in row));self.assertEqual(len(done),2)
    def test_no_scale_for_low_exact(self):
        self.assertFalse(gate({"en":{"exact":0,"rows":24,"phoneSymbolErrorRate":.01,"terminated":24}}))
        self.assertTrue(gate({"en":{"exact":24,"rows":24,"phoneSymbolErrorRate":0.,"terminated":24}}))
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
