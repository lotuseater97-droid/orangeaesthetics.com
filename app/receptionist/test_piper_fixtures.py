import unittest
from piper_fixtures import validate_cases
class PiperFixtureTests(unittest.TestCase):
    def test_fixture_bounds(self):
        rows=[{"lang":"en","phrase":"callback"}]
        self.assertEqual(validate_cases(rows,"recognition"),rows)
        for rows in ([],[{"lang":"xx","phrase":"a"}],[{"lang":"en","phrase":"a"*257}],[{"lang":"en","phrase":None}],[None]):
            with self.assertRaises(ValueError):
                validate_cases(rows,"recognition")
        self.assertEqual(len(validate_cases([{"lang":"es","phrase":"a"*1200}],"prompts")),1)
