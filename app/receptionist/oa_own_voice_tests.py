import unittest
from oa_voice_math import np,RATE,MAX_FRAMES,MELS,BINS,spec,reconstruct
from oa_own_voice_data import split,HOLDOUT
from oa_own_voice_train import Acoustic,SpectralVocoder,torch
class Tests(unittest.TestCase):
    def test_spectral_wave_roundtrip(self):
        x=np.sin(np.arange(3200)*.07).astype(np.float32)*.3
        m,s=spec(x);out=reconstruct(s,iterations=4)
        self.assertEqual(len(out),3200);self.assertTrue(np.isfinite(out).all());self.assertGreater(float(np.std(out)),.001)
        self.assertEqual(spec(out)[0].shape,m.shape)
    def test_phrase_and_source_split(self):
        hold=next(iter(HOLDOUT))
        for i in range(100):
            p="synthetic phrase "+str(i);a=split("en",p,"train-voice");b=split("en",p,hold)
            self.assertEqual(b,"new_source" if a=="dev_phrase" else "excluded")
    def test_actual_update_and_dynamic_forward(self):
        torch.set_num_threads(2);a=Acoustic(53);v=SpectralVocoder()
        p=torch.tensor([[2,3,4],[5,6,0]]);l=torch.tensor([3,2]);lang=torch.tensor([0,1])
        pos=torch.linspace(0,1,25).repeat(2,1)
        before=a.emb.weight.detach().clone()
        m,d=a(p,l,lang,pos);s=v(m)
        self.assertEqual(tuple(m.shape),(2,25,MELS));self.assertEqual(tuple(s.shape),(2,25,BINS))
        loss=m.mean()+s.mean()+d.square().mean();loss.backward()
        opt=torch.optim.AdamW(list(a.parameters())+list(v.parameters()),lr=.001);opt.step()
        self.assertFalse(torch.equal(before,a.emb.weight))
if __name__=="__main__":unittest.main()
