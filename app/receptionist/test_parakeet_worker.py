import base64
import math
import unittest
from types import SimpleNamespace
from parakeet_worker import inspect_result, handle

def result(text="Botox", tokens=("Bo", "tox"), scores=(-0.1, -0.4)):
    return SimpleNamespace(text=text, tokens=list(tokens), ys_log_probs=list(scores))

class ParakeetConfidenceTests(unittest.TestCase):
    def test_real_log_probabilities_not_assumed_certainty(self):
        r = inspect_result(result())
        self.assertAlmostEqual(r["confidence"], math.exp(-0.4))
        self.assertEqual(r["confidenceState"], "token-log-probability")
        self.assertEqual(r["tokenCount"], 2)
        self.assertEqual(r["scoreCount"], 2)

    def test_missing_mismatched_and_invalid_scores_fail_closed(self):
        for scores in ((), (-0.1,), (-0.1, float("nan")), (-0.1, 0.1),
                       (-0.1, float("-inf")), (-0.1, True)):
            self.assertEqual(inspect_result(result(scores=scores))["confidence"], 0.0)
        self.assertEqual(inspect_result(SimpleNamespace(text="Botox", tokens=["Botox"]))["confidence"], 0.0)

    def test_unknown_and_oversize_output_rejected(self):
        for value in ("", "[unk] Botox", "<unk>", "<|es|>", "a"*257):
            self.assertEqual(inspect_result(result(text=value))["text"], "")
        self.assertEqual(inspect_result(result(tokens=("<unk>", "tox")))["confidence"], 0)

    def test_silence_restricted_and_nonsynthetic_cannot_invoke_decoder(self):
        req = dict(synthetic=True, id=1, lang="es", rate=8000,
                   pcm=base64.b64encode(bytes(16000)).decode(), context="menu")
        self.assertEqual(handle(req, None)["confidenceState"], "silence")
        self.assertEqual(handle(dict(req, context="restricted"), None)["confidenceState"], "restricted")
        with self.assertRaises(ValueError):
            handle(dict(req, synthetic=False), None)

if __name__ == "__main__":
    unittest.main()
