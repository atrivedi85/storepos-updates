"""unstick_models (Dec 20 2026): a model stuck in Ollama's "Stopping..." made Code mode time out. Fake Ollama + fake pkill."""
import io, json, os, sys, unittest
from contextlib import contextmanager
sys.path.insert(0, os.path.dirname(__file__))
import trivedi_home as th


class Unstick(unittest.TestCase):
    def setUp(self):
        self.o, self.r, self.s, self.l = th.ollama, th.subprocess.run, th.time.sleep, th.log
        th.time.sleep = lambda s: None
        th.log = lambda *a: None
        self.killed = []
        th.subprocess.run = lambda cmd, **k: (self.killed.append(cmd), type('R', (), {'returncode': 0})())[1]

    def tearDown(self):
        th.ollama, th.subprocess.run, th.time.sleep, th.log = self.o, self.r, self.s, self.l

    def fake(self, answers):
        it = iter(answers)
        @contextmanager
        def ol(path, body=None, timeout=None):
            yield io.BytesIO(json.dumps({'models': next(it)}).encode())
        th.ollama = ol

    def test_gone_quickly_nothing_stopped(self):
        self.fake([[{'name': 'qwen3.6:27b'}], []])
        f = io.BytesIO(); th.unstick_models(f, wait=30)
        self.assertEqual(self.killed, [])

    def test_stuck_runner_is_stopped(self):
        self.fake([[{'name': 'qwen3.6:27b'}]] * 100)
        f = io.BytesIO(); th.unstick_models(f, wait=0)
        self.assertEqual(self.killed, [['/usr/bin/pkill', '-f', 'ollama runner --model qwen3.6:27b ']])
        self.assertIn(b'did not let go', f.getvalue())

    def test_ollama_down_is_not_an_error(self):
        @contextmanager
        def ol(path, body=None, timeout=None):
            raise OSError('connection refused')
            yield
        th.ollama = ol
        f = io.BytesIO(); th.unstick_models(f)
        self.assertEqual(self.killed, [])


if __name__ == '__main__':
    unittest.main()
