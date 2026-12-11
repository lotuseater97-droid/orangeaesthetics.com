import unittest
from oa_voice_v7_model import EnglishResidualVoice,SentenceAcoustic,english_timing,torch
class Tests(unittest.TestCase):
    def test_exact_initial_and_spanish_post_update(self):
        torch.manual_seed(14);old=SentenceAcoustic(32).eval();new=EnglishResidualVoice(32).eval()
        missing,extra=new.load_state_dict(old.state_dict(),strict=False)
        self.assertFalse(extra);self.assertEqual(set(missing),{k for k in new.state_dict() if k.startswith("en_")})
        for n,p in new.named_parameters():p.requires_grad_(n.startswith("en_"))
        p=torch.tensor([[2,3,4,5],[5,4,3,2]]);n=torch.tensor([4,4]);l=torch.tensor([0,1]);t=torch.linspace(0,1,50)[None].repeat(2,1)
        old_m,old_d=old(p,n,l,t);m,d=new(p,n,l,t)
        self.assertTrue(torch.equal(m,old_m));self.assertTrue(torch.equal(d,old_d))
        opt=torch.optim.AdamW([p for p in new.parameters() if p.requires_grad],lr=.01)
        loss=(m[0]-.1).square().mean()+(d[0]-2).square();loss.backward();opt.step()
        m,d=new(p,n,l,t)
        self.assertTrue(torch.equal(m[1],old_m[1]));self.assertTrue(torch.equal(d[1],old_d[1]))
        self.assertGreater(float((m[0]-old_m[0]).abs().sum()),0)
        self.assertTrue(all(torch.equal(v,new.state_dict()[k]) for k,v in old.state_dict().items()))
    def test_english_group_balance(self):
        x=torch.tensor([.1,.2,.3,.8],requires_grad=True);loss,m=english_timing(x,torch.arange(4))
        self.assertGreater(float(loss),float(m.mean()));self.assertTrue(bool((torch.autograd.grad(loss,x)[0]>0).all()))
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
