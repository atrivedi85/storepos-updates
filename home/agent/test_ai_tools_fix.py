"""Real-model habits with the memory and schedule tools (Dec 19 2026), reproduced with a fake Ollama.
Run: python3 -m pytest home/agent -q"""
import io, json, os, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
_d = tempfile.mkdtemp(prefix='thome-fix-')
with open(os.path.join(HERE, 'config.example.json'), encoding='utf-8') as f:
    _c = json.load(f)
_c['dataDir'] = _d
with open(os.path.join(_d, 'config.json'), 'w') as f:
    json.dump(_c, f)
os.environ['TRIVEDI_HOME_CONFIG'] = os.path.join(_d, 'config.json')
sys.path.insert(0, HERE)
import trivedi_home as th  # noqa: E402
import mem_tools as mt  # noqa: E402

SYS = 'You are TrivediAI, an assistant.\n\nFILES: use blocks.'
LEAK = 'Okay, I will remember that. Then the system response would be: Saved: Evansville Inn & Suites has 55 rooms Then the assistant\'s final message is "Okay, I will remember that." Wait, no, in the example'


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


def chat(model_fn, text, memory=False, schedule=False, tz=None):
    seen = []

    def ollama(path, data=None, timeout=20):
        if path == '/api/tags':
            return FakeResp(json.dumps({'models': [{'name': 'qwen3:30b'}]}).encode())
        seen.append(data)
        return model_fn(data)
    old = th.ollama
    th.ollama = ollama
    try:
        body = {'model': 'qwen3:30b', 'memory': memory, 'schedule': schedule, 'surface': 'web', 'messages': [{'role': 'system', 'content': SYS}, {'role': 'user', 'content': text}]}
        if tz:
            body['tz'] = tz
        r, _ = th.op_ai_start({}, json.dumps(body).encode())
        for _ in range(200):
            if th.AI[r['id']]['done']:
                break
            time.sleep(0.05)
        out, _ = th.op_ai_read({'id': r['id'], 'from': 0, 'memFrom': 0}, b'')
    finally:
        th.ollama = old
    return out, [s for s in seen if s and s.get('messages')]


def names(d):
    return [t['function']['name'] for t in d.get('tools') or []]


REM = {'name': 'remember', 'arguments': {'fact': 'Evansville Inn & Suites has 55 rooms'}}


class Memory(unittest.TestCase):
    def test_a_looping_model_saves_once_and_leaked_words_become_one_line(self):
        def model(d):
            if 'remember' in names(d):   # qwen3-vl: calls remember again and again, with its thoughts as text
                return reply(LEAK, [REM])
            return reply(LEAK)
        out, seen = chat(model, 'Remember that our hotel Evansville Inn & Suites has 55 rooms', memory=True)
        self.assertEqual(out['mem'], [{'op': 'remember', 'fact': 'Evansville Inn & Suites has 55 rooms'}])
        self.assertEqual(len(seen), 2, 'one call round and one answer round, then stop')
        self.assertNotIn('remember', names(seen[1]))
        self.assertEqual(out['text'], "Got it \u2014 I'll remember that.")
        self.assertTrue(out['done'])

    def test_a_model_that_keeps_calling_remember_without_the_tool_still_stops(self):
        out, seen = chat(lambda d: reply('', [REM, REM]), 'Remember that our hotel has 55 rooms', memory=True)
        self.assertEqual(len(out['mem']), 1)
        self.assertEqual(len(seen), 2)
        self.assertEqual(out['text'], "Got it \u2014 I'll remember that.")

    def test_doubled_confirmation_is_one(self):
        def model(d):
            return reply('', [{'name': 'remember', 'arguments': {'fact': 'Likes short answers'}}]) if 'remember' in names(d) else reply("Okay, I will remember that. Okay, I'll keep it short!")
        out, _ = chat(model, 'I like short answers, please remember', memory=True)
        self.assertEqual(out['text'], 'Okay, I will remember that.')

    def test_same_fact_in_different_case_is_kept_once_on_the_mac(self):
        a = {}
        import threading
        lock = threading.Lock()
        mt.mem_call(a, 'remember', {'fact': 'Hotel has 55 rooms'}, lock)
        mt.mem_call(a, 'remember', {'fact': '  hotel HAS 55 rooms '}, lock)
        self.assertEqual(len(a['mem']), 1)

    def test_empty_answer_and_forget(self):
        self.assertEqual(mt.mem_text('', [{'op': 'forget', 'fact': 'x'}]), "Done \u2014 I've forgotten that.")
        self.assertEqual(mt.mem_text('Sure, it is gone.', [{'op': 'forget', 'fact': 'x'}]), 'Sure, it is gone.')
        self.assertEqual(mt.mem_text('Hello', []), 'Hello')

    def test_a_plain_question_is_not_held_back_or_changed(self):
        out, seen = chat(lambda d: reply('Paris is the capital of France.'), 'What is the capital of France?', memory=True, schedule=True)
        self.assertEqual(out['text'], 'Paris is the capital of France.')
        self.assertEqual(len(seen), 1)


PLUMBER = {'name': 'schedule_task', 'arguments': {'prompt': 'Remind me to call the plumber.', 'when': {'repeat': 'once', 'date': '2026-12-20', 'time': '09:00'}}}
WEATHER = {'name': 'schedule_task', 'arguments': {'prompt': 'Weather for Evansville and top news headlines.', 'when': {'repeat': 'weekdays', 'time': '07:00'}}}


class Schedule(unittest.TestCase):
    # These check the chat model's own scheduling (the fallback). Since Dec 20 2026 a plain "remind me ... at 7am" is scheduled from the
    # words without the model (sched_direct, tested in test_schedule_task.py), so it is switched off here to keep testing the model path.
    def setUp(self):
        self._sd = th.sched_direct
        th.sched_direct = lambda *a, **k: None

    def tearDown(self):
        th.sched_direct = self._sd

    def test_system_text_has_the_zone_and_no_confirm_rule(self):
        out, seen = chat(lambda d: reply('Hi'), 'hello', schedule=True, tz='America/Chicago')
        s = seen[0]['messages'][0]['content']
        self.assertIn('America/Chicago', s)
        self.assertIn('never ask which time zone', s)
        self.assertIn('never ask the person to confirm', s)
        self.assertNotIn('tz', th.tz_ok('Not/AZone; rm'))

    def test_time_zone_question_gets_one_retry_with_the_zone(self):
        def model(d):
            if any('Call schedule_task now' in (m.get('content') or '') for m in d['messages']):
                return reply('', [WEATHER])
            return reply('Which time zone should I use for 7am?')
        out, seen = chat(model, 'Every weekday at 7am give me the weather for Evansville and the top news headlines', schedule=True, tz='America/Chicago')
        self.assertEqual(out['schedule']['repeat'], 'weekdays')
        self.assertEqual(out['schedule']['time'], '07:00')
        self.assertEqual(len(seen), 2)
        self.assertIn('the time zone is America/Chicago', seen[1]['messages'][-1]['content'])
        self.assertNotIn('time zone', out['text'])

    def test_confirmation_question_gets_one_retry(self):
        def model(d):
            if any('Call schedule_task now' in (m.get('content') or '') for m in d['messages']):
                return reply('Done.', [PLUMBER])
            return reply('Just to confirm, you want a reminder tomorrow at 9am to call the plumber, right?')
        out, seen = chat(model, 'Remind me tomorrow at 9am to call the plumber', schedule=True, tz='America/Chicago')
        self.assertEqual(out['schedule']['time'], '09:00')
        self.assertEqual(len(seen), 2)

    def test_only_one_retry(self):
        out, seen = chat(lambda d: reply('Which time zone?'), 'Remind me tomorrow at 9am to call the plumber', schedule=True)
        self.assertEqual(len(seen), 2)
        self.assertNotIn('schedule', out)

    def test_no_time_given_the_question_is_kept(self):
        out, seen = chat(lambda d: reply('What time should I remind you?'), 'Remind me to call the plumber every week', schedule=True)
        self.assertEqual(len(seen), 1)
        self.assertEqual(out['text'], 'What time should I remind you?')

    def test_empty_text_with_a_schedule_call(self):
        out, _ = chat(lambda d: reply('', [PLUMBER]), 'Remind me tomorrow at 9am to call the plumber', schedule=True)
        self.assertEqual(out['schedule']['time'], '09:00')
        self.assertEqual(out['text'], '')


if __name__ == '__main__':
    unittest.main()
