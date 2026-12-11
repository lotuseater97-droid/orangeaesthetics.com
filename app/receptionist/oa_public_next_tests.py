import tempfile,unittest
from pathlib import Path
from oa_public_feature_tests import Tests as Fixtures
from oa_public_next_reuse import reopen,choose_parent
from oa_public_next_objective import word_margin
from oa_public_next_train import draw,np,LANGS
from oa_sequence import digest
import torch
class Tests(unittest.TestCase):
    def test_reopen_and_tamper(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/"store";identity,tokens=Fixtures().make(root);pin=digest(root/"index.json")
            self.assertEqual(len(reopen(root,tokens,pin,identity).groups[("en","train")]),65)
            f=root/"en-train-000000"/"rows.json";f.write_text(f.read_text()+" ")
            with self.assertRaises(ValueError):reopen(root,tokens,pin,identity)
    def test_word_margin_grad(self):
        x=torch.randn(12,5,requires_grad=True);loss,n=word_margin(x.log_softmax(-1),[1,1,2,3],["","a"," ","b","c"])
        self.assertEqual(n,2);loss.backward();self.assertGreater(float(x.grad.abs().sum()),0)
    def test_all_decks(self):
        sizes={l+":"+p:n for l in LANGS for p,n in (("old",30),("first",20),("new",23),("third",1459),("fourth",1475),("fifth",1600))}
        rng=np.random.default_rng(9);decks={k:[] for k in sizes};used={k:set() for k in sizes}
        for _ in range(1024):self.assertEqual(len(draw(rng,decks,used,sizes)),18)
        for l in LANGS:
            for p in ("third","fourth","fifth"):self.assertEqual(len(used[l+":"+p]),sizes[l+":"+p])
if __name__=="__main__":unittest.main()
