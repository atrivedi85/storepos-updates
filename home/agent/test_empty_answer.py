"""Dec 25 2026: gpt-oss:120b searched the web and then wrote nothing, 3 of 4 times ("No answer came back"). An empty answer is asked for again:
without any talk of tools, then with short thinking, then by another model. Its notes to itself about tools are never shown."""
import json, os, sys, time, unittest
sys.path.insert(0, os.path.dirname(__file__))
from test_schedule_task import th, FakeResp, SYS

SEARCH = {'tool_calls': [{'function': {'name': 'web_search', 'arguments': {'query': 'hospitals'}}}]}


def ask(rounds, model='gpt-oss:120b', models=('gpt-oss:120b', 'qwen3-coder-next:latest', 'qwen3-vl:30b', 'qwen3.6:27b'), history=()):
    seen = []

    def ollama(path, data=None, timeout=20):
        if path == '/api/tags':
            return FakeResp(json.dumps({'models': [{'name': n} for n in models]}).encode())
        if path == '/api/show':
            return FakeResp(b'{}')
        seen.append(json.loads(json.dumps(data)))
        x = rounds[min(len(seen), len(rounds)) - 1]
        parts = x if isinstance(x, list) else [x]
        out = [{'message': dict({'role': 'assistant', 'content': ''}, **(p if isinstance(p, dict) else {'content': p})), 'done': False} for p in parts]
        return FakeResp(''.join(json.dumps(o) + '\n' for o in out + [{'message': {'role': 'assistant', 'content': ''}, 'done': True, 'eval_count': 9, 'eval_duration': 1e8}]).encode())
    keep = th.ollama, th.web_call, th.web_on
    th.ollama, th.web_call, th.web_on = ollama, lambda a, n, g: 'FOUND: General Hospital https://example.com/h', lambda: True
    try:
        r, _ = th.op_ai_start({}, json.dumps({'model': model, 'messages': [{'role': 'system', 'content': SYS}, *history, {'role': 'user', 'content': 'list the hospitals'}]}).encode())
        for _ in range(200):
            if th.AI[r['id']]['done']:
                break
            time.sleep(0.02)
        out, _ = th.op_ai_read({'id': r['id'], 'from': 0}, b'')
    finally:
        th.ollama, th.web_call, th.web_on = keep
    return out, seen


class Empty(unittest.TestCase):
    def test_asked_again_without_any_talk_of_tools(self):
        out, seen = ask([SEARCH, '', 'General Hospital is the one.'], history=[{'role': 'user', 'content': 'hi'}, {'role': 'assistant', 'content': 'Hello!'}])
        self.assertEqual(out['text'], 'General Hospital is the one.'); self.assertFalse(out['error']); self.assertEqual(len(seen), 3)
        last = seen[2]; self.assertNotIn('tools', last); sysline = last['messages'][0]['content']
        for w in ('web_search', 'open_page', 'Search first', 'cannot browse'):
            self.assertNotIn(w, sysline)
        self.assertEqual([m['role'] for m in last['messages']], ['system', 'user', 'assistant', 'user'])   # the talk so far stays
        self.assertIn('FOUND: General Hospital', last['messages'][-1]['content']); self.assertIn('list the hospitals', last['messages'][-1]['content'])

    def test_then_short_thinking_then_another_model(self):
        out, seen = ask([SEARCH, '', '', '', 'Written by the other one.'])
        self.assertEqual([x['model'] for x in seen], ['gpt-oss:120b'] * 4 + ['qwen3.6:27b']); self.assertEqual(seen[3]['think'], 'low')
        self.assertEqual(out['text'], 'Written by the other one.'); self.assertEqual(out['model'], 'qwen3.6:27b'); self.assertFalse(out['error'])

    def test_a_forbidden_tool_call_is_not_an_answer(self):
        out, seen = ask([SEARCH, '', SEARCH, 'Here it is.']); self.assertEqual(out['text'], 'Here it is.')

    def test_silent_without_a_search(self):
        out, seen = ask(['', 'Here you go.']); self.assertEqual(out['text'], 'Here you go.'); self.assertEqual(seen[1]['messages'][-1]['content'], 'list the hospitals')

    def test_never_an_uncensored_model_and_a_plain_message_at_the_end(self):
        out, seen = ask([SEARCH, ''], models=('gpt-oss:120b', 'someone/llama-abliterated:70b'))
        self.assertEqual({x['model'] for x in seen}, {'gpt-oss:120b'}); self.assertEqual(out['text'], ''); self.assertIn('could not write an answer', out['error']); self.assertLess(len(seen), 6)

    def test_notes_about_tools_are_never_shown(self):
        out, seen = ask([SEARCH, ['We will use web', '_search.Search for "hosp', 'itals". We need a list.'], ['The hospitals', ' near you are these.']])
        self.assertEqual(out['text'], 'The hospitals near you are these.'); self.assertEqual(len(seen), 3)
        out, _ = ask([[*'We need to look.', SEARCH], 'Done: one hospital was found.']); self.assertEqual(out['text'], 'Done: one hospital was found.')

    def test_a_real_answer_that_starts_that_way_is_shown_whole(self):
        for t in (['We have three', ' good choices for you.'], ['Yes'], ['I will keep it short: ', 'go.']):
            out, seen = ask([t]); self.assertEqual(out['text'], ''.join(t)); self.assertEqual(len(seen), 1)

    def test_other_models_stream_as_before(self):
        out, seen = ask([['We will ', 'see.']], model='qwen3.6:27b'); self.assertEqual(out['text'], 'We will see.'); self.assertEqual(len(seen), 1)


if __name__ == '__main__':
    unittest.main()
