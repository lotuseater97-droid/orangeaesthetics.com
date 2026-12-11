import unittest
from oa_public_combined_train import draw,np,LANGS
class Tests(unittest.TestCase):
    def test_new_decks_cover_both_increments(self):
        sizes={l+":"+p:n for l in LANGS for p,n in (("old",31),("first",21),("new",23),("third",1459),("fourth",1475))}
        rng=np.random.default_rng(31);decks={k:[] for k in sizes};used={k:set() for k in sizes}
        for _ in range(1024):self.assertEqual(len(draw(rng,decks,used,sizes)),14)
        for l in LANGS:
            for p in ("third","fourth"):self.assertEqual(len(used[l+":"+p]),sizes[l+":"+p])
if __name__=="__main__":unittest.main()
