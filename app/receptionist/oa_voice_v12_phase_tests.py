import unittest
from oa_voice_v12_phase_train import iterative,target_loss,NeuralPhase,torch,MELS,BINS,HOP
class Tests(unittest.TestCase):
    def test_four_iteration_actual_waveform_gradient(self):
        torch.manual_seed(9);m=NeuralPhase();mel=torch.rand(1,37,MELS);linear=torch.rand(1,37,BINS)
        wav,cons=iterative(mel,linear,m);target=torch.sin(torch.arange(36*HOP)[None,:]*.07)*.1
        loss,_=target_loss(wav,target,cons);loss.backward()
        self.assertTrue(bool(torch.isfinite(loss)));self.assertTrue(all(bool(torch.isfinite(p.grad).all()) for p in m.parameters()));self.assertGreater(float(m.front.weight.grad.abs().sum()),0)
if __name__=="__main__":
    torch.set_num_threads(2);unittest.main()
