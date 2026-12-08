import base64
import unittest
import wave
import json
from asr_worker_test_support import load_worker

worker = load_worker()
class FakeRecognizer:
    def SetWords(self, flag):
        pass
    def AcceptWaveform(self, chunk):
        return False
    def FinalResult(self):
        return json.dumps({"text":"callback","result":[{"conf":0.9}]})

class WorkerTest(unittest.TestCase):
    def test_pcm_resample(self):
        with wave.open(worker.pcm_wav(bytes(1600),8000),"rb") as w:
            self.assertEqual(w.getframerate(),16000)
            self.assertEqual(w.getnchannels(),1)
            self.assertGreater(w.getnframes(),1500)
    def test_valid_request_and_rejections(self):
        req={"id":1,"synthetic":True,"lang":"en","rate":8000,"pcm":base64.b64encode(bytes(1600)).decode()}
        factories={"en":lambda rate: FakeRecognizer()}
        self.assertEqual(worker.handle_request(req,factories)["text"],"callback")
        for change in ({"synthetic":False},{"rate":44100},{"pcm":"#?"},{"id":True},{"lang":"xx"}):
            with self.assertRaises(ValueError):
                worker.handle_request({**req,**change},factories)
    def test_bounded_audio(self):
        for data in (b"",b"a",bytes(128002)):
            with self.assertRaises(ValueError):
                worker.pcm_wav(data,8000)
