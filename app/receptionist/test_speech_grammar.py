import json
import unittest
from speech_grammar import grammar_for
class FakeModel:
    def vosk_model_find_word(self, word):
        return -1 if word in ("botox","dysport") else 42
class GrammarTests(unittest.TestCase):
    def test_missing_words_omit_entire_phrase_and_unknown_preserved(self):
        grammar, missing=grammar_for(FakeModel(),"en")
        words=json.loads(grammar)
        self.assertIn("[unk]",words)
        self.assertIn("office hours",words)
        self.assertNotIn("botox",words)
        self.assertIn("botox",missing)
    def test_wrong_language_rejected(self):
        with self.assertRaises(ValueError):
            grammar_for(FakeModel(),"xx")
    def test_unknown_word_path_required(self):
        class BadModel:
            def vosk_model_find_word(self,word):
                return -1 if word=="[unk]" else 1
        with self.assertRaises(ValueError):
            grammar_for(BadModel(),"en")
