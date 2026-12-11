import itertools,math,unittest
from oa_public_language_decoder import Ngram,NeuralLM,prefix_beam,batch_lm,inventory,torch,nn,np
from oa_public_masked_train import MaskedAcoustic,prepare_batch,loss_fn
from oa_human_asr_train import collapse
from oa_human_corpus import ALPHABET
class Tests(unittest.TestCase):
    def test_ngram_normalizes_and_prefix_ctc(self):
        n=Ngram(4,[[1,2],[1,2],[1,3]])
        for p in ([],[1],[1,2],[3,3]):
            self.assertAlmostEqual(sum(n.probability(p,c) for c in (1,2,3,5)),1.)
        p=np.array([[.45,.4,.15],[.5,.4,.1],[.3,.55,.15]])
        totals={}
        for path in itertools.product(range(3),repeat=3):
            q=tuple(x for i,x in enumerate(path) if x and (i==0 or x!=path[i-1]))
            totals[q]=totals.get(q,0)+math.prod(p[i,x] for i,x in enumerate(path))
        self.assertEqual(prefix_beam(np.log(p),beam=32),max(totals,key=totals.get))
        # Repeat separated by blank must not collapse to one token.
        q=np.log(np.array([[.01,.98,.01],[.98,.01,.01],[.01,.98,.01]]))
        self.assertEqual(prefix_beam(q,beam=16),(1,1))
    def test_train_only_inventory_and_neural_gradient(self):
        texts=[{"lang":"en","part":"train","text":"the tree"},{"lang":"es","part":"train","text":"la niña"},{"lang":"en","part":"validation","text":"zzzzzz"}]
        p=inventory(texts);self.assertNotIn("zz",p.table["en"])
        s=p.encode("en","the tree");self.assertEqual(p.decode("en",s),"the tree")
        m=NeuralLM(len(p.table["en"]));x,y=batch_lm([s],m.size);loss=nn.functional.cross_entropy(m(x).transpose(1,2),y,ignore_index=0);loss.backward()
        self.assertTrue(bool(torch.isfinite(loss)));self.assertGreater(float(m.out.weight.grad.abs().sum()),0)
    def test_masked_input_excludes_target_and_learns(self):
        f=np.random.default_rng(2).uniform(-1,1,(71,40)).astype(np.float32);g=f[:57].copy()
        raw,v,target,mask=prepare_batch([f,g],[1,2])
        self.assertTrue(bool((raw[mask.repeat_interleave(2,dim=1)]==0).all()))
        self.assertFalse(bool((mask&~v).any()))
        model=MaskedAcoustic();loss=loss_fn(model,[f,g],[1,2]);loss.backward()
        self.assertTrue(bool(torch.isfinite(loss)));self.assertGreater(float(model.front.weight.grad.abs().sum()),0.)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
