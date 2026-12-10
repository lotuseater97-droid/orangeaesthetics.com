import tempfile
import json
import unittest
from pathlib import Path
from oa_phrase_frontend import Frontend,SCHEMA,canonical_hash
class Tests(unittest.TestCase):
    def test_whole_utterance_no_prefix_or_ambiguous_guess(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/"front.json"
            data={"tokens":["<blank>","<unseen>","a","b","c","d"],"listenerTokens":5,
                "questions":[{"lang":"en","text":"full question","labels":["price"],"phones":[2,3]},
                             {"lang":"en","text":"not a question","labels":["unknown"],"phones":[2,3,4]},
                             {"lang":"en","text":"ambiguous one","labels":["hours"],"phones":[4,2]},
                             {"lang":"en","text":"ambiguous two","labels":["unknown"],"phones":[4,2]}],
                "responses":[{"lang":"en","text":"Demo response. Price unavailable.","chunks":[{"text":"Demo response.","phones":[2,3]},{"text":" Price unavailable.","phones":[4,5]}]}]}
            p.write_text(json.dumps({"synthetic":True,"schema":SCHEMA,**data,"dataSha256":canonical_hash(data)}));f=Frontend(p)
            self.assertEqual(f.question("en",[2,3],True)["text"],"full question")
            self.assertFalse(f.question("en",[2,3],True)["canExecute"])
            self.assertEqual(f.question("en",[2,3,4],True)["decision"],"unknown")
            for seq in ([2],[4,2],[2,3,5],[2,3,4,4],[0,2,3]):
                self.assertEqual(f.question("en",seq,True)["decision"],"clarify")
            self.assertEqual(f.response("en","Demo response. Price unavailable.",True),((2,3),(4,5)))
            with self.assertRaises(ValueError):f.response("en","Demo response.",True)
            with self.assertRaises(ValueError):f.response("en","Demo response. Price unavailable.",False)
if __name__=="__main__":unittest.main()
