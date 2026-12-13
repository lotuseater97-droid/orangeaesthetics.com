import tempfile,unittest
from pathlib import Path
from oa_verified_compact_pack import clean,verify
class TestPackageGuard(unittest.TestCase):
    def tree(self,root):
        for name in ("Lib","deps","models","app"):(root/name).mkdir()
        (root/"python311._pth").write_text("Lib\ndeps\napp\n")
    def test_prune_only_dependency_data(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);self.tree(root)
            (root/"deps"/"unused.pth").write_text("not executed")
            (root/"Lib"/"test.wav").write_bytes(b"fixture")
            (root/"models"/"inference.onnx").write_bytes(b"model")
            rows=clean(root);self.assertEqual(len(rows),2);self.assertFalse((root/"deps"/"unused.pth").exists())
            self.assertTrue((root/"models"/"inference.onnx").exists());verify(root)
    def test_protected_payload(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);self.tree(root);(root/"models"/"optimizer.pt").write_bytes(b"bad")
            with self.assertRaises(ValueError):clean(root)
            self.assertTrue((root/"models"/"optimizer.pt").exists())
    def test_forbidden_package(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);self.tree(root);(root/"deps"/"torch").mkdir()
            with self.assertRaises(ValueError):clean(root)
if __name__=="__main__":unittest.main()
