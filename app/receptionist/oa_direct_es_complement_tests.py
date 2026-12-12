import unittest
from oa_direct_es_complement import plan,STEPS,MID
class Tests(unittest.TestCase):
    def test_all_new_and_balanced_train_only(self):
        d={"records":[{"lang":l,"part":"train","id":str(i)} for l in ("en","es") for i in range(3327 if l=="en" else 2825)]+[{"lang":"es","part":"validation","id":"held"}]}
        n=[{"lang":"es","part":"train","id":"new"+str(i)} for i in range(1186)]
        rows,order=plan(d,n);self.assertEqual(len(order),STEPS);self.assertEqual(len(rows),3558)
        self.assertEqual((rows,order),plan(d,n))
        self.assertTrue(all(len(b)==6 and sum(rows[i]["lang"]=="es" for i in b)==3 for b in order))
        self.assertEqual(sorted(i for b in order for i in b),list(range(3558)))
        self.assertFalse(any(r["part"]!="train" for r in rows))
        self.assertEqual(len([i for b in order[:MID] for i in b if i>=4*STEPS]),512)
    def test_duplicate_new_rejected(self):
        d={"records":[{"lang":l,"part":"train","id":str(i)} for l in ("en","es") for i in range(3327 if l=="en" else 2825)]}
        n=[{"lang":"es","part":"train","id":"same"}]*1186
        with self.assertRaises(ValueError):plan(d,n)
if __name__=="__main__":unittest.main()
