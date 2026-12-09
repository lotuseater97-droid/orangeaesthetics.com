import unittest
import audioop
import struct
from pcm_conditioning import condition_pcm
from asr_worker_test_support import load_worker
class ConditioningTests(unittest.TestCase):
    def test_bounded_and_no_amplification(self):
        quiet=struct.pack("<h",200)*80
        loud=struct.pack("<h",2000)*80
        raw=quiet*30+loud*20+quiet*30
        out=condition_pcm(raw,8000)
        self.assertEqual(len(out),len(raw))
        self.assertLess(audioop.rms(out[:1600],2),200)
        self.assertEqual(out[160*35:160*45],raw[160*35:160*45])
        self.assertEqual(condition_pcm(bytes(1600),8000),bytes(1600))
        self.assertEqual(condition_pcm(quiet*30,8000),quiet*30)
        for bad in (b"",b"a",bytes(128002)):
            with self.assertRaises(ValueError): condition_pcm(bad,8000)
    def test_candidate_not_allowed_in_restricted_context(self):
        import base64
        w=load_worker()
        req={"synthetic":True,"id":1,"lang":"es","rate":8000,"pcm":base64.b64encode(bytes(1600)).decode(),"context":"restricted","conditioning":"quiet-gate"}
        with self.assertRaises(ValueError): w.handle_request(req,{"es":None,("es","restricted"):None})
