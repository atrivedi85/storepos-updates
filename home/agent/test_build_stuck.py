"""Tests for the website builder's recovery, invented-price safety net and website model choice (trivedi_home.py), with a fake Ollama.
Run: python3 -m pytest home/agent -q"""
import io, json, os, sys, tempfile, unittest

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

TASK = "can you build a website for my hotel Evansville Inn & Suites in Evansville, Indiana"
PAGE = '<!DOCTYPE html><html><head><style>.p::after{content:"$5"}</style></head><body><h1>Evansville Inn</h1><p>From $129 a night, or $1,249.50 a week</p><a title="$9" href="#">Book</a><script>var x="$7"</script></body></html>'


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def fake(answers, seen):
    def ollama(path, data=None, timeout=20):
        seen.append(data)
        a = answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return FakeResp(json.dumps({'message': {'content': a}}).encode())
    return ollama


def step2(**kw):
    b = {'task': TASK, 'history': [{'do': 'write', 'path': 'index.html', 'say': 'Writing index.html', 'result': 'Wrote index.html'}],
         'project': {'name': 'Hotel', 'files': [{'path': 'index.html', 'size': 10700}], 'open': {'index.html': PAGE}}, 'lastRun': None, 'tools': {}}
    b.update(kw)
    return b


class Decide(unittest.TestCase):
    def decide(self, b, answers):
        seen, old = [], th.ollama
        th.ollama = fake(list(answers), seen)
        try:
            return th.build_decide('m', b), seen
        finally:
            th.ollama = old

    def test_old_failure_preview_without_page(self):
        # the model says {"do":"preview"} with no page: this used to become "I got stuck"
        act, _ = self.decide(step2(), ['{"do": "preview", "say": "Showing it"}'])
        self.assertEqual((act['do'], act['path']), ('preview', 'index.html'))

    def test_wrapped_and_renamed_fields(self):
        act, _ = self.decide(step2(), ['{"action": {"do": "preview", "file": "index.html"}}'])
        self.assertEqual((act['do'], act['path']), ('preview', 'index.html'))

    def test_not_json_retries_once_with_reminder(self):
        act, seen = self.decide(step2(), ['Sure! Here is my plan.', '{"do": "preview", "path": "index.html", "say": "x"}'])
        self.assertEqual(act['do'], 'preview')
        self.assertEqual(len(seen), 2)
        self.assertIn('ONE JSON', seen[1]['messages'][-1]['content'])

    def test_unusable_reply_on_finished_page_becomes_preview_then_done(self):
        act, _ = self.decide(step2(), ['{"do": "dance"}'])
        self.assertEqual(act['do'], 'preview')
        b = step2()
        b['history'].append({'do': 'preview', 'path': 'index.html', 'result': 'Showing'})
        act, _ = self.decide(b, ['{"do": "dance"}'])
        self.assertEqual(act['do'], 'done')

    def test_still_asks_when_nothing_was_built(self):
        b = {'task': 'make something', 'history': [], 'project': {'name': 'x', 'files': [], 'open': {}}}
        act, _ = self.decide(b, ['{"do": "dance"}'])
        self.assertEqual(act['do'], 'ask_user')

    def test_second_step_prompt_has_no_second_template(self):
        _, seen = self.decide(step2(), ['{"do": "done", "answer": "ok"}'])
        self.assertNotIn('STARTER TEMPLATE', seen[0]['messages'][1]['content'])
        b = {'task': TASK, 'history': [], 'project': {'name': 'x', 'files': [], 'open': {}}}
        _, seen = self.decide(b, ['{"do": "done", "answer": "ok"}'])
        self.assertEqual('STARTER TEMPLATE' in seen[0]['messages'][1]['content'], bool(th.build_kit_text(b)))

    def test_ollama_error_is_reported_not_stuck(self):
        old = th.ollama
        th.ollama = fake([OSError('boom')], [])
        try:
            th.BUILD['z'] = {'done': False, 'action': None, 'error': '', 't': 0, 'who': 'a'}
            th.build_run('z', 'm', step2())
            self.assertIn('could not decide', th.BUILD['z']['error'])
        finally:
            th.ollama = old


class Prices(unittest.TestCase):
    def test_scrub_text_only(self):
        out = th.build_scrub_money(PAGE)
        self.assertIn('From [price] a night, or [price] a week', out)
        self.assertIn('content:"$5"', out)
        self.assertIn('title="$9"', out)
        self.assertIn('var x="$7"', out)

    def test_write_is_scrubbed_when_no_amount_in_request(self):
        b = step2()
        act = th.build_no_invented_prices(b, {'do': 'write', 'path': 'index.html', 'content': PAGE, 'say': 'x'})
        self.assertNotIn('$129', act['content'])
        act = th.build_no_invented_prices(b, {'do': 'edit', 'path': 'index.html', 'find': 'a', 'replace': '<p>$149</p>', 'say': 'x'})
        self.assertEqual(act['replace'], '<p>[price]</p>')

    def test_kept_when_person_gave_a_price(self):
        b = step2(task=TASK + ', rooms are $99')
        act = th.build_no_invented_prices(b, {'do': 'write', 'path': 'index.html', 'content': PAGE, 'say': 'x'})
        self.assertIn('$129', act['content'])

    def test_other_files_untouched(self):
        act = th.build_no_invented_prices(step2(), {'do': 'write', 'path': 'style.css', 'content': 'a{content:"$5"}', 'say': 'x'})
        self.assertIn('$5', act['content'])

    def test_rule_in_prompts(self):
        self.assertIn('[price]', th.SITE_DESIGN)
        import site_kit
        self.assertIn('[price]', site_kit.first_step_text({'task': TASK, 'project': {'files': [], 'open': {}}, 'history': []}) or '[price]')


class SiteModel(unittest.TestCase):
    NAMES = ['qwen3-coder-next:latest', 'site-model:1', 'other:2']

    def setUp(self):
        self.old = dict(th.CFG.get('code') or {})
        th.CFG['code'] = dict(self.old, model='qwen3-coder-next:latest', siteModel='site-model:1')

    def tearDown(self):
        th.CFG['code'] = self.old

    def test_website_uses_site_model(self):
        self.assertEqual(th.build_pick_model(self.NAMES, {'task': TASK, 'project': {'files': []}}), 'site-model:1')
        self.assertEqual(th.build_pick_model(self.NAMES, {'task': 'x', 'website': True, 'project': {'files': []}}), 'site-model:1')
        self.assertEqual(th.build_pick_model(self.NAMES, {'task': 'fix', 'project': {'files': [{'path': 'index.html'}]}}), 'site-model:1')

    def test_other_work_keeps_code_model(self):
        self.assertEqual(th.build_pick_model(self.NAMES, {'task': 'write a python script to sort files', 'project': {'files': []}}), 'qwen3-coder-next:latest')

    def test_not_installed_falls_back(self):
        self.assertEqual(th.build_pick_model(['qwen3-coder-next:latest'], {'task': TASK, 'project': {'files': []}}), 'qwen3-coder-next:latest')

    def test_explicit_model_owner_only(self):
        b = {'task': 'script', 'model': 'other:2', 'project': {'files': []}}
        self.assertEqual(th.build_pick_model(self.NAMES, b, True), 'other:2')
        self.assertEqual(th.build_pick_model(self.NAMES, b, False), 'qwen3-coder-next:latest')
        with self.assertRaises(ValueError):
            th.build_pick_model(self.NAMES, dict(b, model='nope:1'), True)


if __name__ == '__main__':
    unittest.main()
