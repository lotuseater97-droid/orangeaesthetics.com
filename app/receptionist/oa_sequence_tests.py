"""Actual sequence optimization and strict routing contracts on CPU."""
import unittest
import numpy as np
from oa_sequence import features,collapse_ctc,decide,LABELS,DIMS,LANGS,BANDS,MIN_SCORE
from oa_sequence_corpus import validate_plan,lexicon_plan
from oa_sequence_train import SequenceModel,parameters,collate,loss_for,torch
class SequenceTests(unittest.TestCase):
    def test_real_time_resolution_and_silence(self):
        a=(np.sin(np.arange(3200)*.08)*9000).astype("<i2").tobytes()
        b=a+a
        self.assertIsNone(features(bytes(6400)))
        self.assertGreater(len(features(b)),len(features(a)))
        self.assertEqual(features(a).shape[1],BANDS)
    def test_global_winner_and_phone_agreement(self):
        lex={("en",(2,3)):{"staff"}}
        scores=np.full(len(LABELS),-10.,dtype=np.float32);scores[LABELS.index(("en","staff"))]=10
        self.assertEqual(decide(scores,(2,3),"en","menu",lex)["decision"],"accepted")
        for seq,lang in (((2,3,4),"en"),((2,3),"es")):
            self.assertEqual(decide(scores,seq,lang,"menu",lex)["decision"],"rejected")
        self.assertEqual(decide(scores,(2,3),"en","menu",{("en",(2,3)):{"staff","emergency"}})["decision"],"rejected")
        scores[:]=-10;scores[LABELS.index(("en","1"))]=10
        self.assertEqual(decide(scores,(2,),"en","restricted",{("en",(2,)):{"1"}})["decision"],"rejected")
        self.assertEqual(collapse_ctc([0,2,2,0,2,3,3,0]),(2,2,3))
    def test_actual_50m_parameter_count_and_forward(self):
        torch.set_num_threads(2)
        m=SequenceModel(80,**DIMS).eval()
        self.assertTrue(40_000_000<=parameters(m)<=60_000_000)
        with torch.no_grad():
            phone,intent,l=m(torch.zeros(1,48,BANDS),torch.tensor([48]),torch.tensor([1]))
        self.assertEqual(tuple(phone.shape),(1,24,80))
        self.assertEqual(tuple(intent.shape),(1,len(LABELS)))
        self.assertEqual(l.tolist(),[24])
    def test_actual_small_dual_objective_update(self):
        torch.set_num_threads(2);m=SequenceModel(16,width=32,layers=2,heads=4,ff=64)
        f=np.random.default_rng(3).normal(size=(60,BANDS)).astype(np.float32)
        batch=collate([(f,{"lang":"en","label":"staff","phones":[2,3,4]}),
                       (f[:42],{"lang":"es","label":"personal","phones":[5,6,7]})])
        opt=torch.optim.AdamW(m.parameters(),lr=.001)
        before=m.front.weight.detach().clone()
        loss,_,_=loss_for(m,batch);self.assertTrue(bool(torch.isfinite(loss)))
        loss.backward();opt.step()
        self.assertFalse(torch.equal(before,m.front.weight))
    def test_training_only_voice_and_phone_plan(self):
        validate_plan();tokens,lookup,lex=lexicon_plan()
        self.assertTrue(3<=len(tokens)<=512)
        self.assertNotEqual(lookup["en"]["staff"],lookup["en"]["operator"])
        self.assertTrue(all(r["label"]!="__unknown__" for v in lex.values() for r in v))
if __name__=="__main__":unittest.main()
