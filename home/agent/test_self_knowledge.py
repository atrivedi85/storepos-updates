"""Tests that the chat AI is told where it is running (TrivediAI Desktop, the website, the Android app), with a fake Ollama.
Run: python3 -m pytest home/agent -q"""
import io, json, os, sys, tempfile, time, unittest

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


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class SelfKnowledge(unittest.TestCase):
    def ask(self, **extra):
        seen = []

        def ollama(path, data=None, timeout=20):
            if path == '/api/tags':
                return FakeResp(json.dumps({'models': [{'name': 'qwen3:30b'}]}).encode())
            seen.append(data)
            return FakeResp((json.dumps({'message': {'content': 'ok'}, 'done': True}) + '\n').encode())
        old = th.ollama
        th.ollama = ollama
        try:
            body = {'model': 'qwen3:30b', 'messages': [{'role': 'system', 'content': SYS}, {'role': 'user', 'content': 'open it in the browser'}]}
            body.update(extra)
            r, _ = th.op_ai_start({}, json.dumps(body).encode())
            for _ in range(100):
                if th.AI[r['id']]['done']:
                    break
                time.sleep(0.05)
        finally:
            th.ollama = old
        chats = [s for s in seen if s and s.get('messages')]
        return chats[-1]['messages'][0]['content']

    def test_desktop_mentions_browser_and_webpage_block(self):
        s = self.ask(build=True)
        self.assertIn('browser is built into the app, on the right', s)
        self.assertIn('```webpage', s)
        self.assertIn('write the page again', s)
        self.assertIn('complete updated page', s)
        self.assertNotIn('Open preview', s)

    def test_website_has_preview_buttons(self):
        s = self.ask(surface='web')
        self.assertIn('Open preview and Download .html', s)
        self.assertNotIn('built into the app', s)

    def test_android_can_open_pages(self):
        s = self.ask(surface='android')
        self.assertIn('Open page', s)
        self.assertIn('complete updated page', s)
        self.assertNotIn('cannot be previewed', s)

    def test_unknown_surface_covers_all(self):
        s = self.ask()
        self.assertIn('Open preview', s)
        self.assertIn('Android', s)

    def test_never_sandbox_and_rules_everywhere(self):
        for kw in ({'build': True}, {'surface': 'web'}, {'surface': 'android'}, {}):
            s = self.ask(**kw)
            self.assertIn('Never say you run in a sandbox', s)
            self.assertIn('save code into a file', s)
            self.assertIn('say plainly what this app can and cannot do', s)
            self.assertTrue(s.startswith('You are TrivediAI, an assistant.'))
            self.assertTrue(s.endswith('FILES: use blocks.'))
        for sf in ('desktop', 'web', 'android', 'other'):
            self.assertNotRegex(th.SURFACE_NOTE[sf].lower().replace('never say you run in a sandbox', ''), r'sandbox')

    def test_surface_name(self):
        self.assertEqual(th.surface_name({}, True), 'desktop')
        self.assertEqual(th.surface_name({'surface': 'android'}, False), 'android')
        self.assertEqual(th.surface_name({'surface': 'bogus'}, False), 'other')


if __name__ == '__main__':
    unittest.main()
