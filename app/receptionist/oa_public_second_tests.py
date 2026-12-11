import unittest
from oa_public_second_train import draw
from oa_public_second_objective import actual_history,torch
from oa_public_expanded_model import SentenceHead,NeuralLM
from oa_sequence import np
class Tests(unittest.TestCase):
    def test_new_pool_coverage(self):
        sizes={"en:new":1430,"es:new":766,"en:old":3327,"es:old":2825,"en:first":1465,"es:first":317}
        rng=np.random.default_rng(7);d={k:[] for k in sizes};u={k:set() for k in sizes}
        for _ in range(512):self.assertEqual(len(draw(rng,d,u,sizes)),10)
        self.assertEqual(len(u["en:new"]),1430);self.assertEqual(len(u["es:new"]),766)
    def test_actual_history_gradient(self):
        head=SentenceHead(NeuralLM(7))
        memory=torch.randn(2,16,128,requires_grad=True);valid=torch.ones(2,16,dtype=torch.bool)
        loss,stats=actual_history(head,memory,valid,[[1,2,3],[2,3]])
        loss.backward();self.assertTrue(bool(torch.isfinite(loss)));self.assertGreater(stats["actualHistoryTokens"],0);self.assertTrue(bool(torch.isfinite(memory.grad).all()))
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
