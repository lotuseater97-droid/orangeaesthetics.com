import base64
import json
import struct
import unittest
from full_vosk_es_worker import handle

def request(**overrides):
    return dict(dict(synthetic=True, id=1, lang="es", context="menu", rate=8000,
                     pcm=base64.b64encode(struct.pack("<h", 1200)*8000).decode()), **overrides)

class FakeDecoder:
    def __init__(self, detail):
        self.detail = detail
        self.words = False
    def SetWords(self, value):
        self.words = value
    def AcceptWaveform(self, chunk):
        assert self.words
        return False
    def FinalResult(self):
        return json.dumps({"text":"solicitar cita", "result":self.detail})

class FullSpanishTests(unittest.TestCase):
    def test_actual_minimum_word_confidence_and_resampling_contract(self):
        rates = []
        def factory(rate):
            rates.append(rate)
            return FakeDecoder([{"word":"solicitar","conf":0.91},{"word":"cita","conf":0.73}])
        r = handle(request(), factory)
        self.assertEqual(rates,[16000])
        self.assertEqual(r["text"],"solicitar cita")
        self.assertEqual(r["confidence"],0.73)
        self.assertEqual(r["confidenceState"],"word-confidence")

    def test_incomplete_word_scores_fail_closed(self):
        r = handle(request(),lambda rate:FakeDecoder([{"word":"solicitar","conf":0.91}]))
        self.assertEqual(r["confidence"],0)
        self.assertEqual(r["confidenceState"],"zero-or-unavailable")
        with self.assertRaises(ValueError):
            handle(request(),lambda rate:FakeDecoder([{"conf":1.1},{"conf":0.5}]))

    def test_synthetic_spanish_context_and_silence_guard(self):
        self.assertEqual(handle(request(lang="en"),None)["confidenceState"],"restricted")
        self.assertEqual(handle(request(context="restricted"),None)["confidenceState"],"restricted")
        self.assertEqual(handle(request(pcm=base64.b64encode(bytes(16000)).decode()),None)["confidenceState"],"silence")
        for overrides in ({"synthetic":False},{"conditioning":"quiet-gate"},{"decoding":"unconstrained"}):
            with self.assertRaises(ValueError):
                handle(request(**overrides),None)

if __name__ == "__main__":
    unittest.main()
