import unittest
from oa_full_hybrid_model import FullListener,SEM,attach_full_ctc,hybrid_objective,collapse,prefix_decode,torch
from oa_segment_model import pack
from oa_sequence import np,BANDS,UNKNOWN
TOKENS=["<blank>","<unseen>","a","b"," ","ˈ","c","d"]
class HybridTests(unittest.TestCase):
    def test_repeats_and_blank(self):
        z=torch.full((5,len(TOKENS)),-20.)
        for i,t in enumerate([2,2,0,2,3]):z[i,t]=10.
        self.assertEqual(collapse([2,2,0,2,3]),[2,2,3])
        self.assertEqual(prefix_decode(z.log_softmax(-1)),[2,2,3])
        self.assertEqual(prefix_decode(torch.tensor([[12.,-20.,-15.]]).log_softmax(-1)),[])
    def test_real_gradient_and_prior_groups(self):
        m=FullListener(TOKENS)
        o=torch.optim.AdamW([p for n,p in m.named_parameters() if not n.startswith("semantic.")])
        o.add_param_group({"params":m.semantic.parameters()})
        prior=m.segment.weight.detach().clone();attach_full_ctc(m,o)
        self.assertEqual(len(o.param_groups),3)
        self.assertTrue(torch.equal(prior,m.full_ctc.weight))
        self.assertNotEqual(m.segment.weight.data_ptr(),m.full_ctc.weight.data_ptr())
        p=[2,2,3,4,5,6,7]*3
        ex=[(np.random.default_rng(i).uniform(-1,1,(len(p)*4,BANDS)).astype(np.float32),{"lang":lang,"label":UNKNOWN,"phones":p}) for i,lang in enumerate(("en","es"))]
        b=pack(ex,TOKENS);sem=torch.zeros(2,len(SEM));sem[0,0]=1;sem[1,-1]=1
        loss,_=hybrid_objective(m,b,sem,torch.tensor([True,True]),True)
        self.assertTrue(torch.isfinite(loss));loss.backward()
        for param in (m.front.weight,m.full_ctc.weight,m.segment.weight,m.out[-1].weight):
            self.assertGreater(float(param.grad.abs().sum()),0.)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
