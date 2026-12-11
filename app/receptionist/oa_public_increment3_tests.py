import unittest
from oa_public_increment3_train import draw,np,LANGS
class Test(unittest.TestCase):
    def test_balanced_complete_third_decks(self):
        sizes={l+":"+p:n for l in LANGS for p,n in (("old",37),("first",17),("new",23),("third",101))}
        rng=np.random.default_rng(42);decks={k:[] for k in sizes};used={k:set() for k in sizes}
        for _ in range(34):self.assertEqual(len(draw(rng,decks,used,sizes)),12)
        for l in LANGS:self.assertEqual(len(used[l+":third"]),101)
if __name__=="__main__":unittest.main()
