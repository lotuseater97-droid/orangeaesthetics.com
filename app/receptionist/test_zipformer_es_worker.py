import base64
import math
import unittest
from types import SimpleNamespace
from zipformer_es_worker import inspect_online, handle

class ZipformerTests(unittest.TestCase):
    def test_real_online_log_scores_are_validated(self):
        r = inspect_online(SimpleNamespace(text="horario", tokens=["hora","rio"], ys_probs=[-0.12,-0.21]))
        self.assertAlmostEqual(r["confidence"], math.exp(-0.21))
        self.assertEqual(r["confidenceState"], "token-log-probability")
        for scores in (None, [], [-0.1], [-0.1,0.8], [-0.1,float("nan")]):
            r = inspect_online(SimpleNamespace(text="horario", tokens=["hora","rio"], ys_probs=scores))
            self.assertEqual(r["confidence"],0)

    def test_only_explicit_spanish_guided_synthetic_audio_can_decode(self):
        req = dict(synthetic=True,id=1,lang="es",rate=8000,context="menu",pcm=base64.b64encode(bytes(16000)).decode())
        self.assertEqual(handle(req,None)["confidenceState"],"silence")
        self.assertEqual(handle(dict(req,lang="en"),None)["confidenceState"],"restricted")
        self.assertEqual(handle(dict(req,context="restricted"),None)["confidenceState"],"restricted")
        with self.assertRaises(ValueError):
            handle(dict(req,synthetic=False),None)
        with self.assertRaises(ValueError):
            handle(dict(req,conditioning="quiet-gate"),None)

if __name__ == "__main__":
    unittest.main()
