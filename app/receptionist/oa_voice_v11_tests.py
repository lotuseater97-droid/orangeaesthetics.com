import unittest
from oa_voice_v11_objective import wave_objective,NeuralPhase,torch
from oa_voice_math import MELS,BINS,HOP
class Tests(unittest.TestCase):
    def test_finite_wave_gradient_frozen_phase(self):
        torch.manual_seed(31);phase=NeuralPhase().eval();phase.requires_grad_(False)
        mel=torch.rand(1,40,MELS,requires_grad=True);linear=torch.rand(1,40,BINS,requires_grad=True)
        target=torch.sin(torch.arange(39*HOP)[None,:]*.07)*.1
        loss,stats=wave_objective(mel,linear,phase,target)
        self.assertTrue(bool(torch.isfinite(loss)));loss.backward()
        self.assertGreater(float(mel.grad.abs().sum()),0.)
        self.assertGreater(float(linear.grad.abs().sum()),0.)
        self.assertTrue(all(p.grad is None for p in phase.parameters()))
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
