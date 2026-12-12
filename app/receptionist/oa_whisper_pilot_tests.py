import unittest
import torch
from oa_whisper_pilot_learning import schedule,tensor_hash,pad,validate_control_metadata,CONTROL_DATA,PILOT_CORPUS,PILOT_SOURCE
class Tests(unittest.TestCase):
    def test_control_provenance_schema(self):
        # Reproduce the actual producer shape: heldTraining is in d, not c.
        c={"dataManifestSha256":CONTROL_DATA,"diagnosticOnly":True,
           "canExecute":False,"promotionAllowed":False}
        d={"schema":"oa-whisper-inspired-logmel-control-v1","diagnosticOnly":True,
           "canExecute":False,"heldTraining":False,"heldAudioDecoded":False,
           "testReserved":True,"noExternalPretrainedModel":True,
           "pilotCorpusSha256":PILOT_CORPUS,"sourceSha256":PILOT_SOURCE,
           "sampleRate":16000,"melBands":80}
        validate_control_metadata(c,d)
        for key in d:
            with self.subTest(missing=key), self.assertRaises(ValueError):
                validate_control_metadata(c,{k:v for k,v in d.items() if k!=key})
            with self.subTest(altered=key), self.assertRaises(ValueError):
                validate_control_metadata(c,{**d,key:None})
        for key in c:
            with self.subTest(missing=key), self.assertRaises(ValueError):
                validate_control_metadata({k:v for k,v in c.items() if k!=key},d)
        with self.assertRaises(ValueError):
            validate_control_metadata({**c,"heldTraining":True},d)
        with self.assertRaises(ValueError):
            validate_control_metadata(c,{**d,"heldTraining":True})
    def test_profile_matches_all_twelve_hashes(self):
        from oa_whisper_pilot_profile import exact_match
        expected=[str(i) for i in range(12)]
        self.assertTrue(exact_match(expected,expected.copy()))
        self.assertFalse(exact_match(expected,expected[:-1]))
        self.assertFalse(exact_match(expected,expected[:-1]+["different"]))
        self.assertFalse(exact_match(expected,expected[::-1]))
        self.assertFalse(exact_match([],[]))
    def test_exact_schedule(self):
        rows=[{"seconds":1.+i%18} for i in range(2500)]
        a=schedule(rows);b=schedule(rows);self.assertEqual(a,b)
        self.assertEqual(sorted(i for q in a for i in q),list(range(len(rows))))
    def test_tensor_optimizer_hash(self):
        p=torch.nn.Parameter(torch.tensor([1.,2.]));o=torch.optim.AdamW([p],lr=.001)
        p.sum().backward();o.step();a=tensor_hash(o.state_dict())
        self.assertEqual(a,tensor_hash(o.state_dict()))
        o.zero_grad();p.square().sum().backward();o.step();self.assertNotEqual(a,tensor_hash(o.state_dict()))
    def test_padding(self):
        a,b=pad([torch.ones(10,80),torch.ones(20,80)])
        self.assertEqual(tuple(a.shape),(2,20,80));self.assertEqual(b.tolist(),[10,20])
        self.assertEqual(float(a[0,10:].abs().sum()),0.)
if __name__=="__main__":unittest.main()
