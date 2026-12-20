"""Dec 20 2026: qwen3.6 thought for 13-36 minutes without answering and blocked the Mac. A round that thinks too long without writing
is cut off and tried once with short thinking; a second runaway ends the answer with a plain message."""
import io, json, os, sys, time, unittest
sys.path.insert(0, os.path.dirname(__file__))
from test_schedule_task import th, FakeResp, SYS


class Endless(FakeResp):
    """A stream of thinking that never ends (each line is 2,000 characters of thinking)."""
    def __init__(self):
        super().__init__(b'')
        self.closed_early = False

    def __iter__(self):
        while True:
            yield (json.dumps({'message': {'role': 'assistant', 'content': '', 'thinking': 'hmm ' * 500}, 'done': False}) + '\n').encode()

    def __exit__(self, *a):
        self.closed_early = True
        return False


def ask(second):
    seen, streams = [], []

    def ollama(path, data=None, timeout=20):
        if path == '/api/tags':
            return FakeResp(json.dumps({'models': [{'name': 'qwen3:30b'}]}).encode())
        seen.append(data)
        if len(seen) == 1 or second == 'endless':
            s = Endless(); streams.append(s); return s
        return FakeResp((json.dumps({'message': {'role': 'assistant', 'content': 'Short answer.'}, 'done': True}) + '\n').encode())
    old = th.ollama
    th.ollama = ollama
    try:
        r, _ = th.op_ai_start({}, json.dumps({'model': 'qwen3:30b', 'messages': [{'role': 'system', 'content': SYS}, {'role': 'user', 'content': 'hello'}]}).encode())
        for _ in range(200):
            if th.AI[r['id']]['done']:
                break
            time.sleep(0.05)
        out, _ = th.op_ai_read({'id': r['id'], 'from': 0}, b'')
    finally:
        th.ollama = old
    return out, seen, streams


class Runaway(unittest.TestCase):
    def test_cut_off_then_short_thinking(self):
        out, seen, streams = ask('ok')
        self.assertEqual(len(seen), 2)
        self.assertTrue(streams[0].closed_early)                     # the stream was closed, so Ollama stops too
        self.assertNotIn('think', seen[0])
        self.assertIs(seen[1]['think'], False)                        # the retry thinks briefly
        self.assertEqual(seen[1]['options']['num_predict'], 4096)
        self.assertEqual(out['text'].strip(), 'Short answer.')

    def test_second_runaway_ends_with_a_message(self):
        out, seen, _ = ask('endless')
        self.assertEqual(len(seen), 2)
        self.assertIn('got stuck thinking', out.get('error') or '')

    def test_gpt_oss_gets_low(self):
        self.assertEqual(th.RUNAWAY_SECS, 300)
        self.assertLessEqual(th.RUNAWAY_THINK, 40000)


if __name__ == '__main__':
    unittest.main()


class AppDates(unittest.TestCase):
    """Dec 20 2026: qwen3.6 asked Hotel Desk for "yesterday" as 2024-05-19 and "this week" as 2024-05-13..19."""
    def test_far_dates_go_back_to_the_model(self):
        import datetime
        td = datetime.date.today()
        self.assertIn('far from today', th.app_bad_date({'from': '2024-05-19', 'to': '2024-05-19'}))
        self.assertIn('Today is ' + td.isoformat(), th.app_bad_date({'from': '2024-05-19'}))
        self.assertIn('does not exist', th.app_bad_date({'from': '2026-02-30'}))
        self.assertEqual(th.app_bad_date({'from': (td - datetime.timedelta(days=1)).isoformat(), 'to': td.isoformat()}), '')
        self.assertEqual(th.app_bad_date({'from': (td - datetime.timedelta(days=300)).isoformat()}), '')   # last spring is fine
        self.assertEqual(th.app_bad_date({'hotel': 'x'}), '')

    def test_wrong_date_never_reaches_the_website_and_only_once(self):
        a = {'stop': __import__('threading').Event(), 'tz': ''}
        r = th.app_call(a, 'hotel_numbers', {'hotel': 'Evansville', 'from': '2024-05-19', 'to': '2024-05-19'}, 1)
        self.assertIn('far from today', r)
        self.assertNotIn('ask', {k: v for k, v in a.items() if v})   # nothing was asked of the website

    def test_tool_descriptions_carry_today(self):
        import datetime
        t = th.app_tools({'hotel': ['A']}, '')
        self.assertIn('Today is ' + datetime.date.today().isoformat(), json.dumps(t))
