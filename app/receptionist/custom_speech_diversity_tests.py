"""Synthetic append-only corpus and padding checks without external voices."""
import unittest
from custom_speech import np,LANGS,classes,DIM
from custom_speech_diversity import (planned_voices,entries,validate_extension,padded_variant,
                                    check_voice_split,ALL_CONDITIONS)
from custom_speech_v5_train import SpeakerPairs
class DiversityTests(unittest.TestCase):
    def test_preserve_held_out_speakers_and_pronunciation_identity(self):
        for lang in LANGS:check_voice_split(lang)
        es=planned_voices("es")
        self.assertEqual(len(es),7)
        self.assertEqual(len(set(v for v,_ in es)),4)
        self.assertEqual(len(planned_voices("en")),6)
    def test_extension_rejects_wrong_labels_or_missing_rows(self):
        lang="es";labels=classes(lang)
        meta=[{"voice":v,"pronunciation":pron,"class":label,"phrase":p,"condition":c,"pcmSha256":"a"*64}
              for v,pron in planned_voices(lang) for label,p in entries(lang) for c in ALL_CONDITIONS]
        x=np.zeros((len(meta),DIM),dtype=np.float32)
        y=np.array([labels.index(m["class"]) for m in meta])
        validate_extension(x,y,meta,lang)
        with self.assertRaises(ValueError):validate_extension(x[:-1],y[:-1],meta[:-1],lang)
        wrong=y.copy();wrong[0]=0
        with self.assertRaises(ValueError):validate_extension(x,wrong,meta,lang)
    def test_padding_never_deletes_nonzero_samples(self):
        original=(np.sin(np.arange(6400)*.08)*9000).astype("<i2").tobytes()
        out,f=padded_variant(original,np.random.default_rng(2))
        self.assertIn(original,out)
        self.assertGreater(len(out),len(original))
        self.assertEqual(f.shape,(DIM,))
    def test_kokoro_voice_is_neural_not_espeak(self):
        y=np.array([0,0,1,1,1])
        meta=[{"voice":v,"phrase":"negative" if i<2 else "positive"} for i,v in enumerate(["piper:a","kokoro:b","piper:a","kokoro:b","espeak:c"])]
        s=SpeakerPairs(y,meta,[],np.random.default_rng(12))
        _,pairs=s.batch()
        self.assertTrue(any(meta[a]["voice"]=="kokoro:b" or meta[b]["voice"]=="kokoro:b" for a,b in pairs))
if __name__=="__main__":unittest.main()
