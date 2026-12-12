import unittest
import torch
from oa_whisper_frontend_probe import Encoder,state_hash
from oa_whisper_pilot_learning import tensor_hash
from oa_whisper_phone_learning import paired_update
class Tests(unittest.TestCase):
    def test_paired_learning_and_exact_recovery(self):
        torch.set_num_threads(1);torch.manual_seed(37)
        net=Encoder();opt=torch.optim.AdamW(net.parameters(),lr=.001)
        x=torch.randn(2,32,80);n=torch.tensor([32,28]);y=[[1,2,3],[2,3,4]]
        phone=(x*.7,n);clean=(x,n,y)
        start=state_hash(net);paired_update(net,opt,clean,phone,.001)
        self.assertNotEqual(start,state_hash(net))
        import copy
        saved=copy.deepcopy(net.state_dict());o=copy.deepcopy(opt.state_dict());rng=torch.get_rng_state()
        m=Encoder();p=torch.optim.AdamW(m.parameters());m.load_state_dict(saved);p.load_state_dict(o)
        torch.set_rng_state(rng);a=paired_update(net,opt,clean,phone,.001)
        torch.set_rng_state(rng);b=paired_update(m,p,clean,phone,.001)
        self.assertEqual(a,b);self.assertEqual(state_hash(net),state_hash(m));self.assertEqual(tensor_hash(opt.state_dict()),tensor_hash(p.state_dict()))
if __name__=="__main__":unittest.main()
