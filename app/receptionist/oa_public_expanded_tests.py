import unittest
from oa_public_expanded_model import SentenceHead,TransferJoint,MaskedAcoustic,NeuralLM,Joint,Pieces,torch,nn
from oa_human_asr_train import Adapter,WIDTH
from oa_human_corpus import ALPHABET
from oa_public_expanded_train import draw
from oa_sequence import np
class Tests(unittest.TestCase):
    def test_new_sampler_covers_exact_increment(self):
        sizes={"en:new":1465,"es:new":317,"en:old":3327,"es:old":2825};rng=np.random.default_rng(3)
        d={k:[] for k in sizes};s={k:set() for k in sizes}
        for _ in range(512):
            a=draw(rng,d,s,sizes);self.assertEqual(len(a),8);self.assertEqual(sum(l=="en" for l,p,i in a),4)
        self.assertEqual(len(s["en:new"]),1465);self.assertEqual(len(s["es:new"]),317)
    def test_transfer_initial_parity_and_sentence_gradient(self):
        torch.manual_seed(2);table={l:ALPHABET+["the"] for l in ("en","es")};pieces=Pieces(table)
        old=Joint(Adapter(8),pieces);m=TransferJoint(old,MaskedAcoustic(),[NeuralLM(len(table[l])) for l in ("en","es")])
        frames=torch.rand(2,31,40);lengths=torch.tensor([31,29]);lang=torch.tensor([0,1]);x=torch.rand(2,16,WIDTH);v=torch.arange(16)[None,:]<(lengths[:,None]+1)//2;lp=torch.rand(2,16,8).log_softmax(-1)
        a=old(frames,lengths,lang,x,v,lp);b=m(frames,lengths,lang,x,v,lp)
        self.assertTrue(torch.allclose(a[0],b[0],atol=2e-6,rtol=1e-6));self.assertTrue(torch.equal(a[1],b[1]))
        (z,att),y=m.sentences[0](b[3][:1],v[:1],[[2,1,3]],True)
        loss=nn.functional.cross_entropy(z.transpose(1,2),y,ignore_index=0);loss.backward()
        self.assertTrue(bool(torch.isfinite(loss)));self.assertGreater(float(m.fuse.weight.grad.abs().sum()),0)
        self.assertTrue(all(p.grad is None for p in m.masked.parameters()))
    def test_learned_eos_no_reference(self):
        lm=NeuralLM(6);h=SentenceHead(lm)
        with torch.no_grad():
            lm.out.weight.zero_();lm.out.bias.zero_();h.output.weight.zero_();h.output.bias.zero_();lm.out.bias[h.eos]=100
        seq,done=h.decode(torch.zeros(2,12,WIDTH),torch.ones(2,12,dtype=torch.bool))
        self.assertEqual(seq,[[],[]]);self.assertEqual(done,[True,True])
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
