"""Run with explicit NumPy dependency in the custom-training workflow."""
import tempfile
import unittest
from pathlib import Path
from custom_speech import *
from custom_speech_train import VOICES,negative_phrases

class CustomSpeechTests(unittest.TestCase):
    def test_all_existing_treatments_and_numbers_and_contexts(self):
        for lang in LANGS:
            for label in ("botox","dysport","xeomin","prp","nad plus",*map(str,range(10))):
                self.assertIn(label,classes(lang))
            for label in ("fillers","micro needling","laser hair removal","iv therapy") if lang=="en" else ("rellenos","micro agujas","depilacion laser","terapia intravenosa"):
                self.assertIn(label,classes(lang))
            self.assertFalse(set(VOICES[lang]["train"])&set(VOICES[lang]["dev"]))
            self.assertFalse(set(negative_phrases(lang,"train"))&set(negative_phrases(lang,"dev")))

    def prediction(self,lang,label,score):
        labels=classes(lang);p=np.zeros(len(labels),dtype=np.float32)
        p[labels.index(label)]=score;p[labels.index(UNKNOWN) if label!=UNKNOWN else 1]=1-score
        return p

    def test_context_and_global_rejection_never_select_runner_up(self):
        for lang in LANGS:
            for label in ("1","9","botox","spanish" if lang=="en" else "espanol"):
                p=self.prediction(lang,label,.99)
                self.assertEqual(decide(p,lang,"restricted")["text"],"")
            self.assertEqual(decide(self.prediction(lang,"9",.99),lang,"menu")["text"],"")
            self.assertEqual(decide(self.prediction(lang,"botox",.8),lang,"price")["text"],"")
            self.assertEqual(decide(self.prediction(lang,UNKNOWN,.99),lang,"price")["text"],"")
            self.assertEqual(decide(self.prediction(lang,"botox",.99),lang,"price")["text"],"botox")
            self.assertEqual(decide(np.full(len(classes(lang)),float("nan")),lang,"price")["confidence"],0)
            self.assertTrue(decide(self.prediction(lang,"emergency" if lang=="en" else "emergencia",.99),lang,"restricted")["text"])

    def test_silence_and_bounded_features(self):
        self.assertIsNone(features(bytes(16000)))
        with self.assertRaises(ValueError):
            features(bytes(16002*8))
        wave=(np.sin(np.arange(8000)*.12)*6000).astype("<i2").tobytes()
        self.assertEqual(features(wave).shape,(DIM,))

    def test_real_train_save_load_and_predictions(self):
        rng=np.random.default_rng(42)
        n=len(classes("en"))
        x=np.eye(DIM,dtype=np.float32)[:n]
        y=np.arange(n)
        weights=train(x,y,n,42,epochs=2)
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"en.npz"
            save_model(path,"en",weights)
            restored=load_model(path,"en")
            np.testing.assert_allclose(forward(x,weights),forward(x,restored))
            with self.assertRaises(ValueError):
                load_model(path,"es")
            self.assertLess(path.stat().st_size,MAX_BYTES)
if __name__=="__main__":
    unittest.main()
