import base64
import unittest
from types import SimpleNamespace as N
from whisper_worker import decode,handle,inspect_segments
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
