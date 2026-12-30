"""My code keeps building on the Mac (trivedi_home.py, the "mybuild" block): a job runs to the end with nobody asking, only its own person can
read it, one job per person, it waits (never fails) when both build places are taken, Stop, a restart, the caps. A stand-in for Ollama: no AI,
no network. Every name and app is made up.
Run:  cd home/agent && python3 -m unittest test_mybuild"""
import io, json, os, shutil, sys, tempfile, threading, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
_d = tempfile.mkdtemp(prefix='thome-mybuild-')
with open(os.path.join(HERE, 'config.example.json'), encoding='utf-8') as f:
    _c = json.load(f)
_c['dataDir'] = _d
with open(os.path.join(_d, 'config.json'), 'w') as f:
    json.dump(_c, f)
os.environ['TRIVEDI_HOME_CONFIG'] = os.path.join(_d, 'config.json')
sys.path.insert(0, HERE)
import trivedi_home as th  # noqa: E402
import atexit  # noqa: E402
atexit.register(shutil.rmtree, _d, ignore_errors=True)

PAGE = '<!DOCTYPE html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Tip helper</h1></body></html>'
PLAN = [{'do': 'write', 'path': 'index.html', 'content': PAGE, 'say': 'Making the page.'},
        {'do': 'write', 'path': 'style.css', 'content': 'h1{color:teal}', 'say': 'Making it look nice.'},
        {'do': 'run', 'cmd': 'npm install', 'say': 'Getting ready.'},
        {'do': 'edit', 'path': 'index.html', 'find': 'Tip helper', 'replace': 'Tip helper for two', 'say': 'Changing the title.'},
        {'do': 'preview', 'path': 'index.html', 'say': 'Showing it.'},
        {'do': 'done', 'say': 'Finished', 'answer': 'Your tip helper is ready. Press Open the app.'}]


class Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def jid(n):
    return ('%032x' % n)


def disk(p):
    with open(p, encoding='utf-8') as f:
        return json.load(f)


class Base(unittest.TestCase):
    def setUp(self):
        self.old, self.tick = th.ollama, th.MB_TICK[0]
        self.seen, self.plans, self.gate, self.hold = [], {}, threading.Event(), None
        self.gate.set()
        th.MB_TICK[0] = 0.02
        th.MB_YIELD[0] = 0.0
        th.MYBUILD.clear()
        th.BUILD.clear()
        shutil.rmtree(th.MYBUILD_DIR, ignore_errors=True)
        th.ollama = self.fake

    def tearDown(self):
        self.gate.set()
        for j in list(th.MYBUILD.values()):
            with th.LOCK:
                th.mb_end(j, 'stopped')
        time.sleep(0.08)
        th.ollama, th.MB_TICK[0] = self.old, self.tick
        th.MYBUILD.clear()
        th.BUILD.clear()

    def fake(self, path, data=None, timeout=20):
        if path == '/api/tags':
            return Resp(json.dumps({'models': [{'name': 'sample-coder:latest'}]}).encode())
        if path == '/api/chat':
            self.seen.append(data)
            if self.hold is not None and len(self.seen) > self.hold:
                self.gate.clear()            # the stand-in AI answers this many steps and then keeps the next one waiting
                self.hold = None
            self.gate.wait(20)
            text = data['messages'][1]['content']
            task = next((t for t in self.plans if 'TASK: ' + t in text), None)
            plan = self.plans.get(task) or []
            a = plan.pop(0) if plan else {'do': 'done', 'say': 'Finished', 'answer': 'All done.'}
            if isinstance(a, Exception):
                raise a
            return Resp(json.dumps({'message': {'content': json.dumps(a)}}).encode())
        return Resp(b'{}')

    def start(self, who, n, task='A tip helper', files=None, plan=None, **more):
        self.plans[task] = list(PLAN if plan is None else plan)
        b = {'task': task, 'project': {'name': 'Sample app', 'files': files or {}}, 'history': [], 'state': {'reads': [], 'preview': None}, **more}
        return th.op_mybuild_start({'who': who, 'id': jid(n)}, json.dumps(b).encode())[0]

    def read(self, who, num, **cur):
        return th.op_mybuild_read({'who': who, 'id': jid(num), **cur}, None)[0]

    def wait(self, who, n, states=('done', 'failed', 'asking', 'stopped'), secs=10):
        t0 = time.time()
        while time.time() - t0 < secs:
            if th.MYBUILD[(who, jid(n))]['state'] in states:
                return th.MYBUILD[(who, jid(n))]
            time.sleep(0.01)
        self.fail('the job did not reach %s (it is %s)' % (states, th.MYBUILD[(who, jid(n))]['state']))


class Job(Base):
    def test_runs_to_the_end_with_nobody_asking(self):
        self.assertEqual(self.start('sam', 1), {'id': jid(1)})
        job = self.wait('sam', 1)                # nobody reads while it works
        self.assertEqual(job['state'], 'done')
        self.assertEqual(len(self.seen), 6)
        self.assertEqual(th.BUILD, {}, 'no build place is still taken')
        r = self.read('sam', 1)
        self.assertEqual(r['state'], 'done')
        self.assertEqual([s['text'] for s in r['steps']], ['Wrote index.html', 'Wrote style.css', 'Changed index.html', 'Showing index.html', 'Your tip helper is ready. Press Open the app.'])
        self.assertEqual(sorted(r['files']), ['index.html', 'style.css'])
        self.assertIn('Tip helper for two', r['files']['index.html'])
        self.assertEqual(r['st'], {'reads': [], 'preview': 'index.html'})
        self.assertEqual([h['do'] for h in r['history']], ['write', 'write', 'run', 'edit', 'preview', 'done'])
        self.assertEqual(r['history'][-1]['result'], 'Finished. The request was: A tip helper')
        self.assertEqual(r['history'][2]['result'], th.MB_NO_RUN)
        self.assertFalse(r['more'])
        # the step after "run" was told that nothing can be run, exactly as the page tells it
        self.assertIn('command: npm install\nexit: 1\n' + th.MB_NO_RUN, self.seen[3]['messages'][1]['content'])
        self.assertIn('FILE index.html', self.seen[1]['messages'][1]['content'])
        # catching up bit by bit: only what is new since the page's place
        r2 = self.read('sam', 1, n=2, f=1)
        self.assertEqual([s['text'] for s in r2['steps']], ['Changed index.html', 'Showing index.html', 'Your tip helper is ready. Press Open the app.'])
        self.assertEqual(sorted(r2['files']), ['index.html', 'style.css'])
        r3 = self.read('sam', 1, n=r['n'], f=r['f'])
        self.assertEqual((r3['steps'], r3['files'], r3['gone']), ([], {}, []))

    def test_nothing_is_run_and_no_project_file_is_written_as_a_file(self):
        self.start('sam', 2)
        self.wait('sam', 2)
        found = []
        for root, _dirs, files in os.walk(th.CFG['dataDir']):
            found += [os.path.join(root, n) for n in files]
        mine = [p for p in found if p.startswith(th.MYBUILD_DIR)]
        self.assertEqual([os.path.basename(p) for p in mine], [jid(2) + '.json'])
        self.assertFalse([p for p in found if p.endswith(('.html', '.css', '.js'))], 'the project exists only inside the data file')
        self.assertEqual(os.stat(mine[0]).st_mode & 0o777, 0o600)
        self.assertEqual(disk(mine[0])['files']['style.css'], 'h1{color:teal}')
        self.assertIn(os.path.join(th.CFG['dataDir'], 'mybuild', 'u-'), mine[0])

    def test_only_its_own_person_can_read_stop_or_remove_it(self):
        self.start('sam', 3)
        self.wait('sam', 3)
        for who in ('alex', '', None, 'SAM', 'sam '):
            for op in (th.op_mybuild_read, th.op_mybuild_stop):
                with self.assertRaises(ValueError) as e:
                    op({'who': who, 'id': jid(3), 'admin': True}, None)
                self.assertEqual(str(e.exception), th.MB_GONE)
        self.assertEqual(th.op_mybuild_done({'who': 'alex', 'id': jid(3), 'admin': True}, None)[0], {'ok': True})
        self.assertEqual(self.read('sam', 3)['state'], 'done', 'somebody else saying "I have it" removes nothing')
        th.MYBUILD.clear()                       # also when it has to come from disk
        with self.assertRaises(ValueError):
            self.read('alex', 3)
        for bad in ('../' + jid(3), jid(3) + '/../x', 'x', '', 'A' * 32, jid(3) + '0'):
            with self.assertRaises(ValueError):
                th.op_mybuild_read({'who': 'sam', 'id': bad}, None)
        self.assertEqual(self.read('sam', 3)['state'], 'done')

    def test_one_job_per_person_and_asking_twice_starts_once(self):
        self.gate.clear()
        self.start('sam', 4)
        self.assertEqual(self.start('sam', 4), {'id': jid(4)}, 'the same id again is the same job')
        self.assertEqual(sum(1 for j in th.MYBUILD.values() if j['who'] == 'sam'), 1)
        with self.assertRaises(ValueError) as e:
            self.start('sam', 5, task='A second app')
        self.assertEqual(str(e.exception), 'You already have an app being built. Wait for it to finish, or open it and press Stop.')
        self.start('alex', 6, task='Another person app')   # another person is not held back
        self.gate.set()
        self.wait('sam', 4)
        self.wait('alex', 6)
        self.start('sam', 5, task='A second app')           # after the first ended, the next may start
        self.wait('sam', 5)

    def test_it_waits_when_both_places_are_taken_and_takes_a_place_for_one_step_only(self):
        th.BUILD['p1'] = {'done': False, 'action': None, 'error': '', 't': time.time(), 'who': 'kim'}
        th.BUILD['p2'] = {'done': False, 'action': None, 'error': '', 't': time.time(), 'who': 'lee'}
        self.start('sam', 7)
        job = self.wait('sam', 7, states=('waiting',))
        time.sleep(0.2)
        self.assertEqual(job['state'], 'waiting')
        self.assertEqual(self.read('sam', 7)['status'], 'Waiting for a free place on the Mac')
        self.assertEqual(self.seen, [], 'the AI was not asked while there was no place')
        self.assertIn({'kind': 'build', 'who': 'sam', 'state': 'waiting', 'left': None}, th.load_jobs(), 'the gauge shows it waiting')
        self.gate.clear()
        del th.BUILD['p1']
        self.wait('sam', 7, states=('working',))
        t0 = time.time()
        while not self.seen and time.time() - t0 < 5:
            time.sleep(0.01)
        mine = [v for v in th.BUILD.values() if v.get('job') == jid(7)]
        self.assertEqual(len(mine), 1)
        self.assertEqual(sum(1 for v in th.BUILD.values() if not v['done']), 2, 'never more than two build steps at once')
        self.assertIn({'kind': 'build', 'who': 'sam', 'state': 'running', 'left': None}, th.load_jobs(), 'the gauge shows the running step as that person\'s build')
        with self.assertRaises(ValueError) as e:   # a step asked by a page is refused as before while both places are taken ...
            th.op_build_start({'who': 'kim'}, json.dumps({'task': 'x', 'project': {'name': 'n', 'files': []}}).encode())
        self.assertIn('busy with other people', str(e.exception))
        self.assertGreater(th.MB_YIELD[0], time.time() - 5, '... and the jobs are told to leave a place free for it')
        th.MB_YIELD[0] = 0.0
        self.gate.set()
        self.assertEqual(self.wait('sam', 7)['state'], 'done')
        self.assertEqual(sorted(th.BUILD), ['p2'], 'the job gave its place back after every step')

    def test_a_page_step_that_was_refused_gets_a_place_left_free(self):
        th.BUILD['p1'] = {'done': False, 'action': None, 'error': '', 't': time.time(), 'who': 'kim'}
        th.MB_YIELD[0] = time.time()             # a page's step was refused a moment ago
        self.start('sam', 8)
        job = self.wait('sam', 8, states=('waiting',))
        time.sleep(0.2)
        self.assertEqual((job['state'], self.seen), ('waiting', []), 'one of the two places stays free for the page that was refused')
        th.MB_YIELD[0] = 0.0
        self.assertEqual(self.wait('sam', 8)['state'], 'done')

    def test_two_waiting_jobs_take_turns(self):
        th.BUILD['p1'] = {'done': False, 'action': None, 'error': '', 't': time.time(), 'who': 'kim'}
        self.gate.clear()
        self.start('sam', 9, task='App one')
        self.start('alex', 10, task='App two')
        self.wait('alex', 10, states=('waiting',))
        self.gate.set()
        self.wait('sam', 9)
        self.wait('alex', 10)
        order = ['one' if 'TASK: App one' in q['messages'][1]['content'] else 'two' for q in self.seen]
        self.assertEqual(order, ['one', 'two'] * 6, 'with one place for two jobs they go in turns')

    def test_stop(self):
        self.gate.clear()
        self.start('sam', 11)
        self.wait('sam', 11, states=('working',))
        self.assertEqual(th.op_mybuild_stop({'who': 'sam', 'id': jid(11)}, None)[0], {'state': 'stopped'})
        self.assertEqual(self.read('sam', 11)['steps'][-1], {'kind': 'ai', 'text': 'Stopped, as you asked.'})
        self.gate.set()
        time.sleep(0.3)
        r = self.read('sam', 11)
        self.assertEqual((r['state'], r['files']), ('stopped', {}), 'the answer that came after Stop was dropped')
        self.assertEqual(th.BUILD, {})
        self.assertEqual(th.op_mybuild_stop({'who': 'sam', 'id': jid(11)}, None)[0], {'state': 'stopped'})
        self.assertEqual(len(self.read('sam', 11)['steps']), 1, 'stopping twice says it once')
        self.start('sam', 12, task='Next app')   # and the person can build again right away
        self.wait('sam', 12)

    def test_a_restart_marks_it_failed_and_keeps_the_files(self):
        self.hold = 2
        self.start('sam', 13, files={'notes.txt': 'kept from before'})
        t0 = time.time()
        while len(self.seen) < 3 and time.time() - t0 < 5:
            time.sleep(0.005)                    # two files are written, the AI is in the middle of step 3 ...
        time.sleep(0.1)
        old = th.MYBUILD.pop(('sam', jid(13)))   # ... and the Mac program goes away: its memory is gone, the data file stays
        th.BUILD.clear()
        on_disk = disk(th.mb_path('sam', jid(13)))
        self.assertIn(on_disk['state'], ('working', 'waiting'))
        r = self.read('sam', 13)
        self.assertEqual(r['state'], 'failed')
        self.assertEqual(r['steps'][-1], {'kind': 'error', 'text': 'The AI computer restarted. Ask again and it carries on with what was already written.'})
        self.assertEqual(sorted(r['files']), ['index.html', 'style.css'], 'what was written before the restart is still there')
        self.assertEqual(disk(th.mb_path('sam', jid(13)))['state'], 'failed')
        self.assertEqual(disk(th.mb_path('sam', jid(13)))['files']['notes.txt'], 'kept from before')
        with th.LOCK:
            th.mb_end(old, 'stopped')
        old['gone'] = True
        self.gate.set()
        self.start('sam', 14, task='Carry on')   # the restarted one does not count as "already building"
        self.wait('sam', 14)

    def test_a_finished_job_survives_a_restart_until_the_page_has_it(self):
        self.start('sam', 15)
        self.wait('sam', 15)
        th.MYBUILD.clear()
        r = self.read('sam', 15)
        self.assertEqual((r['state'], sorted(r['files'])), ('done', ['index.html', 'style.css']))
        self.assertGreaterEqual(th.MB_KEEP, 24 * 3600)
        th.mb_sweep()
        self.assertTrue(os.path.isfile(th.mb_path('sam', jid(15))))
        self.assertEqual(th.op_mybuild_done({'who': 'sam', 'id': jid(15)}, None)[0], {'ok': True})
        self.assertFalse(os.path.exists(th.mb_path('sam', jid(15))))
        with self.assertRaises(ValueError):
            self.read('sam', 15)
        self.assertEqual(th.op_mybuild_done({'who': 'sam', 'id': jid(15)}, None)[0], {'ok': True}, 'saying it twice is fine')

    def test_old_ones_are_swept_and_a_running_one_is_not_removed(self):
        self.start('sam', 16)
        self.wait('sam', 16)
        p = th.mb_path('sam', jid(16))
        os.utime(p, (time.time() - th.MB_KEEP - 60,) * 2)
        self.gate.clear()
        self.start('sam', 17, task='Still going')            # starting sweeps
        self.assertFalse(os.path.exists(p), 'older than the keeping time: gone')
        self.assertEqual(th.op_mybuild_done({'who': 'sam', 'id': jid(17)}, None)[0], {'ok': False}, 'a job that is still going is not removed')
        os.utime(th.mb_path('sam', jid(17)), (time.time() - th.MB_KEEP - 60,) * 2)
        th.mb_sweep()
        self.assertTrue(os.path.isfile(th.mb_path('sam', jid(17))))
        self.gate.set()
        self.wait('sam', 17)

    def test_a_deleted_account_takes_its_builds_along(self):
        self.start('sam', 18)
        self.wait('sam', 18)
        self.start('alex', 19, task='Stays')
        self.wait('alex', 19)
        self.assertEqual(th.mb_forget({'sam'}, time.time() * 1000 + 1000), '')
        self.assertFalse(os.path.exists(th.mb_user_dir('sam')))
        with self.assertRaises(ValueError):
            self.read('sam', 18)
        self.assertEqual(self.read('alex', 19)['state'], 'done')


class Ends(Base):
    def test_a_question_ends_the_job_as_asking(self):
        self.start('sam', 20, plan=[{'do': 'ask_user', 'say': 'A question', 'answer': 'Which colours do you want?'}])
        r = self.read('sam', 20) if self.wait('sam', 20) else None
        self.assertEqual((r['state'], r['steps']), ('asking', [{'kind': 'ask', 'text': 'Which colours do you want?'}]))
        self.assertEqual(r['history'][-1]['result'], 'Asked the person and waiting for the answer')

    def test_six_wrong_steps_in_a_row_end_it(self):
        self.start('sam', 21, plan=[{'do': 'edit', 'path': 'none.js', 'find': 'a', 'replace': 'b', 'say': 'x'}] * 9)
        r = self.read('sam', 21) if self.wait('sam', 21) else None
        self.assertEqual((r['state'], len(self.seen)), ('failed', 6))
        self.assertEqual(r['steps'], [{'kind': 'error', 'text': 'The AI could not get this right after several tries. Ask again in different words.'}])

    def test_forty_steps_and_no_more(self):
        self.start('sam', 22, plan=[{'do': 'write', 'path': 'f%d.txt' % (i % 3), 'content': 'v%d' % i, 'say': 'x'} for i in range(60)])
        r = self.read('sam', 22) if self.wait('sam', 22) else None
        self.assertEqual((r['state'], len(self.seen), len(r['steps'])), ('failed', 40, 41))
        self.assertEqual(r['steps'][-1]['text'], 'I stopped after 40 steps without finishing. You can ask me to carry on.')
        self.assertEqual(len(r['history']), 30)
        self.assertEqual(r['files'], {'f0.txt': 'v39', 'f1.txt': 'v37', 'f2.txt': 'v38'})

    def test_the_time_cap(self):
        old, th.MB_WORK_CAP = th.MB_WORK_CAP, -1
        try:
            self.start('sam', 23, plan=[{'do': 'write', 'path': 'a.txt', 'content': 'x', 'say': 'x'}] * 5)
            r = self.read('sam', 23) if self.wait('sam', 23) else None
        finally:
            th.MB_WORK_CAP = old
        self.assertEqual((r['state'], r['steps'][-1]['text']), ('failed', 'I stopped after 45 minutes of work without finishing. You can ask me to carry on.'))

    def test_the_AI_failing_ends_it_with_plain_words_and_keeps_the_files(self):
        self.start('sam', 24, plan=[{'do': 'write', 'path': 'a.txt', 'content': 'kept', 'say': 'x'}, OSError('no answer'), OSError('no answer')])
        r = self.read('sam', 24) if self.wait('sam', 24) else None
        self.assertEqual((r['state'], r['files']), ('failed', {'a.txt': 'kept'}))
        self.assertTrue(r['steps'][-1]['text'].startswith('The AI on the Mac could not decide the next step: '))
        self.assertEqual(th.BUILD, {})

    def test_deleted_files_and_big_answers_come_in_pieces(self):
        big = 'x' * 280000
        self.start('sam', 25, files={'old.txt': 'old'}, plan=[{'do': 'write', 'path': 'a.js', 'content': big, 'say': 'x'}, {'do': 'write', 'path': 'b.js', 'content': big, 'say': 'x'},
                                                                 {'do': 'delete', 'path': 'old.txt', 'say': 'x'}, {'do': 'done', 'answer': 'Ready.'}])
        self.wait('sam', 25)
        r = self.read('sam', 25)
        self.assertEqual((sorted(r['files']), r['gone'], r['more'], r['f']), (['a.js'], [], True, 1))
        r = self.read('sam', 25, n=r['n'], f=r['f'])
        self.assertEqual((sorted(r['files']), r['gone'], r['more'], r['f']), (['b.js'], ['old.txt'], False, 3))


class Caps(Base):
    def bad(self, words, **kw):
        with self.assertRaises(ValueError) as e:
            self.start('sam', 30, **kw)
        self.assertIn(words, str(e.exception))
        self.assertEqual((th.MYBUILD, self.seen), ({}, []))

    def test_the_same_caps_as_the_page(self):
        self.assertEqual((th.MB_MAX_FILE, th.MB_MAX_PROJECT, th.MB_MAX_FILES, th.MB_MAX_STEPS), (400000, 1500000, 200, 40))
        self.bad('too big (over 400,000 letters)', files={'a.js': 'x' * 400001})
        self.bad('too big (over 1,500,000 letters)', files={'f%d.js' % i: 'x' * 400000 for i in range(4)})
        self.bad('too many files', files={'f%d.txt' % i: 'x' for i in range(201)})
        for p in ('../x.html', '/etc/passwd', 'C:/x.html', '.env', 'run.sh', 'a/../b.html', 'a//b.html', ' a.html'):
            self.bad('That file name is not allowed here', files={p: 'x'})
        self.bad('too big', files={'a.txt': 5})
        self.bad('Say what you want built', task='   ')
        self.bad('under 4,000 letters', task='x' * 4001)
        with self.assertRaises(ValueError):
            th.op_mybuild_start({'who': 'sam', 'id': jid(30)}, b'not json')
        with self.assertRaises(ValueError):
            th.op_mybuild_start({'who': '', 'id': jid(30)}, b'{}')
        with self.assertRaises(ValueError):
            th.op_mybuild_start({'who': 'sam', 'id': 'short'}, json.dumps({'task': 'x', 'project': {'name': 'n', 'files': {}}}).encode())

    def test_a_job_cannot_grow_past_the_caps(self):
        self.start('sam', 31, files={'f%d.txt' % i: 'x' for i in range(200)},
                   plan=[{'do': 'write', 'path': 'one-more.txt', 'content': 'x', 'say': 'x'}, {'do': 'write', 'path': 'tool.sh', 'content': 'echo hi', 'say': 'x'},
                         {'do': 'write', 'path': '.env', 'content': 'x', 'say': 'x'}, {'do': 'write', 'path': 'f1.txt', 'content': 'fine', 'say': 'x'}, {'do': 'done', 'answer': 'ok'}])
        job = self.wait('sam', 31)
        self.assertEqual((job['state'], len(job['files']), job['files']['f1.txt']), ('done', 200, 'fine'))
        self.assertFalse([p for p in job['files'] if not p.endswith('.txt')])
        self.assertIn('already has 200 files', job['history'][0]['result'])
        self.assertIn('That file name is not allowed here', job['history'][1]['result'])
        files = {'a.js': 'x' * 400000, 'b.js': 'x' * 400000, 'c.js': 'x' * 400000, 'd.js': 'x' * 290000}
        self.start('sam', 32, task='A big one', files=files, plan=[{'do': 'write', 'path': 'e.js', 'content': 'y' * 20000, 'say': 'x'}, {'do': 'done', 'answer': 'ok'}])
        job = self.wait('sam', 32)
        self.assertEqual(sorted(job['files']), ['a.js', 'b.js', 'c.js', 'd.js'])
        self.assertIn('The project would be too big (over 1,500,000 letters)', job['history'][0]['result'])
        self.assertTrue(th.mb_apply({}, {}, {'do': 'write', 'path': 'a.js', 'content': 'x' * 400001})['failed'])


if __name__ == '__main__':
    unittest.main()
