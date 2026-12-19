"""Tests for the memory tools of the chat AI (remember / forget), with a fake Ollama.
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
import mem_tools as mt  # noqa: E402
import trivedi_home as th  # noqa: E402

SYS = 'You are TrivediAI, an assistant.\n\nFILES: use blocks.'


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class Check(unittest.TestCase):
    def test_refuses_secrets_and_health(self):
        for bad in ['my password is hunter2', 'PIN is 4821', 'card 4111 1111 1111 1111', 'SSN 123-45-6789', 'routing number 021000021', 'takes medication daily', 'has diabetes']:
            self.assertEqual(mt.check_fact(bad)[0], '', bad)
            self.assertTrue(mt.check_fact(bad)[1], bad)

    def test_keeps_normal_facts_short(self):
        self.assertEqual(mt.check_fact('  Their hotel   has 55 rooms ')[0], 'Their hotel has 55 rooms')
        self.assertEqual(len(mt.check_fact('x' * 900)[0]), mt.FACT_MAX)
        self.assertEqual(mt.check_fact('')[0], '')

    def test_tools_only_when_on(self):
        self.assertEqual(mt.mem_tools(False), [])
        self.assertEqual([t['function']['name'] for t in mt.mem_tools(True)], ['remember', 'forget'])

    def test_calls_add_to_the_answer_list(self):
        a, lock = {}, threading.Lock()
        self.assertIn('Saved', mt.mem_call(a, 'remember', {'fact': 'We open at 7'}, lock))
        self.assertIn('Not saved', mt.mem_call(a, 'remember', '{"fact": "my pin is 1234"}', lock))
        self.assertIn('Forgotten', mt.mem_call(a, 'forget', {'fact': 'open at 7'}, lock))
        self.assertEqual(mt.mem_call(a, 'forget', {}, lock), 'Nothing to forget.')
        self.assertEqual(a['mem'], [{'op': 'remember', 'fact': 'We open at 7'}, {'op': 'forget', 'fact': 'open at 7'}])
        self.assertEqual(mt.mem_since(a, 1), ([{'op': 'forget', 'fact': 'open at 7'}], 2))
        self.assertEqual(mt.mem_since(a, 5), ([], 2))


class Chat(unittest.TestCase):
    def run_chat(self, memory):
        seen = []

        def ollama(path, data=None, timeout=20):
            if path == '/api/tags':
                return FakeResp(json.dumps({'models': [{'name': 'qwen3:30b'}]}).encode())
            seen.append(data)
            if data.get('tools') and not any(m.get('role') == 'tool' for m in data['messages']):
                call = {'function': {'name': 'remember', 'arguments': {'fact': 'Our hotel has 55 rooms'}}}
                return FakeResp((json.dumps({'message': {'content': '', 'tool_calls': [call]}, 'done': True}) + '\n').encode())
            return FakeResp((json.dumps({'message': {'content': ''}, 'done': True}) + '\n').encode())   # says nothing after saving
        old = th.ollama
        th.ollama = ollama
        try:
            body = {'model': 'qwen3:30b', 'memory': memory, 'messages': [{'role': 'system', 'content': SYS}, {'role': 'user', 'content': 'remember that our hotel has 55 rooms'}]}
            r, _ = th.op_ai_start({}, json.dumps(body).encode())
            for _ in range(100):
                if th.AI[r['id']]['done']:
                    break
                time.sleep(0.05)
            out, _ = th.op_ai_read({'id': r['id'], 'from': 0, 'memFrom': 0}, b'')
            again, _ = th.op_ai_read({'id': r['id'], 'from': 0, 'memFrom': out.get('memNext', 0)}, b'')
        finally:
            th.ollama = old
        return seen, out, again

    def test_memory_on_gives_tools_and_returns_the_call_once(self):
        seen, out, again = self.run_chat(True)
        first = [s for s in seen if s and s.get('messages')][0]
        self.assertEqual([t['function']['name'] for t in first['tools'] if t['function']['name'] in ('remember', 'forget')], ['remember', 'forget'])
        self.assertIn('private memory', first['messages'][0]['content'])
        self.assertEqual(out['mem'], [{'op': 'remember', 'fact': 'Our hotel has 55 rooms'}])
        self.assertEqual(out['memNext'], 1)
        self.assertEqual(again['mem'], [], 'the same call is not handed over twice')
        self.assertEqual(out['text'], "Got it \u2014 I'll remember that.", 'an answer that only saved something still says something')

    def test_memory_off_has_no_tools(self):
        seen, out, _ = self.run_chat(False)
        for s in [s for s in seen if s and s.get('messages')]:
            self.assertFalse(any(t['function']['name'] in ('remember', 'forget') for t in s.get('tools') or []))
            self.assertNotIn('private memory', s['messages'][0]['content'])
        self.assertNotIn('mem', out)


if __name__ == '__main__':
    unittest.main()
