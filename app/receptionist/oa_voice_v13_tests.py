import unittest
from oa_voice_v13_objective import waveform_features,torch
from oa_sequence import features
from oa_voice_math import np
class Tests(unittest.TestCase):
    def test_feature_parity_and_gradient(self):
        t=torch.arange(16000,dtype=torch.float32);x=(.2*torch.sin(t*.09)+.07*torch.sin(t*.27))[None].requires_grad_()
        y=waveform_features(x)
        pcm=(x.detach().numpy()[0,::2]*32767).astype("<i2").tobytes()
        ref=features(pcm)
        self.assertIsNotNone(ref);self.assertEqual(tuple(y.shape[1:]),ref.shape)
        self.assertTrue(np.allclose(y.detach().numpy()[0],ref,atol=2e-4,rtol=2e-4))
        y.square().mean().backward();self.assertTrue(bool(torch.isfinite(x.grad).all()));self.assertGreater(float(x.grad.abs().sum()),0)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
