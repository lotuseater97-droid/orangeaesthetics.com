import json
import tempfile
import unittest
import wave
from pathlib import Path
from vosk_adapter import recognize_wav

class MockRecognizer:
    def __init__(self, rate, detail=True):
        self.rate = rate
        self.detail = detail
    def SetWords(self, flag):
        assert flag
    def AcceptWaveform(self, chunk):
        return False
    def FinalResult(self):
        return json.dumps({"text":"price botox", "result":[{"conf":0.92},{"conf":0.8}] if self.detail else []})

class AdapterTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "demo.wav"
    def tearDown(self):
        self.temp.cleanup()
    def make(self, channels=1, rate=8000, frames=2000):
        with wave.open(str(self.path), "wb") as out:
            out.setnchannels(channels)
            out.setsampwidth(2)
            out.setframerate(rate)
            out.writeframes(bytes(frames * channels * 2))
    def test_narrowband_and_confidence(self):
        self.make()
        result = recognize_wav(self.path, MockRecognizer, synthetic=True)
        self.assertEqual(result, {"text":"price botox","confidence":0.8,"synthetic":True})
    def test_missing_confidence_fails_closed(self):
        self.make(rate=16000)
        result = recognize_wav(self.path, lambda rate: MockRecognizer(rate, False), synthetic=True)
        self.assertEqual(result["confidence"], 0)
    def test_reject_non_synthetic_and_stereo(self):
        self.make()
        with self.assertRaises(ValueError):
            recognize_wav(self.path, MockRecognizer)
        self.make(channels=2)
        with self.assertRaises(ValueError):
            recognize_wav(self.path, MockRecognizer, synthetic=True)
    def test_reject_bad_sample_rate_and_long_audio(self):
        self.make(rate=44100)
        with self.assertRaises(ValueError):
            recognize_wav(self.path, MockRecognizer, synthetic=True)
        self.make(frames=160001)
        with self.assertRaises(ValueError):
            recognize_wav(self.path, MockRecognizer, synthetic=True)

if __name__ == "__main__":
    unittest.main()
