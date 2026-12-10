"""Explicit CPU training workflow tests; not a normal install dependency."""
import tempfile
import unittest
from pathlib import Path
from custom_speech import np,DIM,classes,MIN_SCORE
from custom_speech_cnn import *
from custom_speech_v3_train import CommandCNN,torch_probs,balanced_epoch,train_cnn,torch

class CNNTests(unittest.TestCase):
    def test_actual_export_parity_both_languages(self):
        rng=np.random.default_rng(52)
        for arch in (ARCH,ARCH_WIDE):
            for lang in LANGS:
                model=CommandCNN(len(classes(lang)),arch).eval()
                weights=model.arrays()
                x=rng.normal(size=(4,DIM)).astype(np.float32)
                with tempfile.TemporaryDirectory() as d:
                    p=Path(d)/"model.npz"
                    save_cnn(p,lang,weights,arch)
                    loaded=load_cnn(p,lang,arch)
                    np.testing.assert_allclose(forward_cnn(x,loaded,arch),torch_probs(model,x),rtol=2e-4,atol=2e-5)
                    self.assertLess(p.stat().st_size,500000 if arch==ARCH else 5000000)
                    with self.assertRaises(ValueError):
                        load_cnn(p,"es" if lang=="en" else "en",arch)
                    with self.assertRaises(ValueError):
                        load_cnn(p,lang,ARCH_WIDE if arch==ARCH else ARCH)
                    self.assertEqual(recognize_cnn(bytes(16000),8000,lang,"menu",loaded,arch)["text"],"")
                weights[0][0,0,0,0]=float("nan")
                with self.assertRaises(ValueError):
                    validate(weights,lang,arch)

    def test_balanced_unknown_and_actual_training(self):
        torch.set_num_threads(2)
        n=len(classes("en"))
        y=np.repeat(np.arange(n),2)
        x=np.random.default_rng(42).normal(size=(len(y),DIM)).astype(np.float32)
        idx=balanced_epoch(y,np.random.default_rng(123))
        self.assertTrue(.30<np.mean(y[idx]==0)<.34)
        for arch in (ARCH,ARCH_WIDE):
            model=train_cnn(x,y,n,42,epochs=1,arch=arch)
            scores=forward_cnn(x[:2],model.arrays(),arch)
            self.assertTrue(np.isfinite(scores).all())
            np.testing.assert_allclose(scores.sum(axis=1),1,atol=1e-6)
if __name__=="__main__":
    unittest.main()
