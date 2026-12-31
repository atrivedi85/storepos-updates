"""Tests for the app connections of the chat AI (hotel_numbers, hotel_stays, store_sales, office_payouts), with a fake Ollama.
The Mac never holds the data: a call goes into the answer's "ask", the website answers with op_ai_tool. Made-up names only.
Run: python3 -m pytest home/agent -q"""
import io, json, os, sys, tempfile, threading, time, unittest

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

SYS = 'You are TrivediAI, an assistant.\n\nFILES: use blocks.'
APPS_NAMES = ('hotel_numbers', 'hotel_stays', 'store_sales', 'office_payouts')


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class Tools(unittest.TestCase):
    def test_nothing_without_apps(self):
        self.assertEqual(th.app_tools(None), [])
        self.assertEqual(th.app_tools({}), [])
        self.assertEqual(th.apps_clean({'hotel': []}), {})
        self.assertEqual(th.apps_clean('x'), {})

    def test_each_app_gives_only_its_own_tools(self):
        names = lambda a: [t['function']['name'] for t in th.app_tools(th.apps_clean(a))]  # noqa: E731
        self.assertEqual(names({'hotel': ['Sample Inn']}), ['hotel_numbers', 'hotel_stays'])
        self.assertEqual(names({'pos': ['Sample Store']}), ['store_sales'])
        self.assertEqual(names({'office': ['Sample Inn']}), ['office_payouts'])
        # Dec 30 2026 (owner's choice): Ledger Desk gives ONE look-only tool, answered by the person's own page after they press Send (test_books.py).
        # Still none of the website's lookups, and the company name never reaches the tool list.
        self.assertEqual(names({'books': ['Sample Co']}), ['books_ask'], 'Ledger Desk: only the question the person approves')
        self.assertNotIn('Sample Co', json.dumps(th.app_tools(th.apps_clean({'books': ['Sample Co']}))))
        self.assertEqual(names({'hotel': ['A'], 'pos': ['B'], 'office': ['C']}), list(APPS_NAMES))
        self.assertIn('Sample Inn', th.app_tools({'hotel': ['Sample Inn']})[0]['function']['description'])


class Chat(unittest.TestCase):
    def run_chat(self, apps, answer_result=None):
        seen = []

        def ollama(path, data=None, timeout=20):
            if path == '/api/tags':
                return FakeResp(json.dumps({'models': [{'name': 'qwen3:30b'}]}).encode())
            seen.append(data)
            if data.get('tools') and any(t['function']['name'] == 'hotel_numbers' for t in data['tools']) and not any(m.get('role') == 'tool' for m in data['messages']):
                call = {'function': {'name': 'hotel_numbers', 'arguments': {'hotel': 'Sample Inn', 'from': '2026-12-19', 'to': '2026-12-19'}}}
                return FakeResp((json.dumps({'message': {'content': '', 'tool_calls': [call]}, 'done': True}) + '\n').encode())
            tool = [m['content'] for m in data['messages'] if m.get('role') == 'tool']
            return FakeResp((json.dumps({'message': {'content': 'It sold ' + ('42' if tool else 'a few') + ' rooms.'}, 'done': True}) + '\n').encode())
        old = th.ollama
        th.ollama = ollama
        asked = None
        try:
            body = {'model': 'qwen3:30b', 'apps': apps, 'messages': [{'role': 'system', 'content': SYS}, {'role': 'user', 'content': 'how many rooms did we sell last night?'}]}
            r, _ = th.op_ai_start({}, json.dumps(body).encode())
            for _ in range(200):
                out, _ = th.op_ai_read({'id': r['id'], 'from': 0}, b'')
                if out.get('ask') and not asked:
                    asked = out['ask']
                    th.op_ai_tool({'id': r['id'], 'n': asked['n'], 'result': answer_result or 'Hotel Desk: 42 room nights sold'}, b'')
                if out['done']:
                    break
                time.sleep(0.05)
        finally:
            th.ollama = old
        return seen, out, asked

    def test_tool_offered_asked_through_the_website_and_answered(self):
        seen, out, asked = self.run_chat({'hotel': ['Sample Inn']})
        first = [s for s in seen if s and s.get('messages')][0]
        self.assertEqual([t['function']['name'] for t in first['tools']][-2:], ['hotel_numbers', 'hotel_stays'])
        self.assertIn('OWN apps', first['messages'][0]['content'])
        self.assertIn('Sample Inn', first['messages'][0]['content'])
        self.assertEqual(asked, {'n': 1, 'tool': 'hotel_numbers', 'args': {'hotel': 'Sample Inn', 'from': '2026-12-19', 'to': '2026-12-19'}})
        self.assertIn('42 rooms', out['text'])
        self.assertNotIn('ask', out, 'nothing is left waiting once the answer is done')
        self.assertTrue(any(m.get('role') == 'tool' and '42 room nights' in m['content'] for s in seen for m in s.get('messages', [])), 'the model saw the website\'s text')

    def test_no_apps_no_tools_no_rule(self):
        seen, out, asked = self.run_chat(None)
        for s in [s for s in seen if s and s.get('messages')]:
            self.assertFalse(any(t['function']['name'] in APPS_NAMES for t in s.get('tools') or []))
            self.assertNotIn('OWN apps', s['messages'][0]['content'])
        self.assertIsNone(asked)

    def test_an_answer_for_the_wrong_call_is_ignored(self):
        a = {'ask': {'n': 2, 'tool': 'hotel_numbers', 'args': {}}, 'ask_ev': threading.Event()}
        th.AI['zz'] = a
        r, _ = th.op_ai_tool({'id': 'zz', 'n': 1, 'result': 'x'}, b'')
        self.assertFalse(r['ok'])
        self.assertFalse(a['ask_ev'].is_set())
        r, _ = th.op_ai_tool({'id': 'nope', 'n': 1, 'result': 'x'}, b'')
        self.assertFalse(r['ok'])
        del th.AI['zz']


if __name__ == '__main__':
    unittest.main()
