"""The coding AI's tools (Dec 20 2026): the Hotel Desk early check-in job failed because read_file ignored {"offset": "575.0"} and gave
lines 1-400 thirty times, and search did not understand patterns like postCharge\\(r. These replay that job on a small fake project."""
import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import code_agent as ca


class Tools(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.d, 'cloud/src'))
        with open(os.path.join(self.d, 'cloud/src/hotel-core.js'), 'w') as f:
            f.write('\n'.join('line %d' % i for i in range(1, 801)).replace('line 600', '  postCharge(r, c, code, amount) {'))
        self.t = ca.Tools(self.d, 'hotel', lambda s: None)

    def test_read_with_offset_and_limit(self):
        out = self.t.read_file('cloud/src/hotel-core.js', offset='575.0', end_line=700)
        self.assertIn('lines 575-700', out)
        self.assertIn('postCharge', out)
        out = self.t.read_file('cloud/src/hotel-core.js', offset='575.0', limit='100')
        self.assertIn('lines 575-674', out)
        self.assertIn('lines 10-20', self.t.read_file('cloud/src/hotel-core.js', start_line='10', end_line='20'))

    def test_search_with_patterns(self):
        self.assertIn('hotel-core.js:600', self.t.search('postCharge\\(r', 'cloud/src'))
        self.assertIn('hotel-core.js:600', self.t.search('postCharge|postChargeLine', 'cloud/src'))
        self.assertIn('hotel-core.js:600', self.t.search('postCharge', 'cloud/src/hotel-core.js'))   # a file as the folder
        self.assertIn('hotel-core.js:600', self.t.search('postCharge(r', 'cloud/src'))               # a broken pattern is searched as plain text
        self.assertEqual(self.t.search('nothing here', 'cloud/src'), 'Not found.')


class Loop(unittest.TestCase):
    """The same read three times is stopped with a clear message; an argument the tool does not have is pointed out."""
    def test_repeats_and_odd_arguments(self):
        d = tempfile.mkdtemp(); os.makedirs(os.path.join(d, 'cloud/src'))
        with open(os.path.join(d, 'cloud/src/a.js'), 'w') as f:
            f.write('x\n' * 10)
        calls = [{'function': {'name': 'read_file', 'arguments': {'path': 'cloud/src/a.js', 'start_line': 1}}}] * 3 + \
                [{'function': {'name': 'list_files', 'arguments': {'folder': 'cloud', 'depth': 2}}}]
        answers = iter([{'tool_calls': [c]} for c in calls] + [{'tool_calls': [{'function': {'name': 'done', 'arguments': {'summary': 'ok'}}}]}])
        seen = []
        orig = ca.chat
        ca.chat = lambda ollama, model, msgs, c: (seen.append(msgs[-1]), next(answers))[1]
        try:
            j = {'id': 'x', 'project': 'hotel', 'ask': 'test'}
            c = {'maxSteps': 20, 'maxMinutes': 5}
            import io
            summary, t = ca.agent(j, d, c, None, 'm', lambda s: None, lambda: False, io.BytesIO())
        finally:
            ca.chat = orig
        tool_answers = [m['content'] for m in seen if m.get('role') == 'tool']
        self.assertIn('already did exactly this 2 times', tool_answers[2])
        self.assertIn('has no depth', tool_answers[3])
        self.assertEqual(summary, 'ok')


if __name__ == '__main__':
    unittest.main()
