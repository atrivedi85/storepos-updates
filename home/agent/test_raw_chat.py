# Run:  python3 -m pytest home/agent/test_raw_chat.py -q
# TrivediAI for Restaurant Desk (Dec 22 2026): the plain chat another program gets (ai_raw_models / ai_raw_start / ai_raw_read / ai_raw_stop).
# A stand-in for Ollama: no AI, no network. Made-up restaurant words only.
import io
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
_d = tempfile.mkdtemp(prefix='th-raw-')
with open(os.path.join(_d, 'config.json'), 'w') as f:
    json.dump({'server': 'http://127.0.0.1:9', 'key': 'a' * 64, 'dataDir': _d, 'engine': {'type': 'copy'}}, f)
os.environ.setdefault('TRIVEDI_HOME_CONFIG', os.path.join(_d, 'config.json'))
sys.path.insert(0, HERE)
import trivedi_home as th  # noqa: E402

MODELS = [{'name': 'huihui_ai/qwen3-abliterated:30b', 'digest': 'a'}, {'name': 'dolphin-mixtral:8x7b', 'digest': 'b'}, {'name': 'my-coder:latest', 'digest': 'c'},
          {'name': 'plain-writer:7b', 'digest': 'd'}, {'name': 'gpt-oss:20b', 'digest': 'e'}, {'name': 'qwen3:30b', 'digest': 'f'}, {'name': 'old-style:1b', 'digest': 'g'}]
TOOLS = [{'type': 'function', 'function': {'name': 'set_price', 'description': 'Change the price of a menu item', 'parameters': {'type': 'object', 'properties': {'item': {'type': 'string'}, 'price': {'type': 'number'}}}}}]
SECRET = 'TABLE-SEVEN-WANTS-THE-ZEBRA-CAKE'


def lines(*objs):
    return io.BytesIO(b''.join(json.dumps(o).encode() + b'\n' for o in objs))


class Fake:
    def __init__(self):
        self.chats, self.loaded, self.gate, self.think_400, self.fail = [], [], None, False, False

    def __call__(self, path, data=None, timeout=20):
        if path == '/api/tags':
            return io.BytesIO(json.dumps({'models': MODELS}).encode())
        if path == '/api/ps':
            return io.BytesIO(json.dumps({'models': [{'name': n} for n in self.loaded]}).encode())
        if path == '/api/show':
            n = data['model']
            if n == 'my-coder:latest':   # a renamed copy of an abliterated model
                return io.BytesIO(json.dumps({'capabilities': ['completion', 'tools'], 'model_info': {'general.name': 'Qwen3 Coder Abliterated'}}).encode())
            if n == 'old-style:1b':      # an older Ollama: no "capabilities", the template shows it
                return io.BytesIO(json.dumps({'template': '{{ if .Tools }}tools{{ end }}'}).encode())
            return io.BytesIO(json.dumps({'capabilities': ['completion'] + ([] if n == 'plain-writer:7b' else ['tools']), 'model_info': {'general.name': n}}).encode())
        if path == '/api/chat':
            self.chats.append(json.loads(json.dumps(data)))
            if self.think_400 and 'think' in data:
                raise urllib.error.HTTPError('x', 400, 'no think', {}, None)
            if self.fail:
                raise urllib.error.HTTPError('x', 500, SECRET, {}, None)
            if self.gate:
                self.gate.wait(5)
            if data.get('tools') and data['messages'][-1]['role'] == 'user':
                return lines({'message': {'role': 'assistant', 'content': '', 'tool_calls': [{'function': {'name': 'set_price', 'arguments': {'item': 'Zebra cake', 'price': 6.5}}}]}, 'done': False},
                             {'message': {'role': 'assistant', 'content': ''}, 'done': True, 'done_reason': 'stop', 'prompt_eval_count': 31, 'eval_count': 12})
            return lines({'message': {'role': 'assistant', 'content': 'Done: '}, 'done': False}, {'message': {'role': 'assistant', 'content': 'the price is $6.50.', 'thinking': 'hmm'}, 'done': False},
                         {'message': {'role': 'assistant', 'content': ''}, 'done': True, 'done_reason': 'length' if data['options'].get('num_predict') == 5 else 'stop', 'prompt_eval_count': 40, 'eval_count': 9})
        return io.BytesIO(b'{}')


class RawChat(unittest.TestCase):
    def setUp(self):
        self.old, self.cfg, self.oldlog, self.logged = th.ollama, dict(th.CFG), th.log, []
        self.f = th.ollama = Fake()
        th.log = lambda *a: self.logged.append(' '.join(str(x) for x in a))
        for k in ('aiModels', 'rawModels', 'rawModel'):
            th.CFG.pop(k, None)
        th.CFG.update(deepseek={'off': True}, aiMax=3, rawMax=2)
        th.SHOWN.clear(); th.TOOLS_OK.clear(); th.AI.clear(); th.RAW.clear()
        th.MEDIA_RUN['video'] = False
        th.DS.update(proc=None, busy=0, starting=False)

    def tearDown(self):
        if self.f.gate:
            self.f.gate.set()
        time.sleep(0.05)
        th.ollama, th.log = self.old, self.oldlog
        th.CFG.clear(); th.CFG.update(self.cfg)
        th.RAW.clear(); th.AI.clear()
        th.MEDIA_RUN['video'] = False
        th.DS.update(proc=None, busy=0, starting=False)

    def start(self, **body):
        b = {'model': 'trivediai', 'messages': [{'role': 'user', 'content': 'Make the ' + SECRET + ' $6.50'}], **body}
        return th.op_ai_raw_start({}, json.dumps(b).encode())[0]

    def read_all(self, rid):
        text, frm = '', 0
        for _i in range(300):
            r = th.op_ai_raw_read({'id': rid, 'from': frm}, b'')[0]
            text += r['text']; frm = r['next']
            if r['done']:
                return text, r
            time.sleep(0.01)
        self.fail('the answer never finished')

    def test_the_ops_are_known(self):
        for op in ('ai_raw_models', 'ai_raw_start', 'ai_raw_read', 'ai_raw_stop'):
            self.assertIn(op, th.OPS)

    def test_only_models_that_call_tools_and_never_an_uncensored_one(self):
        r = th.op_ai_raw_models({}, b'')[0]
        self.assertEqual([m['name'] for m in r['models']], ['gpt-oss:20b', 'qwen3:30b', 'old-style:1b'])   # no "/" upload, no dolphin, no renamed abliterated copy, no model without tools
        self.assertEqual((r['ready'], r['busy'], r['max']), (True, 0, 2))
        th.CFG['rawModels'] = ['qwen3']
        self.assertEqual([m['name'] for m in th.op_ai_raw_models({}, b'')[0]['models']], ['qwen3:30b'])
        th.CFG['rawModels'] = ['dolphin-mixtral:8x7b', 'my-coder:latest']   # naming an uncensored one in config does not let it in
        self.assertEqual(th.op_ai_raw_models({}, b'')[0]['models'], [])

    def test_which_model_answers(self):
        self.assertEqual(self.start()['model'], 'gpt-oss:20b')                      # the first that can call tools
        self.f.loaded = ['plain-writer:7b', 'qwen3:30b']
        self.assertEqual(self.start()['model'], 'qwen3:30b')                        # the one already in memory (the owner's chat model is not pushed out)
        time.sleep(0.1); th.RAW.clear()
        th.CFG['rawModel'] = 'old-style:1b'
        self.assertEqual(self.start()['model'], 'old-style:1b')                     # the one named in config
        self.assertEqual(self.start(model='qwen3:30b')['model'], 'qwen3:30b')       # a real name that is allowed
        time.sleep(0.1); th.RAW.clear()
        for bad in ('dolphin-mixtral:8x7b', 'my-coder:latest', 'huihui_ai/qwen3-abliterated:30b', 'plain-writer:7b', 'no-such-model'):
            self.assertEqual(self.start(model=bad), {'none': True}, bad)            # never an uncensored model, even when asked for by name
        self.assertTrue(all(c['model'] in ('gpt-oss:20b', 'qwen3:30b', 'old-style:1b') for c in self.f.chats))

    def test_plain_chat_gets_only_the_callers_words_and_tools(self):
        th.CFG['web'] = {'enabled': True}
        msgs = [{'role': 'system', 'content': 'You run a register.'}, {'role': 'user', 'content': 'Make the zebra cake $6.50', 'images': ['AAAA'], 'extra': 1}]
        out = self.start(messages=msgs, tools=TOOLS, temperature=0.2, max_tokens=300, media={'image': True}, memory=True, schedule=True, apps={'hotel': ['x']}, uncensored=True)
        text, r = self.read_all(out['id'])
        sent = self.f.chats[-1]
        self.assertEqual(sent['messages'], [{'role': 'system', 'content': 'You run a register.'}, {'role': 'user', 'content': 'Make the zebra cake $6.50'}])   # nothing of TrivediAI's own added, no pictures
        self.assertEqual([t['function']['name'] for t in sent['tools']], ['set_price'])                                                                     # no web, memory, picture, app or schedule tools
        self.assertEqual((sent['options']['temperature'], sent['options']['num_predict'], sent['think']), (0.2, 300, 'low'))
        self.assertEqual((text, r['finish'], r['usage']), ('', 'stop', {'prompt': 31, 'completion': 12}))
        self.assertEqual(r['calls'], [{'name': 'set_price', 'arguments': {'item': 'Zebra cake', 'price': 6.5}}])   # handed back, not run

    def test_tool_result_comes_back_in_and_the_final_words_come_out(self):
        msgs = [{'role': 'user', 'content': 'Make the zebra cake $6.50'},
                {'role': 'assistant', 'content': '', 'tool_calls': [{'function': {'name': 'set_price', 'arguments': {'item': 'Zebra cake', 'price': 6.5}}}]},
                {'role': 'tool', 'content': '{"ok":true}', 'tool_name': 'set_price'}]
        out = self.start(messages=msgs, tools=TOOLS)
        text, r = self.read_all(out['id'])
        self.assertEqual(self.f.chats[-1]['messages'], msgs)
        self.assertEqual((text, r['calls'], r['finish'], r['usage']), ('Done: the price is $6.50.', [], 'stop', {'prompt': 40, 'completion': 9}))   # the thinking is not passed on
        self.assertEqual(self.read_all(self.start(max_tokens=5)['id'])[1]['finish'], 'length')
        self.assertEqual(self.f.chats[-1]['options']['num_predict'], 5)
        self.assertEqual(self.f.chats[-2]['options']['num_predict'], 2048)   # the usual limit when none is given

    def test_wrong_shapes_are_refused(self):
        for bad in ({'messages': []}, {'messages': [{'role': 'robot', 'content': 'x'}]}, {'messages': [{'role': 'user', 'content': ['x']}]},
                    {'messages': [{'role': 'tool', 'content': 'x'}]}, {'messages': [{'role': 'assistant', 'content': '', 'tool_calls': [{'function': {'name': 'set_price', 'arguments': '{}'}}]}]},
                    {'tools': [{'type': 'function', 'function': {'name': 'bad name!'}}]}):
            with self.assertRaises(ValueError):
                self.start(**bad)
        with self.assertRaises(ValueError):
            th.op_ai_raw_start({}, b'not json')
        self.assertEqual(self.f.chats, [])

    def test_its_own_limit_and_the_owners_chats_come_first(self):
        self.f.gate = threading.Event()
        a, b = self.start(), self.start()
        self.assertTrue(a.get('id') and b.get('id'))
        self.assertEqual(self.start(), {'busy': True, 'why': th.RAW_BUSY})          # rawMax = 2
        self.assertEqual(th.op_ai_raw_models({}, b'')[0]['busy'], 2)
        self.assertEqual(th.op_ai_models({}, b'')[0]['busy'], 0)                    # the owner's chat places are not used up
        chat = th.op_ai_start({}, json.dumps({'messages': [{'role': 'user', 'content': 'hello'}]}).encode())[0]
        self.assertTrue(chat['id'])                                                 # ... so a chat still starts while Restaurant Desk is at its limit
        self.assertEqual(len([j for j in th.load_jobs() if j['kind'] == 'chat']), 3)   # all three show on the busy gauge
        self.f.gate.set()
        self.read_all(a['id']); self.read_all(b['id'])
        self.f.gate = None
        th.CFG['rawMax'] = 5
        for i in range(3):   # the Mac is full with the owner's own chats: Restaurant Desk waits
            th.AI['x%d' % i] = {'done': False}
        self.assertEqual(self.start(), {'busy': True, 'why': th.RAW_BUSY})
        th.AI.clear()
        self.assertTrue(self.start().get('id'))
        th.MEDIA_RUN['video'] = True
        self.assertTrue(self.start().get('busy'))                                   # a video needs all the memory
        th.MEDIA_RUN['video'] = False
        ds = th.DS['proc'] = object()
        self.assertTrue(self.start().get('busy'))                                   # DeepSeek is up: it is not stopped for another program
        self.assertIs(th.DS['proc'], ds)

    def test_nothing_is_kept_after_delivery_and_nothing_is_logged(self):
        out = self.start(tools=TOOLS)
        self.read_all(out['id'])
        self.assertIn(out['id'], th.RAW)                    # until the website says it has it ...
        self.assertEqual(th.op_ai_raw_stop({'id': out['id']}, b'')[0], {'ok': True})
        self.assertEqual(th.RAW, {})                        # ... then it is gone
        with self.assertRaises(ValueError):
            th.op_ai_raw_read({'id': out['id']}, b'')
        out = self.start()                                   # never fetched: swept away a minute after it was finished
        self.read_all(out['id'])
        th.RAW[out['id']]['at'] -= th.RAW_KEEP + 1
        th.raw_sweep()
        self.assertEqual(th.RAW, {})
        self.f.gate = threading.Event()                      # stopped while it is being written: erased when the writing ends
        out = self.start()
        th.op_ai_raw_stop({'id': out['id']}, b'')
        self.f.gate.set()
        for _i in range(100):
            if not th.RAW:
                break
            time.sleep(0.01)
        self.assertEqual(th.RAW, {})
        self.assertTrue(self.logged)
        self.assertFalse(any(SECRET in l or 'zebra' in l.lower() for l in self.logged), self.logged)   # the log has "ok, N tokens", never the words
        self.assertTrue(any('ok, 31 + 12 tokens' in l for l in self.logged), self.logged)

    def test_a_failure_says_so_without_the_words(self):
        self.f.fail = True
        out = self.start()
        _text, r = self.read_all(out['id'])
        self.assertEqual(r['error'], 'The AI could not answer that. Try again.')
        self.assertFalse(any(SECRET in l for l in self.logged), self.logged)
        self.f.fail, self.f.think_400 = False, True          # a model that does not take the think setting is asked again without it
        text, r = self.read_all(self.start()['id'])
        self.assertEqual((text, r['error']), ('Done: the price is $6.50.', ''))
        self.assertNotIn('think', self.f.chats[-1])

    def test_ollama_not_running(self):
        def down(path, data=None, timeout=20):
            raise OSError('refused')
        th.ollama = down
        self.assertEqual(th.op_ai_raw_models({}, b'')[0], {'ready': False, 'models': [], 'busy': 0, 'max': 2})
        with self.assertRaises(ValueError):
            self.start()


if __name__ == '__main__':
    unittest.main()
