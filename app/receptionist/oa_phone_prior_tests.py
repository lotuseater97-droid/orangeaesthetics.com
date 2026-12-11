import unittest
from oa_phone_prior_model import PhonePrior,fused_decode,torch,prefix_decode
class Tests(unittest.TestCase):
    def test_ctc_exact_parity_no_language_weight(self):
        p=PhonePrior(8,[(2,3,4,4),(2,3,5),(5,6,2)])
        torch.manual_seed(17)
        for n in (3,10,26):
            z=torch.randn(n,8).log_softmax(-1)
            self.assertEqual(fused_decode(z,p,0),prefix_decode(z))
    def test_repeated_phone_and_blank(self):
        p=PhonePrior(5,[(2,2),(2,3)])
        z=torch.full((3,5),-20.)
        z[0,2]=0;z[1,0]=0;z[2,2]=0
        self.assertEqual(fused_decode(z.log_softmax(-1),p),[2,2])
    def test_duplicate_utterances_do_not_change_prior(self):
        a=PhonePrior(8,[(2,3,4),(3,4,5)])
        b=PhonePrior(8,[(2,3,4),(2,3,4),(3,4,5)])
        self.assertEqual(a.export(),b.export())
if __name__=="__main__":unittest.main()
