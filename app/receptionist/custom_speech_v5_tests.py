"""Actual small CPU optimization and speaker-pair invariants."""
import unittest
from custom_speech import np,classes,DIM
from custom_speech_cnn import ARCH_WIDE,forward_cnn
from custom_speech_v3_train import CommandCNN,torch
from custom_speech_v5_train import SpeakerPairs,pair_loss,train_candidate,BATCH_PAIRS,NEGATIVES
class V5Tests(unittest.TestCase):
    def setUp(self):
        torch.set_num_threads(2)
        n=len(classes("en"))
        self.y=np.repeat(np.arange(n),4)
        self.meta=[{"voice":v,"phrase":"fixture-"+str(k)} for k in range(n) for v in ("piper:a","piper:b","espeak:c","espeak:d")]
        self.x=np.random.default_rng(8).normal(size=(len(self.y),DIM)).astype(np.float32)
    def test_cross_voice_pairs_and_unknown_quota(self):
        s=SpeakerPairs(self.y,self.meta,[0,1],np.random.default_rng(12))
        idx,pairs=s.batch()
        self.assertEqual(len(idx),2*BATCH_PAIRS+NEGATIVES)
        self.assertEqual(int((self.y[idx]==0).sum()),NEGATIVES)
        for a,b in pairs:
            self.assertEqual(self.y[a],self.y[b])
            self.assertGreater(self.y[a],0)
            self.assertEqual(self.meta[a]["phrase"],self.meta[b]["phrase"])
            self.assertNotEqual(self.meta[a]["voice"],self.meta[b]["voice"])
    def test_contrastive_loss_favors_cross_speaker_command_similarity(self):
        y=torch.tensor([1,1,2,2,0]);sid=torch.tensor([0,1,0,1,2])
        good=torch.tensor([[1.,0,0],[1.,0,0],[0,1.,0],[0,1.,0],[0,0,1.]])
        bad=torch.tensor([[1.,0,0],[0,1.,0],[1.,0,0],[0,1.,0],[0,0,1.]])
        self.assertLess(float(pair_loss(good,y,sid)),float(pair_loss(bad,y,sid)))
        with self.assertRaises(ValueError):pair_loss(good,y,torch.zeros_like(sid))
    def test_actual_warm_start_training_changes_weights(self):
        old=CommandCNN(len(classes("en")),ARCH_WIDE).eval().arrays()
        model,metrics=train_candidate(self.x,self.y,self.meta,old,42,epochs=1,batches=1)
        new=model.arrays()
        self.assertTrue(any(not np.array_equal(a,b) for a,b in zip(old,new)))
        self.assertTrue(np.isfinite(forward_cnn(self.x[:4],new,ARCH_WIDE)).all())
        self.assertEqual(sum(metrics["sampledBySpeaker"].values()),2*BATCH_PAIRS+NEGATIVES)
if __name__=="__main__":
    unittest.main()
