"""Targeted training-only tests; keep NumPy/Piper out of normal installation."""
import unittest
from custom_speech import LANGS,VOCAB,classes,normalize,train,DIM,np
from custom_speech_v2_assets import validate_plan,ASSETS,RESERVED
from custom_speech_v2_train import expanded_negatives,speakers,validate_split,augment_v2,render_entry,MAX_RENDER_ATTEMPTS

class V2Tests(unittest.TestCase):
    def test_frozen_speaker_split_and_hard_negatives(self):
        validate_plan()
        validate_split()
        for lang in LANGS:
            training=speakers(lang,"train");dev=speakers(lang,"dev")
            self.assertGreaterEqual(len([x for x in training if x[1]]),3)
            self.assertGreaterEqual(len([x for x in dev if x[1]]),1)
            self.assertFalse(RESERVED.intersection(x[1] for x in training+dev))
            neg=expanded_negatives(lang,"train")
            self.assertGreater(len(neg),80)
            approved={normalize(p) for v in VOCAB[lang].values() for p in v["phrases"]}
            self.assertFalse(approved.intersection(map(normalize,neg)))

    def test_complete_utterance_bounded_augmentation(self):
        pcm=(np.sin(np.arange(12000)*.12)*6000).astype("<i2").tobytes()
        for condition in ("clean","phone12db","phone6db","phone18db"):
            a=augment_v2(pcm,np.random.default_rng(5),condition,True)
            self.assertEqual(a,augment_v2(pcm,np.random.default_rng(5),condition,True))
            self.assertTrue(20000<=len(a)<=27000 and len(a)%2==0)
            self.assertEqual(len(augment_v2(pcm,np.random.default_rng(5),condition,False)),len(pcm))

    def test_bounded_unknown_weight(self):
        n=len(classes("en"));x=np.eye(DIM,dtype=np.float32)[:n];y=np.arange(n)
        weights=train(x,y,n,42,epochs=1,unknown_weight=4,max_per_class=192)
        self.assertTrue(all(np.isfinite(w).all() for w in weights))
        for w in (0,9,True):
            with self.assertRaises(ValueError):
                train(x,y,n,42,epochs=1,unknown_weight=w)

    def test_short_synthetic_utterance_retries_without_dropping_conditions(self):
        good=(np.sin(np.arange(12000)*.12)*6000).astype("<i2").tobytes()
        called=[]
        def render(attempt):
            called.append(attempt)
            return (bytes(800) if attempt==0 else good),1.0
        length,retries,samples=render_entry(render,np.random.default_rng(7),("clean","phone12db"),True,"fixture","seis")
        self.assertEqual(called,[0,1])
        self.assertEqual(retries,1)
        self.assertEqual([s[0] for s in samples],["clean","phone12db"])
        called.clear()
        def unusable(attempt):
            called.append(attempt)
            return bytes(800),1.0
        with self.assertRaisesRegex(ValueError,"Exhausted"):
            render_entry(unusable,np.random.default_rng(7),("clean",),False,"fixture","seis")
        self.assertEqual(called,list(range(MAX_RENDER_ATTEMPTS)))

if __name__=="__main__":
    unittest.main()
