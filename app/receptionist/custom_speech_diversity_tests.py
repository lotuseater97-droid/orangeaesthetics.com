"""Synthetic append-only corpus and padding checks without external voices."""
import unittest
import tempfile
from pathlib import Path
from custom_speech import np,LANGS,classes,DIM,features
from custom_speech_diversity import (planned_voices,entries,validate_extension,padded_variant,
                                    check_voice_split,ALL_CONDITIONS,prepare_synthetic_pcm,waveform_stats,
                                    shard_identity,write_shard,read_shard,shard_path,render_extended_entry)
from custom_speech_v5_train import SpeakerPairs
class DiversityTests(unittest.TestCase):
    def test_preserve_held_out_speakers_and_pronunciation_identity(self):
        for lang in LANGS:check_voice_split(lang)
        es=planned_voices("es")
        self.assertEqual(len(es),7)
        self.assertEqual(len(set(v for v,_ in es)),4)
        self.assertEqual(len(planned_voices("en")),6)
    def test_extension_rejects_wrong_labels_or_missing_rows(self):
        lang="es";labels=classes(lang)
        meta=[{"voice":v,"pronunciation":pron,"class":label,"phrase":p,"condition":c,"pcmSha256":"a"*64}
              for v,pron in planned_voices(lang) for label,p in entries(lang) for c in ALL_CONDITIONS]
        x=np.zeros((len(meta),DIM),dtype=np.float32)
        y=np.array([labels.index(m["class"]) for m in meta])
        validate_extension(x,y,meta,lang)
        with self.assertRaises(ValueError):validate_extension(x[:-1],y[:-1],meta[:-1],lang)
        wrong=y.copy();wrong[0]=0
        with self.assertRaises(ValueError):validate_extension(x,wrong,meta,lang)
    def test_padding_never_deletes_nonzero_samples(self):
        original=(np.sin(np.arange(6400)*.08)*9000).astype("<i2").tobytes()
        out,f=padded_variant(original,np.random.default_rng(2))
        self.assertIn(original,out)
        self.assertGreater(len(out),len(original))
        self.assertEqual(f.shape,(DIM,))
    def test_kokoro_voice_is_neural_not_espeak(self):
        y=np.array([0,0,1,1,1])
        meta=[{"voice":v,"phrase":"negative" if i<2 else "positive"} for i,v in enumerate(["piper:a","kokoro:b","piper:a","kokoro:b","espeak:c"])]
        s=SpeakerPairs(y,meta,[],np.random.default_rng(12))
        _,pairs=s.batch()
        self.assertTrue(any(meta[a]["voice"]=="kokoro:b" or meta[b]["voice"]=="kokoro:b" for a,b in pairs))
    def test_short_whole_waveform_repair_does_not_change_runtime_gate(self):
        short=np.round(np.sin(np.arange(960)*.08)*8500).astype("<i2").tobytes()
        self.assertIsNone(features(short))
        self.assertEqual(waveform_stats(short)["featureGate"],"short-active-span")
        fixed,quality=prepare_synthetic_pcm(short)
        self.assertGreater(quality["stretch"],1)
        self.assertGreater(len(fixed),len(short))
        self.assertEqual(fixed[:2],short[:2]);self.assertEqual(fixed[-2:],short[-2:])
        self.assertIsNotNone(features(fixed))
        self.assertIsNone(features(short))
        quiet=np.round(np.sin(np.arange(3200)*.08)*100).astype("<i2").tobytes()
        # Peak below the explicit source floor must fail, not be amplified.
        with self.assertRaises(ValueError):prepare_synthetic_pcm(quiet)
        quiet=np.round(np.sin(np.arange(3200)*.08)*210).astype("<i2").tobytes()
        fixed,quality=prepare_synthetic_pcm(quiet)
        self.assertGreater(quality["gain"],1);self.assertLessEqual(quality["gain"],8)
        self.assertEqual(len(fixed),len(quiet));self.assertIsNotNone(features(fixed))
        for unusable in (bytes(3200),np.full(3200,1000,dtype="<i2").tobytes(),short[:640]):
            with self.assertRaises(ValueError):prepare_synthetic_pcm(unusable)
    def test_retry_complete_condition_set_and_repair(self):
        short=np.round(np.sin(np.arange(960)*.08)*8500).astype("<i2").tobytes()
        attempts=[]
        def render(i):
            attempts.append(i)
            return (bytes(3200) if i==0 else short),1.0
        _,retry,samples,quality=render_extended_entry(render,np.random.default_rng(2),"fixture","bye")
        self.assertEqual(attempts,[0,1]);self.assertEqual(retry,1)
        self.assertEqual(set(c for c,_,_ in samples),set(ALL_CONDITIONS))
        self.assertGreater(quality["stretch"],1)
    def test_completed_shard_reuse_and_corruption_detection(self):
        lang="en";voice,pron=planned_voices(lang)[0];labels=classes(lang)
        assets={"piper":{voice.split(":")[1]:{"hashes":{"model":"a"*64}}}}
        identity=shard_identity(lang,voice,pron,assets)
        meta=[{"voice":voice,"pronunciation":pron,"class":label,"phrase":p,"condition":c,"pcmSha256":"b"*64}
              for label,p in entries(lang) for c in ALL_CONDITIONS]
        y=np.array([labels.index(m["class"]) for m in meta])
        x=np.zeros((len(meta),DIM),dtype=np.float32)
        with tempfile.TemporaryDirectory() as root:
            out=Path(root)
            row=write_shard(out,identity,x,y,meta)
            xx,yy,mm,loaded=read_shard(out,identity)
            self.assertEqual(loaded,row);np.testing.assert_array_equal(xx,x);np.testing.assert_array_equal(yy,y)
            self.assertEqual(mm,meta)
            with self.assertRaises(ValueError):write_shard(out,identity,x,y,meta)
            changed={**identity,"renderer":"different"}
            self.assertNotEqual(shard_path(out,identity),shard_path(out,changed))
            with self.assertRaises(FileNotFoundError):read_shard(out,changed)
            with (shard_path(out,identity)/"corpus.json").open("ab") as f:f.write(b" ")
            with self.assertRaises(ValueError):read_shard(out,identity)
if __name__=="__main__":unittest.main()
