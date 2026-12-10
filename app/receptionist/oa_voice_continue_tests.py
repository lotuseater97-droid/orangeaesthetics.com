import unittest
from oa_voice_continue_train import AlignedAcoustic,NeuralPhase,waveform_from_phase,spectral_distance,torch,MELS,BINS,WIDTH
class ContinuedVoiceTests(unittest.TestCase):
    def test_duration_alignment_is_bounded_and_learned(self):
        a=AlignedAcoustic(53)
        p=torch.tensor([[2,3,4,0],[5,6,7,8]]);n=torch.tensor([3,4]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,42)[None].repeat(2,1)
        mel,d=a(p,n,lang,pos);self.assertEqual(mel.shape,(2,42,MELS));self.assertTrue(torch.isfinite(mel).all())
        (mel.mean()+d.mean()).backward();self.assertTrue(torch.isfinite(a.token_duration.weight.grad).all())
        self.assertGreater(float(a.token_duration.weight.grad.abs().sum()),0.)
    def test_neural_phase_waveform_has_gradient(self):
        p=NeuralPhase();m=torch.rand(1,20,MELS);l=torch.rand(1,20,BINS)
        y=p(m,l);self.assertEqual(y.shape,(1,20,BINS,2))
        x=waveform_from_phase(l,y);self.assertEqual(x.shape,(1,19*160))
        loss=spectral_distance(x,torch.rand_like(x)*.05,256);loss.backward()
        self.assertTrue(torch.isfinite(p.out.weight.grad).all());self.assertGreater(float(p.out.weight.grad.abs().sum()),0.)
if __name__=="__main__":unittest.main()
