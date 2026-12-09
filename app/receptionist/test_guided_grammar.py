import json
import unittest
from speech_grammar import grammar_for
class Model:
    def vosk_model_find_word(self,word):
        return -1 if word in ("xeomin","microneedling") else 1
class GuidedTests(unittest.TestCase):
    def test_context_grammars_preserve_unknown_and_exclude_unsupported_brands(self):
        model=Model()
        price,missing=grammar_for(model,"en","price")
        self.assertIn("xeomin",missing)
        self.assertIn("micro needling",json.loads(price))
        self.assertNotIn("xeomin",json.loads(price))
        self.assertNotIn("callback",json.loads(price))
        self.assertIn("[unk]",json.loads(price))
        self.assertIn("emergency",json.loads(price))
    def test_restricted_excludes_yes_and_number(self):
        phrases=json.loads(grammar_for(Model(),"es","restricted")[0])
        self.assertNotIn("sí",phrases)
        self.assertNotIn("botox",phrases)
        self.assertIn("emergencia",phrases)
        with self.assertRaises(ValueError):
            grammar_for(Model(),"es","unknown")
    def test_spoken_options_only_in_allowed_contexts(self):
        for lang,word,high in (("en","option three","nine"),("es","opción tres","nueve")):
            menu=json.loads(grammar_for(Model(),lang,"menu")[0])
            price=json.loads(grammar_for(Model(),lang,"price")[0])
            restricted=json.loads(grammar_for(Model(),lang,"restricted")[0])
            self.assertIn(word,menu)
            self.assertIn(word,price)
            self.assertNotIn(word,restricted)
            self.assertNotIn(high,menu)
            self.assertIn(high,price)

    def test_advertised_visit_alias_is_in_menu_not_restricted(self):
        for lang,phrase in (("en","request a visit"),("es","solicitar cita")):
            self.assertIn(phrase,json.loads(grammar_for(Model(),lang,"menu")[0]))
            self.assertNotIn(phrase,json.loads(grammar_for(Model(),lang,"restricted")[0]))
    def test_language_switching_vocab_only_in_main_menu(self):
        for lang, words in (("en", ("english", "spanish")), ("es", ("inglés", "español"))):
            for word in words:
                self.assertIn(word, json.loads(grammar_for(Model(), lang, "menu")[0]))
                for context in ("price", "service", "restricted"):
                    self.assertNotIn(word, json.loads(grammar_for(Model(), lang, context)[0]))
