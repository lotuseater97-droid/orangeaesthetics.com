import unittest
from oa_phone_metrics import edit_distance,references
class Tests(unittest.TestCase):
    def test_edit_count_and_blank(self):
        self.assertEqual(edit_distance([1,2,3],[]),3)
        self.assertEqual(edit_distance([1,2,3],[1,4,3,5]),2)
        self.assertEqual(edit_distance([1,2,3],[1,2,3]),0)
    def test_ambiguous_reference_excluded(self):
        x=references({"lookup":{"en":{"Word":[1,2],"word":[2,1],"other":[3]},"es":{"sí":[4],"si":[4]}}})
        self.assertNotIn("word",x["en"]);self.assertEqual(x["es"]["si"],(4,))
if __name__=="__main__":unittest.main()
