"""When a Trivedi account is deleted the website sends delete_user: that person's work goes, everybody else's stays.
Run: python3 -m pytest home/agent -q"""
import hashlib, json, os, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
_d = tempfile.mkdtemp(prefix='thome-del-')
with open(os.path.join(HERE, 'config.example.json'), encoding='utf-8') as f:
    _c = json.load(f)
_c['dataDir'] = _d
with open(os.path.join(_d, 'config.json'), 'w') as f:
    json.dump(_c, f)
os.environ.setdefault('TRIVEDI_HOME_CONFIG', os.path.join(_d, 'config.json'))
sys.path.insert(0, HERE)
import trivedi_home as th  # noqa: E402

NOW = lambda: int(time.time() * 1000)


def job(jid, by, admin=False, made=None, state='done'):
    os.makedirs(th.job_dir(jid), exist_ok=True)
    th.save_job({'id': jid, 'name': 'secret words ' + jid, 'kind': 'image', 'by': by, 'byAdmin': admin, 'state': state, 'made': made or NOW() - 5000, 'files': {}})
    for n in ('source.jpg', 'result.png'):
        with open(os.path.join(th.job_dir(jid), n), 'wb') as f:
            f.write(b'x')


def kit(who):
    d = os.path.join(th.BRAND_DIR, 'u-' + hashlib.sha1(who.encode()).hexdigest()[:16])
    os.makedirs(os.path.join(d, 'photos'), exist_ok=True)
    for p in (os.path.join(d, 'brand.json'), os.path.join(d, 'photos', 'a.jpg')):
        with open(p, 'w') as f:
            f.write('{}')
    return d


class DeleteUser(unittest.TestCase):
    def setUp(self):
        self.copies = tempfile.mkdtemp(prefix='thome-copies-')
        self.old = th.CFG.get('copyTo')
        th.CFG['copyTo'] = self.copies

    def tearDown(self):
        th.CFG['copyTo'] = self.old

    def test_only_that_persons_work_goes(self):
        job('gone0001aaaa', 'raj@example.com')
        job('gone0002aaaa', 'raj')                                       # made under the earlier user name
        job('keep0001aaaa', 'mina@example.com')
        job('keep0002aaaa', 'raj@example.com', admin=True)               # the owner's own work is never touched
        for jid in ('gone0001aaaa', 'keep0001aaaa'):
            with open(os.path.join(self.copies, 'TrivediAI cat %s.png' % jid[:6] if jid.startswith('gone') else 'TrivediAI dog keep00.png'), 'w') as f:
                f.write('x')
        mine, theirs = kit('raj@example.com'), kit('mina@example.com')
        time.sleep(0.05)
        before = NOW()                                                   # the moment the account was deleted
        job('keep0003aaaa', 'raj@example.com', made=before + 60000)      # a new account made after the deletion
        for who in ('raj@example.com', 'mina@example.com', None):
            th.agent_log({'who': who, 'task': 'look at my bank'})
        th.AGENT['s1'] = {'who': 'raj@example.com', 'done': True, 't': time.time()}
        with open(os.path.join(th.CFG['dataDir'], 'helper-log.txt'), 'w') as f:
            f.write('x job gone0001aaaa started: secret words\ny job keep0001aaaa started: dog\n')

        r, _ = th.OPS['delete_user']({'who': ['raj@example.com', 'raj'], 'before': before}, None)

        self.assertTrue(r['done'], r)
        self.assertEqual(r['counts']['jobs'], 2)
        left = os.listdir(th.JOBS_DIR)
        for jid in ('gone0001aaaa', 'gone0002aaaa'):
            self.assertNotIn(jid, left)
        for jid in ('keep0001aaaa', 'keep0002aaaa', 'keep0003aaaa'):
            self.assertIn(jid, left)
        self.assertEqual(os.listdir(self.copies), ['TrivediAI dog keep00.png'])
        self.assertFalse(os.path.exists(mine))
        self.assertTrue(os.path.isfile(os.path.join(theirs, 'brand.json')))
        self.assertTrue(os.path.isdir(th.BRAND_DIR))
        with open(os.path.join(th.CFG['dataDir'], 'agent-steps.jsonl')) as f:
            self.assertEqual([json.loads(x)['who'] for x in f], ['mina@example.com'])
        with open(os.path.join(th.CFG['dataDir'], 'helper-log.txt')) as f:
            self.assertEqual(f.read(), 'y job keep0001aaaa started: dog\n')
        self.assertNotIn('s1', th.AGENT)
        again, _ = th.OPS['delete_user']({'who': ['raj@example.com', 'raj'], 'before': before}, None)
        self.assertTrue(again['done'])
        self.assertEqual(again['counts']['jobs'], 0)

    def test_erased_chats_only_the_named_jobs_of_that_person_go(self):
        job('chat0001aaaa', 'kim')                                       # made in an erased chat
        job('chat0002aaaa', 'kim')                                       # made in an ordinary chat
        job('chat0003aaaa', 'mina@example.com')                          # named, but somebody else's
        r, _ = th.OPS['delete_jobs']({'who': ['kim'], 'ids': ['chat0001aaaa', 'chat0003aaaa']}, None)
        self.assertTrue(r['done'], r)
        left = os.listdir(th.JOBS_DIR)
        self.assertNotIn('chat0001aaaa', left)
        self.assertIn('chat0002aaaa', left)
        self.assertIn('chat0003aaaa', left)
        for a in ({}, {'who': [], 'ids': []}, {'who': ['kim']}, {'who': ['kim'], 'ids': 'chat0002aaaa'}):
            with self.assertRaises(ValueError):
                th.op_delete_jobs(a, None)
        self.assertIn('chat0002aaaa', os.listdir(th.JOBS_DIR))

    def test_a_running_job_is_stopped_first(self):
        job('busy0001aaaa', 'sam', state='working')
        th.RUNNING['job'] = 'busy0001aaaa'
        try:
            r, _ = th.op_delete_user({'who': ['sam'], 'before': NOW()}, None)
            self.assertFalse(r['done'])
            self.assertTrue(th.read_job('busy0001aaaa')['cancel'])
        finally:
            th.RUNNING['job'] = None
        th.set_progress('busy0001aaaa', 0, 'stopped')
        j = th.read_job('busy0001aaaa'); j['state'] = 'cancelled'; th.save_job(j)
        r, _ = th.op_delete_user({'who': ['sam'], 'before': NOW()}, None)
        self.assertTrue(r['done'])
        self.assertNotIn('busy0001aaaa', os.listdir(th.JOBS_DIR))

    def test_a_bad_request_removes_nothing(self):
        job('keep0009aaaa', None)
        for a in ({}, {'who': [], 'before': 1}, {'who': 'raj', 'before': 1}, {'who': [None], 'before': NOW()}, {'who': ['raj']}):
            with self.assertRaises(ValueError):
                th.op_delete_user(a, None)
        self.assertIn('keep0009aaaa', os.listdir(th.JOBS_DIR))


if __name__ == '__main__':
    unittest.main()
