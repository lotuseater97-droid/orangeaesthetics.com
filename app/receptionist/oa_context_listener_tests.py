import unittest
from oa_context_listener_model import ContextListener,objective,torch
from oa_full_hybrid_model import FullListener,attach_full_ctc
from oa_segment_model import pack
from oa_sequence import np,BANDS,UNKNOWN
class Tests(unittest.TestCase):
    def test_exact_initial_parity_and_gradients(self):
        torch.manual_seed(9)
        tokens=["<blank>","<unseen>","a","b"," ","c","d","e"]
        old=FullListener(tokens);o=torch.optim.AdamW(old.parameters());attach_full_ctc(old,o)
        new=ContextListener(tokens);o=torch.optim.AdamW(new.parameters());attach_full_ctc(new,o)
        missing,unexpected=new.load_state_dict(old.state_dict(),strict=False)
        self.assertFalse(unexpected);self.assertEqual(set(missing),{k for k in new.state_dict() if k.startswith("context.")})
        old.eval();new.eval()
        ex=[(np.random.default_rng(i).uniform(-1,1,(100+i*3,BANDS)).astype(np.float32),{"lang":lang,"label":UNKNOWN,"phones":[2,2,3,4,5,6,7]*2}) for i,lang in enumerate(("en","es"))]
        batch=pack(ex,tokens)
        with torch.no_grad():
            for x,y in zip(old.encode(*batch[:3]),new.encode(*batch[:3])):self.assertTrue(torch.allclose(x,y,atol=1e-6,rtol=1e-6))
        new.train();loss,_=objective(new,batch,torch.zeros(2,11),torch.ones(2,dtype=torch.bool),0)
        self.assertTrue(torch.isfinite(loss));loss.backward();self.assertGreater(float(new.context.out.weight.grad.abs().sum()),0)
        self.assertGreater(sum(p.numel() for p in new.parameters()),4*sum(p.numel() for p in old.parameters()))
        o.step();o.zero_grad();loss,_=objective(new,batch,torch.zeros(2,11),torch.ones(2,dtype=torch.bool),1);loss.backward()
        self.assertGreater(float(new.context.layers[0].linear1.weight.grad.abs().sum()),0)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
