"""Browser helper: hover action, icon hints and the screenshot-number rules (trivedi_home.py).
Run: python3 -m pytest home/agent -q"""
import json, os, sys, tempfile, unittest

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


class AgentHover(unittest.TestCase):
    def test_hover_is_allowed_and_keeps_its_number(self):
        self.assertIn('hover', th.AGENT_DO)
        o = th.agent_clean({'do': 'hover', 'ref': 3, 'say': 'Looking at the third icon'})
        self.assertEqual((o['do'], o['ref']), ('hover', 3))
        self.assertEqual(th.agent_clean({'do': 'hover', 'ref': '[7]', 'say': 'x'})['ref'], 7)

    def test_hover_without_a_number_asks_the_person(self):
        for bad in ({'do': 'hover'}, {'do': 'hover', 'ref': -1}, {'do': 'hover', 'ref': True}, {'do': 'hover', 'ref': 'abc'}):
            self.assertEqual(th.agent_clean(bad)['do'], 'ask_user', bad)

    def test_unknown_actions_still_refused(self):
        self.assertEqual(th.agent_clean({'do': 'teleport', 'ref': 1})['do'], 'ask_user')

    def test_system_text_explains_numbers_icons_and_hover(self):
        s = th.AGENT_SYSTEM
        self.assertIn('"hover"', s)
        self.assertIn('yellow number', s)
        self.assertIn('(icon:', s)
        self.assertIn('TOOLTIP', s)
        self.assertIn('Detections or Events are not Alarms', s)   # rule 10 kept
        self.assertIn('Do not tick boxes', s)                       # rule 11 kept
        self.assertIn('Never finish with only', s)                  # rule 12 kept
        self.assertLess(len(s), 6500)

    def test_prompt_shows_tooltip_and_icon_hint(self):
        b = {'task': 'see alarms', 'page': {'url': 'https://u.test/', 'title': 'x', 'text': 't', 'elements': ['[3] button (icon: alarm-manager) current'], 'tooltip': 'Alarm Manager'},
             'history': [{'do': 'hover', 'ref': 3, 'result': 'Hovered. Tooltip: "Alarm Manager"', 'say': 'Look'}]}
        p = th.agent_prompt(b)
        self.assertIn('(icon: alarm-manager)', p)
        self.assertIn('TOOLTIP SHOWING NOW (after your hover): Alarm Manager', p)
        self.assertIn('hover ref=3', p)
        b['page']['tooltip'] = ''
        self.assertNotIn('TOOLTIP SHOWING', th.agent_prompt(b))


if __name__ == '__main__':
    unittest.main()
