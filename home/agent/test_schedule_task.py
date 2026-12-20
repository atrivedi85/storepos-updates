"""Tests for the schedule_task chat tool (scheduled tasks, Dec 19 2026), with a fake Ollama.
Run: python3 -m pytest home/agent -q"""
import io, json, os, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
_d = tempfile.mkdtemp(prefix='thome-sched-')
with open(os.path.join(HERE, 'config.example.json'), encoding='utf-8') as f:
    _c = json.load(f)
_c['dataDir'] = _d
with open(os.path.join(_d, 'config.json'), 'w') as f:
    json.dump(_c, f)
os.environ['TRIVEDI_HOME_CONFIG'] = os.path.join(_d, 'config.json')
sys.path.insert(0, HERE)
import trivedi_home as th  # noqa: E402

SYS = 'You are TrivediAI, an assistant.\n\nFILES: use blocks.'


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def run_chat(call, schedule=True, text='hello', memory=False):
    """Ask once; the fake model answers with `call` (a tool call dict) when it was given tools, else with plain words."""
    seen = []

    def ollama(path, data=None, timeout=20):
        if path == '/api/tags':
            return FakeResp(json.dumps({'models': [{'name': 'qwen3:30b'}]}).encode())
        seen.append(data)
        msg = {'role': 'assistant', 'content': 'Sure.', 'tool_calls': [{'function': call}]} if call and data.get('tools') and not any(m.get('role') == 'tool' for m in data['messages']) else {'role': 'assistant', 'content': 'Done.'}
        return FakeResp((json.dumps({'message': msg, 'done': True}) + '\n').encode())
    old = th.ollama
    th.ollama = ollama
    try:
        body = {'model': 'qwen3:30b', 'schedule': schedule, 'memory': memory, 'messages': [{'role': 'system', 'content': SYS}, {'role': 'user', 'content': text}]}
        r, _ = th.op_ai_start({}, json.dumps(body).encode())
        for _ in range(100):
            if th.AI[r['id']]['done']:
                break
            time.sleep(0.05)
        out, _ = th.op_ai_read({'id': r['id'], 'from': 0}, b'')
    finally:
        th.ollama = old
    return out, seen


class ScheduleTask(unittest.TestCase):
    def test_tool_only_when_the_page_asks(self):
        _, seen = run_chat(None, schedule=True)
        self.assertIn('schedule_task', [t['function']['name'] for t in seen[0]['tools']])
        self.assertIn('schedule tasks with the tool schedule_task', seen[0]['messages'][0]['content'])
        _, seen = run_chat(None, schedule=False)
        self.assertNotIn('schedule_task', [t['function']['name'] for t in (seen[0].get('tools') or [])])
        self.assertNotIn('schedule_task', seen[0]['messages'][0]['content'])

    def test_a_call_ends_the_turn_and_hands_the_page_the_schedule(self):
        call = {'name': 'schedule_task', 'arguments': {'prompt': 'Give me the weather for Evansville and today\'s news headlines.', 'when': {'repeat': 'weekdays', 'time': '07:00'}}}
        out, seen = run_chat(call)
        self.assertEqual(out['schedule'], {'prompt': 'Give me the weather for Evansville and today\'s news headlines.', 'repeat': 'weekdays', 'time': '07:00'})
        self.assertEqual(len(seen), 1)   # the turn ended: no second round
        self.assertTrue(out['done'])

    def test_weekly_monthly_once(self):
        f = th.schedule_from
        self.assertEqual(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'weekly', 'day': 'Monday', 'time': '9am'}}), {'prompt': 'p', 'repeat': 'weekly', 'day': 'monday', 'time': '09:00'})
        self.assertEqual(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'monthly', 'day': '1st', 'time': '8:30 pm'}}), {'prompt': 'p', 'repeat': 'monthly', 'day': '1', 'time': '20:30'})
        self.assertEqual(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'once', 'date': '2026-12-25', 'time': '08:00'}}), {'prompt': 'p', 'repeat': 'once', 'date': '2026-12-25', 'time': '08:00'})

    def test_when_as_words(self):
        f = th.schedule_from
        self.assertEqual(f('schedule_task', {'prompt': 'p', 'when': 'every weekday at 7am'})['repeat'], 'weekdays')
        self.assertEqual(f('schedule_task', {'prompt': 'p', 'when': 'every Monday at 9'}), {'prompt': 'p', 'repeat': 'weekly', 'day': 'monday', 'time': '09:00'})
        self.assertEqual(f('schedule_task', {'prompt': 'p', 'when': 'daily at 6:15 pm'})['time'], '18:15')
        self.assertEqual(f('schedule_task', {'prompt': 'p', 'when': 'on the 15th of every month at noon'}), {'prompt': 'p', 'repeat': 'monthly', 'day': '15', 'time': '12:00'})
        self.assertEqual(f('schedule_task', {'prompt': 'p', 'when': 'on 2026-12-31 at 11pm'}), {'prompt': 'p', 'repeat': 'once', 'date': '2026-12-31', 'time': '23:00'})

    def test_bad_calls_give_nothing(self):
        f = th.schedule_from
        self.assertIsNone(f('make_picture', {'prompt': 'p', 'when': 'daily at 7am'}))
        self.assertIsNone(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'daily'}}))   # no time
        self.assertIsNone(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'weekly', 'time': '07:00'}}))   # no day
        self.assertIsNone(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'monthly', 'day': '40', 'time': '07:00'}}))
        self.assertIsNone(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'once', 'time': '07:00'}}))   # no date
        self.assertIsNone(f('schedule_task', {'prompt': '', 'when': 'daily at 7am'}))
        self.assertIsNone(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'hourly', 'time': '07:00'}}))   # not more often than daily
        self.assertIsNone(f('schedule_task', {'prompt': 'p', 'when': 'whenever'}))
        self.assertIsNone(f('schedule_task', {'prompt': 'p', 'when': {'repeat': 'daily', 'time': '25:00'}}))

    def test_a_call_that_cannot_be_understood_goes_on_chatting(self):
        call = {'name': 'schedule_task', 'arguments': {'prompt': 'p', 'when': {'repeat': 'daily'}}}
        out, seen = run_chat(call)
        self.assertNotIn('schedule', out)
        self.assertEqual(len(seen), 2)   # the model was told it could not be understood and answered
        self.assertTrue(any('could not understand when' in (m.get('content') or '') for m in seen[1]['messages']))

    def test_schedule_and_memory_tools_are_offered_together(self):   # Dec 19 2026: release-dec19 has both features
        out, seen = run_chat(None, schedule=True, memory=True)
        names = [t['function']['name'] for t in seen[0]['tools']]
        self.assertIn('schedule_task', names)
        self.assertIn('remember', names)
        self.assertIn('forget', names)
        sysmsg = seen[0]['messages'][0]['content']
        self.assertIn('schedule tasks with the tool schedule_task', sysmsg)
        self.assertIn(th.mem_tools.MEM_SYSTEM.strip()[:30], sysmsg)
        _, seen = run_chat(None, schedule=False, memory=True)
        names = [t['function']['name'] for t in (seen[0].get('tools') or [])]
        self.assertNotIn('schedule_task', names)
        self.assertIn('remember', names)
        _, seen = run_chat(None, schedule=True, memory=False)
        names = [t['function']['name'] for t in (seen[0].get('tools') or [])]
        self.assertIn('schedule_task', names)
        self.assertNotIn('remember', names)

    def test_version(self):
        self.assertIn(th.VERSION, ('1.26.0', '1.27.0', '1.27.1', '1.28.1', '1.28.0', '1.28.2', '1.28.3', '1.28.4', '1.28.5', '1.29.0', '1.27.2', '1.27.3'))   # 1.27.0 added memory and charts on top of scheduling


if __name__ == '__main__':
    unittest.main()
