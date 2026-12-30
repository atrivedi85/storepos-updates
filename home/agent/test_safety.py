# Run:  python3 -m pytest home/agent/test_safety.py -q
# Safety for a 13+ app (Dec 21 2026): uncensored models are never picked by the Mac program itself, and the planners get the safety rules.
# A stand-in for Ollama: no AI, no network.
import io
import json
import threading
import time
import unittest

import trivedi_home as th

MODELS = [{'name': 'huihui_ai/qwen3-abliterated:30b', 'digest': 'a'}, {'name': 'dolphin-mixtral:8x7b', 'digest': 'b'},
          {'name': 'my-coder:latest', 'digest': 'c'}, {'name': 'gpt-oss:20b', 'digest': 'd'}]


def fake(chats):
    def ollama(path, data=None, timeout=20):
        if path == '/api/tags':
            return io.BytesIO(json.dumps({'models': MODELS}).encode())
        if path == '/api/show':   # "my-coder" is a renamed copy of an abliterated model
            info = {'general.name': 'Qwen3 Coder Abliterated'} if data['model'] == 'my-coder:latest' else {'general.name': 'gpt-oss'}
            return io.BytesIO(json.dumps({'details': {}, 'model_info': info}).encode())
        if path == '/api/chat':
            chats.append(data)
            return io.BytesIO(json.dumps({'message': {'role': 'assistant', 'content': 'ok'}, 'done': True}).encode() + b'\n')
        return io.BytesIO(b'{}')
    return ollama


class Safety(unittest.TestCase):
    def setUp(self):
        self.old, self.cfg, self.chats = th.ollama, dict(th.CFG), []
        th.ollama = fake(self.chats)
        th.CFG.pop('aiModels', None)
        th.CFG['deepseek'] = {'off': True}
        th.SHOWN.clear()
        th.AI.clear()

    def tearDown(self):
        th.ollama = self.old
        th.CFG.clear()
        th.CFG.update(self.cfg)

    def start(self, **body):
        out, _ = th.op_ai_start({}, json.dumps({'messages': [{'role': 'user', 'content': 'hello'}], **body}).encode())
        for _i in range(200):
            if th.AI[out['id']]['done']:
                break
            time.sleep(0.02)
        return out['model']

    def test_version(self):
        self.assertIn(th.VERSION, ('1.37.0', '1.38.0', '1.39.0'))

    def test_the_list_marks_uncensored_models_and_own_picks_leave_them_out(self):
        marked = {m['name']: bool(m.get('uncensored')) for m in th.all_models()}
        self.assertEqual(marked, {'huihui_ai/qwen3-abliterated:30b': True, 'dolphin-mixtral:8x7b': True, 'my-coder:latest': True, 'gpt-oss:20b': False})
        self.assertEqual([m['name'] for m in th.ai_models()], ['gpt-oss:20b'])
        self.assertEqual(len(th.op_ai_models({}, b'')[0]['models']), 4)   # the website gets all, marked, and does the hiding

    def test_chat_never_uses_one_without_the_owners_switch(self):
        self.assertEqual(self.start(), 'gpt-oss:20b')
        self.assertEqual(self.start(model='dolphin-mixtral:8x7b'), 'gpt-oss:20b')
        self.assertEqual(self.start(model='dolphin-mixtral:8x7b', uncensored='yes'), 'gpt-oss:20b')

    def test_with_the_switch_the_asked_model_is_used(self):
        self.assertEqual(self.start(model='dolphin-mixtral:8x7b', uncensored=True), 'dolphin-mixtral:8x7b')
        self.assertEqual(self.start(uncensored=True), 'gpt-oss:20b')   # nothing asked for: still a normal one

    def test_planners_carry_the_safety_rules(self):
        self.assertIn('ages 13 and up', th.SAFETY_PLAN)
        src = open(th.__file__, encoding='utf-8').read()
        for part in ("BUILD_SYSTEM + SAFETY_PLAN", "ask += SAFETY_PLAN", "[j['shape']]) + SAFETY_PLAN"):
            self.assertIn(part, src)


if __name__ == '__main__':
    unittest.main()
