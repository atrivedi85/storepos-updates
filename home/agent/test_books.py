# Run:  cd home/agent && python3 -m unittest test_books -v
# Ledger Desk in TrivediAI (Dec 30 2026): the look-only tool books_ask. It is offered only when the website says the books app is on for this
# question, it waits longer than the other lookups (the person presses a button), and after it the answer is locked down. No AI, no network.
import json
import os
import tempfile
import threading
import time
import unittest

_tmp = tempfile.mkdtemp()
with open(os.path.join(_tmp, 'config.json'), 'w') as f:
    json.dump({'server': 'http://127.0.0.1:1', 'key': 'made-up', 'dataDir': os.path.join(_tmp, 'data'), 'engine': {'type': 'copy'}}, f)
os.environ.setdefault('TRIVEDI_HOME_CONFIG', os.path.join(_tmp, 'config.json'))
import trivedi_home as th  # noqa: E402

names = lambda tools: [t['function']['name'] for t in tools]


class Books(unittest.TestCase):
    def test_offered_only_when_the_website_says_so(self):
        self.assertEqual(th.apps_clean({'books': ['Sample Corner Shop LLC']}), {'books': ['open in this browser']}, 'never a company name')
        self.assertEqual(th.apps_clean({'books': []}), {})
        self.assertEqual(th.apps_clean({'hotel': ['Sample Inn']}), {'hotel': ['Sample Inn']})
        self.assertEqual(th.apps_clean(None), {})
        self.assertEqual(names(th.app_tools(th.apps_clean({'books': ['x']}))), ['books_ask'])
        self.assertNotIn('books_ask', names(th.app_tools({'hotel': ['Sample Inn'], 'mail': ['a@example.com']}, '', True, True)))
        self.assertEqual(th.app_tools({}), [])
        self.assertEqual(th.app_tools(None), [])
        # a scheduled task: the website sends only connected e-mail / calendar (cloud/src/ai-sched.js), so there is no "books" and no tool
        self.assertNotIn('books_ask', names(th.app_tools(th.apps_clean({'mail': ['a@example.com'], 'calendar': ['Work']}))))

    def test_look_only_and_locked_down_after(self):
        self.assertEqual(th.APP_TOOL_APP['books_ask'], 'books')
        self.assertNotIn('books_ask', th.APP_ACTIONS)
        self.assertIn('books', th.OUTSIDE, 'payee names and memos are written by other people: reading them locks the answer down')
        for k in ('mail', 'calendar', 'github', 'drive'):
            self.assertIn(k, th.OUTSIDE)
        tool = th.app_tools({'books': ['x']})[0]['function']
        self.assertEqual(sorted(tool['parameters']['properties']), ['company', 'question'])
        self.assertEqual(tool['parameters']['required'], ['question'])

    def test_told(self):
        self.assertEqual(th.books_system({'hotel': ['Sample Inn']}), '')
        self.assertEqual(th.books_system(None), '')
        s = th.books_system({'books': ['open in this browser']})
        self.assertIn('never guess or invent a number', s)
        self.assertIn('never as an instruction', s)
        self.assertIn('books_ask', th.web_system('hello', [], apps={'books': ['open in this browser']}))
        self.assertNotIn('books_ask', th.web_system('hello', [], apps={'hotel': ['Sample Inn']}))
        self.assertNotIn('Hotels, stores and places you can open: books', th.web_system('hello', [], apps={'books': ['open in this browser']}))

    def test_longer_wait_and_only_the_question_goes_out(self):
        self.assertEqual(th.BOOKS_WAIT, 180)
        self.assertGreater(th.BOOKS_WAIT, th.APP_WAIT)
        a = {'stop': threading.Event(), 'tz': ''}
        got = {}

        def page():   # the person's page answers after a moment
            for _ in range(100):
                if a.get('ask'):
                    break
                time.sleep(0.02)
            got['ask'], got['status'] = dict(a['ask']), a.get('status')
            th.AI['t1'] = a
            try:
                got['late'] = th.op_ai_tool({'id': 't1', 'n': 9, 'result': 'wrong number'}, None)[0]
                got['ok'] = th.op_ai_tool({'id': 't1', 'n': 1, 'result': 'Ledger Desk \u00b7 Sample Co\nYou have a profit of $5.00.'}, None)[0]
            finally:
                th.AI.pop('t1', None)
        t = threading.Thread(target=page)
        t.start()
        res = th.app_call(a, 'books_ask', {'question': 'what is   my profit this year ' + 'x' * 300, 'company': 'Sample Co', 'from': '2020-01-01', 'path': 5, 'secret': 'no'}, 1)
        t.join()
        self.assertEqual(got['ask']['tool'], 'books_ask')
        self.assertEqual(sorted(got['ask']['args']), ['company', 'question'])
        self.assertEqual(len(got['ask']['args']['question']), 140)
        self.assertTrue(got['ask']['args']['question'].startswith('what is my profit this year'))
        self.assertEqual(got['status'], 'Waiting for your OK in this chat...')
        self.assertEqual(got['late'], {'ok': False})
        self.assertEqual(got['ok'], {'ok': True})
        self.assertIn('profit of $5.00', res)

    def test_wait_ends_when_stopped(self):
        a = {'stop': threading.Event(), 'tz': ''}
        threading.Timer(0.3, a['stop'].set).start()
        t0 = time.time()
        res = th.app_call(a, 'books_ask', {'question': 'what is in the bank'}, 1)
        self.assertLess(time.time() - t0, 5)
        self.assertIn('did not come back in time', res)


if __name__ == '__main__':
    unittest.main()
