import base64
import unittest
from types import SimpleNamespace as N
from whisper_worker import decode,handle,inspect_segments,transcribe_options,MIN_SEGMENT_LOGPROB,MAX_NO_SPEECH
class WhisperTests(unittest.TestCase):
    def test_confidence_and_segment_rejection(self):
        good=N(text="callback",avg_logprob=-0.3,no_speech_prob=0.1,words=[N(probability=.9)])
        self.assertEqual(inspect_segments([good])["text"],"callback")
        for replacement in ({"avg_logprob":-1.1},{"no_speech_prob":.6},{"words":[N(probability=.64)]},{"words":[]},{"words":[N(probability=float("nan"))]}):
            bad=N(**{**vars(good),**replacement})
            self.assertEqual(inspect_segments([bad])["text"],"")
        self.assertEqual(inspect_segments([])["confidence"],0)
    def test_silent_audio_never_invokes_model(self):
        req={"synthetic":True,"id":1,"lang":"en","rate":8000,"pcm":base64.b64encode(bytes(1600)).decode()}
        self.assertEqual(handle(req,None)["text"],"")
        for change in ({"synthetic":False},{"rate":44100},{"lang":"xx"},{"context":"no"},{"pcm":"#?"},{"id":True}):
            with self.assertRaises(ValueError):
                decode({**req,**change})

    def test_contextual_hints_only_in_guided_choices_and_unchanged_gates(self):
        for lang in ("en","es"):
            for context in ("menu","price","service"):
                raw=transcribe_options(lang,context)
                hinted=transcribe_options(lang,context,"contextual")
                self.assertEqual(raw["beam_size"],1)
                self.assertEqual(hinted["beam_size"],3)
                self.assertTrue(hinted["hotwords"])
                self.assertNotIn("hotwords",raw)
                self.assertEqual({k:v for k,v in hinted.items() if k not in ("beam_size","hotwords")},{k:v for k,v in raw.items() if k!="beam_size"})
                self.assertEqual(hinted["log_prob_threshold"],MIN_SEGMENT_LOGPROB)
                self.assertEqual(hinted["no_speech_threshold"],MAX_NO_SPEECH)
            for context in ("restricted","legacy"):
                self.assertEqual(transcribe_options(lang,context,"contextual"),transcribe_options(lang,context))
        self.assertNotIn("Botox",transcribe_options("es","menu","contextual")["hotwords"])
        self.assertIn("Xeomin",transcribe_options("es","price","contextual")["hotwords"])
        with self.assertRaises(ValueError):
            transcribe_options("en","menu","unsupported")
