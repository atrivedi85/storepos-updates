"""icon_guard (Dec 19 2026): on a page whose menu is icons with no names, a guessed click on a named item becomes a hover on an
unnamed icon, and a hover whose tooltip names the task's word becomes a click on that icon (UniFi Protect: alarms vs Detections)."""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(__file__))
import trivedi_home as th

URL = 'https://unifi.ui.com/consoles/abc/protect/dashboard'
BARE = ['[1] button', '[2] button', '[3] button', '[4] button', '[5] button "Detections"', '[6] button', '[12] button "HOME"',
        '[13] link "Protect" href=/protect', '[14] link "UniFi" href=/']
TASK = 'see what alarms I have in UniFi'


def body(els=BARE, hist=(), tip='', task=TASK, url=URL):
    return {'mode': 'browser', 'task': task, 'history': list(hist), 'page': {'url': url, 'title': 'Dashboard | Home', 'elements': els, 'tooltip': tip}}


class IconGuard(unittest.TestCase):
    def test_guess_becomes_hover(self):
        a = th.icon_guard(body(), {'do': 'click', 'ref': 5, 'say': 'Detections', 'risky': False})
        self.assertEqual((a['do'], a['ref']), ('hover', 1))

    def test_brand_link_guess_becomes_hover(self):
        a = th.icon_guard(body(), {'do': 'click', 'ref': 14, 'say': 'UniFi', 'risky': False})
        self.assertEqual(a['do'], 'hover')

    def test_next_unhovered_icon(self):
        h = [{'do': 'hover', 'ref': 1, 'result': 'ok'}]
        a = th.icon_guard(body(hist=h, tip='Dashboard'), {'do': 'click', 'ref': 5, 'say': 'x'})
        self.assertEqual((a['do'], a['ref']), ('hover', 2))

    def test_matching_tooltip_clicks_that_icon(self):
        h = [{'do': 'hover', 'ref': 1}, {'do': 'hover', 'ref': 3}]
        a = th.icon_guard(body(hist=h, tip='Alarm Manager'), {'do': 'click', 'ref': 5, 'say': 'x'})
        self.assertEqual((a['do'], a['ref']), ('click', 3))

    def test_named_match_left_alone(self):
        els = BARE + ['[20] link "Alarm Manager" href=/protect/alarm-manager']
        act = {'do': 'click', 'ref': 20, 'say': 'Alarm Manager'}
        self.assertEqual(th.icon_guard(body(els=els), act), act)

    def test_hint_match_left_alone(self):
        els = ['[1] button (icon: dashboard)', '[3] button (icon: alarm-manager)', '[5] button "Detections"']
        act = {'do': 'click', 'ref': 5, 'say': 'x'}
        self.assertEqual(th.icon_guard(body(els=els), act), act)

    def test_click_on_unnamed_left_alone(self):
        act = {'do': 'click', 'ref': 3, 'say': 'x'}
        self.assertEqual(th.icon_guard(body(), act), act)

    def test_stops_after_some_hovers(self):
        h = [{'do': 'hover', 'ref': r} for r in (1, 2, 3, 4, 6)]
        act = {'do': 'click', 'ref': 5, 'say': 'x'}
        self.assertEqual(th.icon_guard(body(hist=h, tip='Settings'), act), act)

    def test_other_actions_and_screen_mode_left_alone(self):
        for act in ({'do': 'done', 'say': 'x', 'answer': 'y'}, {'do': 'type', 'ref': 2, 'text': 'a', 'say': 'x'}):
            self.assertEqual(th.icon_guard(body(), act), act)
        b = body(); b['mode'] = 'screen'
        act = {'do': 'click', 'ref': 5, 'say': 'x'}
        self.assertEqual(th.icon_guard(b, act), act)

    def test_no_icons_left_alone(self):
        els = ['[1] button "Save"', '[2] link "Help" href=/help']
        act = {'do': 'click', 'ref': 1, 'say': 'x'}
        self.assertEqual(th.icon_guard(body(els=els, task='turn on the porch light'), act), act)

    def test_bad_input_left_alone(self):
        self.assertEqual(th.icon_guard({}, None), None)
        act = {'do': 'click', 'ref': 5, 'say': 'x'}
        self.assertEqual(th.icon_guard({'page': {'elements': 7}, 'task': 3}, act), act)

    def test_typo_in_task(self):
        # Dec 20 2026: "can you open the page in unifi where all the alaram are active"
        t = 'can you open the page in unifi where all the alaram are active'
        a = th.icon_guard(body(task=t), {'do': 'click', 'ref': 5, 'say': 'x'})
        self.assertEqual(a['do'], 'hover')
        h = [{'do': 'hover', 'ref': 3}]
        a = th.icon_guard(body(task=t, hist=h, tip='Alarm Manager'), {'do': 'click', 'ref': 5, 'say': 'x'})
        self.assertEqual((a['do'], a['ref']), ('click', 3))

    def test_tick_boxes_do_not_count_as_the_way_there(self):
        els = BARE + ['[30] checkbox "Smoke Alarm" unchecked', '[31] checkbox "CO Alarm" unchecked']
        a = th.icon_guard(body(els=els), {'do': 'click', 'ref': 30, 'say': 'x'})
        self.assertEqual(a['do'], 'hover')


class StepCap(unittest.TestCase):
    """A step that runs away (no valid JSON) is asked once more, quickly, instead of running for 4 minutes."""
    def setUp(self):
        self.calls = []
        self.old = th.agent_ask
        self.olog = th.agent_log
        th.agent_log = lambda rec: self.calls.append(('log', rec))

    def tearDown(self):
        th.agent_ask = self.old
        th.agent_log = self.olog

    def run_step(self, answers):
        it = iter(answers)
        def fake(model, msgs):
            self.calls.append(('ask', msgs))
            o = next(it)
            return o, '' if o else 'x' * 50, 700
        th.agent_ask = fake
        th.AGENT['t1'] = {'done': False, 'action': None, 'error': '', 't': 0}
        th.agent_run('t1', 'qwen3-vl:30b', body())
        return th.AGENT.pop('t1')

    def test_retry_once(self):
        v = self.run_step([None, {'do': 'hover', 'ref': 2, 'say': 'x'}])
        self.assertEqual(v['action']['do'], 'hover')
        self.assertEqual(sum(1 for c in self.calls if c[0] == 'ask'), 2)
        log = [c[1] for c in self.calls if c[0] == 'log'][0]
        self.assertEqual(log['tries'], 2)
        self.assertIn('[5] button "Detections"', log['elements'])

    def test_good_answer_no_retry(self):
        v = self.run_step([{'do': 'click', 'ref': 3, 'say': 'x'}])
        self.assertEqual((v['action']['do'], v['action']['ref']), ('click', 3))
        self.assertEqual(sum(1 for c in self.calls if c[0] == 'ask'), 1)

    def test_cap_is_small(self):
        self.assertLessEqual(th.AGENT_MAX_TOKENS, 1000)


if __name__ == '__main__':
    unittest.main()
