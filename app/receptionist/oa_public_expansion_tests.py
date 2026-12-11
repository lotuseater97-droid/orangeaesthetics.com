import unittest
from collections import Counter
from oa_public_expansion import prior_inventory,allowed_duration
class Tests(unittest.TestCase):
    def test_original_identity_and_cumulative_speaker_cap(self):
        r={"lang":"en","part":"train","id":"1","textSha256":"t","pcmSha256":"a","speaker":"s","seconds":3590.}
        known,text,pcm,old,speakers=prior_inventory([r])
        self.assertIn(("en","1"),known);self.assertIn(("en","t"),text);self.assertIn("a",pcm)
        self.assertFalse(allowed_duration(old,Counter(),"en","s",15.,Counter()))
        self.assertTrue(allowed_duration(old,Counter(),"en","s",5.,Counter()))
        self.assertFalse(allowed_duration(old,Counter({("en","new"):1198.}),"en","new",3.,Counter()))
        with self.assertRaises(ValueError):prior_inventory([r,r])
if __name__=="__main__":unittest.main()
