"""Tests for the use_browser / use_computer chat tools (plain Chat takes over the browser and the PC, Dec 19 2026), with a fake Ollama.
Run: python3 -m pytest home/agent -q"""
import io, json, os, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
_d = tempfile.mkdtemp(prefix='thome-desk-')
with open(os.path.join(HERE, 'config.example.json'), encoding='utf-8') as f:
    _c = json.load(f)
_c['dataDir'] = _d
with open(os.path.join(_d, 'config.json'), 'w') as f:
    json.dump(_c, f)
os.environ['TRIVEDI_HOME_CONFIG'] = os.path.join(_d, 'config.json')
sys.path.insert(0, HERE)
import trivedi_home as th  # noqa: E402

SYS = 'You are TrivediAI, an assistant.\n\nFILES: use blocks.'
HA = 'Go to my Home Assistant and turn on the lamp'


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def reply(content='', calls=None):
    msg = {'role': 'assistant', 'content': content}
    if calls:
        msg['tool_calls'] = [{'function': c} for c in calls]
    return FakeResp((json.dumps({'message': msg, 'done': True}) + '\n').encode())


def chat(model_fn, text=HA, **flags):
    seen = []

    def ollama(path, data=None, timeout=20):
        if path == '/api/tags':
            return FakeResp(json.dumps({'models': [{'name': 'qwen3:30b'}]}).encode())
        seen.append(data)
        return model_fn(data)
    old = th.ollama
    th.ollama = ollama
    try:
        body = {'model': 'qwen3:30b', 'messages': [{'role': 'system', 'content': SYS}, {'role': 'user', 'content': text}]}
        body.update(flags)
        r, _ = th.op_ai_start({}, json.dumps(body).encode())
        for _ in range(200):
            if th.AI[r['id']]['done']:
                break
            time.sleep(0.05)
        out, _ = th.op_ai_read({'id': r['id'], 'from': 0}, b'')
    finally:
        th.ollama = old
    return out, [s for s in seen if s and s.get('messages')]


def names(d):
    return [t['function']['name'] for t in (d or {}).get('tools') or []]


BROWSER = {'name': 'use_browser', 'arguments': {'task': 'Open my Home Assistant and turn on the lamp'}}
COMPUTER = {'name': 'use_computer', 'arguments': {'task': 'Open Notepad and type hello'}}


class Offered(unittest.TestCase):
    def test_tools_only_with_the_flags(self):
        _, seen = chat(lambda d: reply('ok'), desk=True, comp=True)
        self.assertIn('use_browser', names(seen[0]))
        self.assertIn('use_computer', names(seen[0]))
        _, seen = chat(lambda d: reply('ok'), desk=True)
        self.assertEqual([n for n in names(seen[0]) if n.startswith('use_')], ['use_browser'])
        _, seen = chat(lambda d: reply('ok'), comp=True)
        self.assertEqual([n for n in names(seen[0]) if n.startswith('use_')], ['use_computer'])
        _, seen = chat(lambda d: reply('ok'))
        self.assertFalse([n for n in names(seen[0]) if n.startswith('use_')])
        self.assertNotIn('use_browser', seen[0]['messages'][0]['content'])
        _, seen = chat(lambda d: reply('ok'), desk='yes', comp=1)   # only a real true counts
        self.assertFalse([n for n in names(seen[0]) if n.startswith('use_')])

    def test_the_system_line_says_what_the_ai_can_do_and_never_to_say_it_cannot(self):
        _, seen = chat(lambda d: reply('ok'), desk=True, comp=True)
        sysm = seen[0]['messages'][0]['content']
        self.assertIn('use_browser', sysm)
        self.assertIn('use_computer', sysm)
        self.assertIn('Never say you cannot', sysm)
        self.assertIn('built-in browser', sysm)   # the desktop surface note (desk implies the desktop app)

    def test_deepseek_gets_no_tools(self):
        self.assertFalse(th.desk_tools(False, False))
        self.assertEqual(len(th.desk_tools(True, True)), 2)

    def test_descriptions_keep_the_two_apart(self):
        d = {t['function']['name']: t['function']['description'] for t in th.desk_tools(True, True)}
        self.assertIn('website', d['use_browser'])
        self.assertIn('NEVER call it for a plain question', d['use_browser'])
        self.assertIn('```webpage', d['use_browser'])
        self.assertIn('outside the browser', d['use_computer'])
        self.assertIn('use_browser instead', d['use_computer'])

    def test_surface_name_is_desktop_with_the_flags(self):
        self.assertEqual(th.surface_name({'desk': True}), 'desktop')
        self.assertEqual(th.surface_name({'comp': True}), 'desktop')
        self.assertEqual(th.surface_name({}), 'other')


class Use(unittest.TestCase):
    def test_a_browser_call_ends_the_turn_and_hands_the_page_the_task(self):
        out, seen = chat(lambda d: reply('On it.', [BROWSER]) if 'tools' in d else reply('Done.'), desk=True, comp=True)
        self.assertEqual(out['use'], {'kind': 'browser', 'task': 'Open my Home Assistant and turn on the lamp'})
        self.assertEqual(len(seen), 1, 'the turn ends at the call')
        self.assertEqual(out['text'], 'On it.')
        self.assertTrue(out['done'])
        self.assertNotIn('error', out and {k: v for k, v in out.items() if k == 'error' and v})

    def test_a_computer_call(self):
        out, _ = chat(lambda d: reply('', [COMPUTER]), text='Open Notepad and type hello', desk=True, comp=True)
        self.assertEqual(out['use'], {'kind': 'computer', 'task': 'Open Notepad and type hello'})
        self.assertEqual(out['text'], '')

    def test_a_tool_that_was_not_offered_is_ignored(self):
        out, _ = chat(lambda d: reply('', [COMPUTER]) if 'tools' in d else reply('Fine.'), desk=True)   # only the browser is on
        self.assertNotIn('use', out)

    def test_long_thinking_around_the_call_is_dropped(self):
        out, _ = chat(lambda d: reply('Okay, so the user wants ' + 'x' * 400, [BROWSER]), desk=True)
        self.assertEqual(out['use']['kind'], 'browser')
        self.assertEqual(out['text'], '')

    def test_the_task_falls_back_to_the_persons_words(self):
        self.assertEqual(th.use_from('use_browser', {}, 'Click the blue button'), {'kind': 'browser', 'task': 'Click the blue button'})
        self.assertEqual(th.use_from('use_computer', '{"task": "Open Paint"}'), {'kind': 'computer', 'task': 'Open Paint'})
        self.assertEqual(th.use_from('use_computer', {'task': '  '}), None)
        self.assertIsNone(th.use_from('build_website', {'task': 'x'}))

    def test_a_plain_question_just_gets_an_answer(self):
        out, _ = chat(lambda d: reply('Paris.'), text='What is the capital of France?', desk=True, comp=True)
        self.assertNotIn('use', out)
        self.assertEqual(out['text'], 'Paris.')


class Nudge(unittest.TestCase):
    def test_a_model_that_says_it_cannot_gets_one_push_and_then_calls_the_tool(self):
        def model(d):
            if any('Call use_browser now' in (m.get('content') or '') for m in d['messages']):
                return reply('', [BROWSER])
            return reply("I'm sorry, but I can't control a browser or your devices. You could open Home Assistant yourself.")
        out, seen = chat(model, desk=True, comp=True)
        self.assertEqual(out['use'], {'kind': 'browser', 'task': 'Open my Home Assistant and turn on the lamp'})
        self.assertEqual(len(seen), 2)
        self.assertNotIn("can't control", out['text'], 'the refusal is not shown')

    def test_a_model_that_asks_instead_gets_the_push_for_the_pc_tool_with_windows_words(self):
        def model(d):
            if any('Call use_computer now' in (m.get('content') or '') for m in d['messages']):
                return reply('', [COMPUTER])
            return reply('Which program should I open Notepad in? Shall I go ahead?')
        out, seen = chat(model, text='Open Notepad and type hello', desk=True, comp=True)
        self.assertEqual(out['use']['kind'], 'computer')
        self.assertEqual(len(seen), 2)

    def test_the_push_happens_only_once(self):
        def model(d):
            return reply("Sorry, I can't do that.")
        out, seen = chat(model, desk=True, comp=True)
        self.assertEqual(len(seen), 2, 'one push, then the answer is shown')
        self.assertNotIn('use', out)
        self.assertIn("can't do that", out['text'])

    def test_no_push_without_the_tools_or_for_a_plain_question(self):
        _, seen = chat(lambda d: reply("Sorry, I can't do that."))
        self.assertEqual(len(seen), 1)
        out, seen = chat(lambda d: reply('You can look at the settings page. Anything else?'), text='How do I open a bank account?', desk=True, comp=True)
        self.assertEqual(len(seen), 1)
        self.assertIn('settings page', out['text'])


if __name__ == '__main__':
    unittest.main()
