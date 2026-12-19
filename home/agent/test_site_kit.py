"""Tests for the website skill pack (site_kit.py + site-kit/). Run: python3 -m pytest home/agent -q"""
import os, re, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import site_kit

SAMPLES = {'website for my hotel': 'hotel', 'page for my pizza place': 'restaurant', 'site for my vape shop': 'shop', 'my plumbing business': 'service',
           'my portfolio': 'portfolio', 'landing page for my app': 'landing', 'a website for my gun range and training': 'service',
           'make a site for my coffee cafe': 'restaurant', 'website for my motel': 'hotel', 'convenience store website': 'shop', 'something unusual': 'landing'}


class SiteKit(unittest.TestCase):
    def test_pick(self):
        for task, want in SAMPLES.items():
            self.assertEqual(site_kit.pick_template(task), want, task)

    def test_all_six_exist(self):
        self.assertEqual(sorted(site_kit.available()), sorted(site_kit.ORDER))

    def test_first_step_includes_template(self):
        b = {'task': 'website for my hotel', 'project': {'name': 'h', 'files': []}, 'history': []}
        t = site_kit.first_step_text(b)
        self.assertIn('Start from this template', t)
        self.assertIn('Harbor Lane Inn', t)

    def test_not_for_existing_or_started_projects(self):
        self.assertEqual(site_kit.first_step_text({'task': 'website for my hotel', 'project': {'files': [{'path': 'index.html'}]}}), '')
        self.assertEqual(site_kit.first_step_text({'task': 'website for my hotel', 'project': {'files': []}, 'history': [{'do': 'write'}]}), '')
        self.assertEqual(site_kit.first_step_text({'task': 'fix the python script', 'project': {'files': []}}), '')

    def test_sections_added_when_missing(self):
        b = {'task': 'website for my plumbing business with a pricing table', 'project': {'files': []}}
        self.assertIn('Pricing table', site_kit.first_step_text(b))
        b = {'task': 'website for my hotel', 'project': {'files': []}}
        self.assertNotIn('Pricing table', site_kit.first_step_text(b))

    def test_missing_kit_is_harmless(self):
        old = site_kit.KIT
        site_kit.KIT = '/nonexistent'
        try:
            self.assertEqual(site_kit.first_step_text({'task': 'website for my hotel', 'project': {'files': []}}), '')
        finally:
            site_kit.KIT = old

    def test_builder_hook(self):
        import json, tempfile
        d = tempfile.mkdtemp()
        with open(os.path.join(d, 'c.json'), 'w') as f:
            json.dump({'dataDir': d}, f)
        os.environ['TRIVEDI_HOME_CONFIG'] = os.path.join(d, 'c.json')
        import trivedi_home as th
        self.assertIn('STARTER TEMPLATE', th.build_kit_text({'task': 'page for my pizza place', 'project': {'files': []}}))


class Templates(unittest.TestCase):
    def test_each_template(self):
        for n in site_kit.ORDER:
            h = site_kit.read_template(n)
            self.assertLess(len(h.encode()), 15 * 1024, n)
            self.assertIn('name="viewport"', h, n)
            self.assertRegex(h, r'<html lang="\w+"', n)
            self.assertRegex(h, r'<title>[^<]+</title>', n)
            self.assertIn('id="menu"', h, n)
            self.assertIn('aria-expanded', h, n)
            self.assertIn(':focus-visible', h, n)
            self.assertNotIn('http://', h, n)
            self.assertNotIn('https://', h, n)
            self.assertNotRegex(h, r'(src|href)="//', n)
            self.assertNotRegex(h, r'url\(', n)
            self.assertNotIn('<img', h, n)
            self.assertNotIn('<link', h, n)
            self.assertRegex(h, r'\[(phone number|email address)\]', n)


if __name__ == '__main__':
    unittest.main()
