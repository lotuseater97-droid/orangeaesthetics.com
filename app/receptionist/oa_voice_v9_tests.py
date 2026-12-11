import unittest,copy
from oa_voice_v8_model import CorpusResidualVoice,torch
from oa_voice_v9_objective import objective,spanish_spectral_parameter
class Tests(unittest.TestCase):
    def test_exact_english_duration_and_frozen_weights(self):
        torch.manual_seed(29)
        net=CorpusResidualVoice(32).eval()
        frozen=copy.deepcopy(net.state_dict())
        for k,p in net.named_parameters():p.requires_grad_(spanish_spectral_parameter(k))
        p=torch.tensor([[2,3,4,5],[5,4,3,2]]);n=torch.tensor([4,4]);l=torch.tensor([0,1]);t=torch.linspace(0,1,50)[None].repeat(2,1)
        m,d=net(p,n,l,t)
        before=m.detach().clone();duration=d.detach().clone()
        opt=torch.optim.AdamW([p for p in net.parameters() if p.requires_grad],lr=.001)
        z=m[1:];target=torch.zeros_like(z)+.15
        mask=torch.ones((1,50,1),dtype=torch.bool)
        loss=objective(z,z,target,target,mask,before[1:],before[1:],torch.tensor([False]))
        self.assertTrue(bool(torch.isfinite(loss)))
        loss.backward();opt.step()
        after,ad=net(p,n,l,t)
        self.assertTrue(torch.equal(before[0],after[0]))
        self.assertTrue(torch.equal(duration,ad))
        self.assertFalse(torch.equal(before[1],after[1]))
        self.assertTrue(all(torch.equal(v,net.state_dict()[k]) for k,v in frozen.items() if not spanish_spectral_parameter(k)))
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
