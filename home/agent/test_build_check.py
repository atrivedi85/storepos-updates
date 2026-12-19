"""Tests for the page check of Code mode (build_check / build_prompt in trivedi_home.py), with a fake Ollama. Run: python3 -m pytest home/agent -q"""
import base64, io, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
_d = tempfile.mkdtemp(prefix='thome-test-')
with open(os.path.join(HERE, 'config.example.json'), encoding='utf-8') as f:
    _c = json.load(f)
_c['dataDir'] = _d
with open(os.path.join(_d, 'config.json'), 'w') as f:
    json.dump(_c, f)
os.environ['TRIVEDI_HOME_CONFIG'] = os.path.join(_d, 'config.json')
sys.path.insert(0, HERE)
import trivedi_home as th  # noqa: E402

PIC = base64.b64encode(b'not really a jpeg').decode()


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def fake(answers, seen):
    def ollama(path, data=None, timeout=20):
        seen.append(data)
        a = answers.pop(0) if answers else 'LOOKS GOOD'
        if isinstance(a, Exception):
            raise a
        return FakeResp(json.dumps({'message': {'content': a}}).encode())
    return ollama


class PageCheck(unittest.TestCase):
    def run_check(self, b, answers, names=('qwen3-vl:30b', 'qwen3-coder-next:latest')):
        seen = []
        old = th.ollama
        th.ollama = fake(list(answers), seen)
        try:
            return th.build_check(b, list(names)), seen
        finally:
            th.ollama = old

    def test_problems_are_listed_with_the_view(self):
        b = {'shots': [{'view': 'desktop', 'at': 'top', 'shot': PIC}, {'view': 'phone', 'at': 'top', 'shot': PIC}], 'check': {'round': 1}}
        txt, seen = self.run_check(b, ['- The headline "Welcome" is dark text on a dark blue background, hard to read\n- The button overlaps the text', 'LOOKS GOOD'])
        self.assertEqual(len(seen), 2)
        self.assertEqual(seen[0]['model'], 'qwen3-vl:30b')
        self.assertEqual(seen[0]['messages'][0]['images'], [PIC])
        self.assertIn('hard to read', seen[0]['messages'][0]['content'])
        self.assertIn('Problems seen', txt)
        self.assertIn('dark text on a dark blue background', txt)
        self.assertIn('computer', txt)
        self.assertIn('then preview again', txt)

    def test_last_round_says_finish(self):
        b = {'shots': [{'view': 'phone', 'at': 'lower', 'shot': PIC}], 'check': {'round': 2}}
        txt, _ = self.run_check(b, ['Text sticks out past the right edge'])
        self.assertIn('last check', txt)
        self.assertIn('phone', txt)

    def test_looks_good(self):
        b = {'shots': [{'view': 'desktop', 'at': 'top', 'shot': PIC}]}
        txt, _ = self.run_check(b, ['LOOKS GOOD'])
        self.assertIn('looks good', txt)
        self.assertNotIn('Problems', txt)

    def test_cannot_look_means_no_check(self):
        b = {'shots': [{'view': 'desktop', 'at': 'top', 'shot': PIC}]}
        self.assertEqual(self.run_check(b, [], names=('qwen3-coder-next:latest',))[0], '')           # no picture reader installed
        self.assertEqual(self.run_check(b, [OSError('down')])[0], '')                                # the reader fails
        self.assertEqual(self.run_check({}, [])[0], '')                                              # no pictures
        bad = {'shots': [{'view': 'tv', 'shot': PIC}, {'view': 'phone', 'shot': 'not base64!!'}, 'x', {'view': 'phone', 'shot': 'A' * 300001}]}
        self.assertEqual(self.run_check(bad, [])[0], '')                                             # nothing valid

    def test_one_failed_picture_does_not_stop_the_others(self):
        b = {'shots': [{'view': 'desktop', 'at': 'top', 'shot': PIC}, {'view': 'phone', 'at': 'top', 'shot': PIC}]}
        txt, _ = self.run_check(b, [OSError('x'), 'The menu is cut off'])
        self.assertIn('menu is cut off', txt)

    def test_prompt_carries_the_check_and_rules_mention_it(self):
        b = {'task': 'site', 'project': {'name': 'p', 'files': [], 'open': {}}}
        self.assertNotIn('PAGE CHECK', th.build_prompt(b))
        self.assertIn('PAGE CHECK (result of your last preview):\nFix this', th.build_prompt(b, 'Fix this'))
        self.assertIn('PAGE CHECK', th.BUILD_SYSTEM)
        self.assertIn('white or near-white', th.SITE_DESIGN)
        self.assertIn('Check EVERY pair', th.SITE_DESIGN)


if __name__ == '__main__':
    unittest.main()
