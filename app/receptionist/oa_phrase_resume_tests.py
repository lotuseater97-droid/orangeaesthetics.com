"""Training-only resume/response retry tests."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

class PhraseResumeTests(unittest.TestCase):
    def test_exact_previous_shard_reused_and_tampering_rejected(self):
        from oa_phrase_speech import reusable_shard,PRIOR_CODE_SHA,canonical_hash
        ident={"codeSha256":"new","voice":"synthetic-fixture","source":{"hash":"old"},"frontendSha256":"unchanged","rowsSha256":"same"}
        prior={**ident,"codeSha256":PRIOR_CODE_SHA}
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);p=root/"shards"/canonical_hash(prior);p.mkdir(parents=True)
            files={}
            for name in ("native.pcm","rows.json","frames.npy","mel.npy","linear.npy"):
                b=name.encode();(p/name).write_bytes(b);files[name]=hashlib.sha256(b).hexdigest()
            m={"complete":True,"identity":prior,"utterances":1,"files":files}
            (p/"manifest.json").write_text(json.dumps(m))
            self.assertEqual(reusable_shard(root,ident,[{}]),m)
            self.assertIsNone(reusable_shard(root,{**ident,"rowsSha256":"different"},[{}]))
            (p/"native.pcm").write_bytes(b"tampered")
            with self.assertRaises(ValueError):reusable_shard(root,ident,[{}])
    def test_response_retry_preserves_all_text_and_checks_duration(self):
        import struct
        from oa_phrase_speech import response_native
        class Fake:
            def synthesize_wav(self,text,w,syn_config):
                self.text=text;self.scale=syn_config.length_scale
                w.setnchannels(1);w.setsampwidth(2);w.setframerate(16000)
                w.writeframes(struct.pack("<h",5000)*16000)
        voice=Fake();text=" Synthetic complete response, no text omitted."
        raw,rate,prepared,quality=response_native(voice,0,text,2)
        self.assertEqual((voice.text,voice.scale,rate,len(raw)),(text,.74,16000,32000))
        self.assertIsNone(prepared);self.assertTrue(quality["nativeResponseRetry"])
        with self.assertRaises(ValueError):response_native(voice,0,text,4)
if __name__=="__main__":unittest.main()
