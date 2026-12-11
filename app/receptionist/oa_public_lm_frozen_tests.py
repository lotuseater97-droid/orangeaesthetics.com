import itertools,math,unittest
from oa_public_lm_frozen_compare import nbest,acoustic_score,rerank,torch,np,NeuralLM
class Tests(unittest.TestCase):
    def test_exact_tiny_ctc(self):
        p=np.array([[.45,.4,.15],[.5,.4,.1],[.3,.55,.15]])
        totals={}
        for path in itertools.product(range(3),repeat=3):
            q=tuple(x for i,x in enumerate(path) if x and (i==0 or x!=path[i-1]))
            totals[q]=totals.get(q,0)+math.prod(p[i,x] for i,x in enumerate(path))
        seq=nbest(np.log(p),beam=32,symbols=2)
        self.assertEqual(seq[0],max(totals,key=totals.get))
        z=torch.tensor(np.log(p),dtype=torch.float32);s=acoustic_score(z,seq)
        for i,q in enumerate(seq):self.assertAlmostEqual(math.exp(float(s[i])),totals[q],places=5)
        model=NeuralLM(3).eval();self.assertIn(rerank(z,model,seq),seq)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
