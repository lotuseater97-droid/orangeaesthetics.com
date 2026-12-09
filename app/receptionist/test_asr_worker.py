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

    def test_unconstrained_decoder_is_opt_in_guided_context_only(self):
        class FreeRecognizer(FakeRecognizer):
            def FinalResult(self):
                return json.dumps({"text":"solicitud de cita","result":[{"conf":.9},{"conf":.8},{"conf":.9}]})
        req={"id":1,"synthetic":True,"lang":"es","rate":8000,"pcm":base64.b64encode(bytes(1600)).decode(),"context":"menu"}
        factories={"es":lambda rate:FakeRecognizer(),("es","menu"):lambda rate:FakeRecognizer(),("es","unconstrained"):lambda rate:FreeRecognizer()}
        self.assertEqual(worker.handle_request(req,factories)["text"],"callback")
        self.assertEqual(worker.handle_request({**req,"decoding":"unconstrained"},factories)["text"],"solicitud de cita")
        for change in ({"context":"restricted"},{"context":"legacy"},{"conditioning":"quiet-gate"},{"decoding":"anything"}):
            with self.assertRaises(ValueError):
                worker.handle_request({**req,"decoding":"unconstrained",**change},factories)
