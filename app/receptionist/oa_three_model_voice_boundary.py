"""Numeric-only regression for the saturated duration / inverse STFT boundary."""
import unittest
from oa_voice_runtime import bounded_frames,MAX_RUNTIME_FRAMES
from oa_voice_math import np,RATE,FFT,HOP,BINS,reconstruct,stft

class VoiceBoundaryTests(unittest.TestCase):
    def test_saturated_duration_round_trip(self):
        n=bounded_frames(8.0)
        self.assertEqual(n,MAX_RUNTIME_FRAMES)
        self.assertLessEqual((n-1)*HOP,RATE*8+FFT)
        self.assertGreater(n*HOP,RATE*8+FFT)
        x=reconstruct(np.full((n,BINS),.5,dtype=np.float32),iterations=1)
        self.assertEqual(len(x),(n-1)*HOP)
        self.assertEqual(stft(x).shape,(n,BINS))
        self.assertTrue(np.isfinite(x).all())
    def test_nonfinite_duration_rejected(self):
        for v in (float("nan"),float("inf"),-float("inf")):
            with self.assertRaises(ValueError):bounded_frames(v)
        self.assertEqual(bounded_frames(-8.0),16)

if __name__=="__main__":unittest.main()
