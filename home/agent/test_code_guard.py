"""Code mode's two extra locks (Dec 30 2026, owner said "do both"):
1. The owner's protected code (the Delete button on Payments by Type, its switch and the Master key) cannot be changed by the AI's tools.
2. The changed code that runs for tests and pictures gets a cut-down environment, and on a Mac runs inside the Mac's own sandbox.
Run:  python3 home/agent/test_code_guard.py      (the sandbox part runs only on a Mac). Everything here is made up."""
import os, subprocess, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import code_agent as ca

APP = '\n'.join(['function a() { return 1; }', "  const payDeleteOn = () => !!S.flags.payDelete;", 'function b() { return 2; }', "async function mHotelSave() { await askMasterKey(); }", 'function c() { return 3; }']) + '\n'


def sh(args, cwd):
    subprocess.run(args, cwd=cwd, check=True, capture_output=True)


class Protected(unittest.TestCase):
    def setUp(self):
        self.d = os.path.realpath(tempfile.mkdtemp())
        for p, s in (('hotel/app/app.js', APP), ('hotel/app/paylist.js', '// DELETE button\nfunction payDel() {}\n'), ('hotel/test/delete.test.mjs', '// test\n'), ('hotel/app/other.js', 'let x = 1;\n'),
                     ('cloud/src/hotel-rulesrun.js', "function masterGate(c) {}\nfunction free() { return 1; }\n")):
            os.makedirs(os.path.dirname(os.path.join(self.d, p)), exist_ok=True)
            with open(os.path.join(self.d, p), 'w') as f:
                f.write(s)
        sh(['git', 'init', '-q'], self.d); sh(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'add', '-A'], self.d)
        sh(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start'], self.d)
        self.t = ca.Tools(self.d, 'hotel', lambda s: None)

    def read(self, p):
        with open(os.path.join(self.d, p)) as f:
            return f.read()

    def test_whole_protected_files_cannot_be_changed(self):
        for p in ca.PROTECTED_FILES:   # (the test file is also outside what the Hotel Desk project may edit: refused either way)
            with self.assertRaisesRegex(ValueError, 'protected code|only change files under'):
                self.t.replace_text(p, '//', '/* x */')
            with self.assertRaisesRegex(ValueError, 'protected code|only change files under'):
                self.t.write_file(p, 'gone')
        with self.assertRaisesRegex(ValueError, 'protected code'):
            self.t.replace_text('hotel/app/paylist.js', '//', '/* x */')
        self.assertEqual(self.read('hotel/app/paylist.js'), '// DELETE button\nfunction payDel() {}\n')

    def test_protected_lines_inside_other_files(self):
        for old, new in (("!!S.flags.payDelete", "true"), ("await askMasterKey(); ", ""), ("function b() { return 2; }\nasync function mHotelSave() { await askMasterKey(); }", "function b() { return 2; }"),
                         ("function c() { return 3; }", "function c() { return 3; }\nconst payDeleteOn2 = () => true; // payDelete")):
            with self.assertRaisesRegex(ValueError, 'protected code'):
                self.t.replace_text('hotel/app/app.js', old, new)
        with self.assertRaisesRegex(ValueError, 'cannot be rewritten whole'):
            self.t.write_file('hotel/app/app.js', APP.replace('payDelete', 'x'))
        with self.assertRaisesRegex(ValueError, 'protected code'):
            self.t.replace_text('cloud/src/hotel-rulesrun.js', 'function masterGate(c) {}', 'function masterGate(c) { return true; }')
        self.assertEqual(self.read('hotel/app/app.js'), APP)

    def test_the_rest_of_those_files_can_still_change(self):
        self.t.replace_text('hotel/app/app.js', 'function b() { return 2; }', 'function b() { return 22; }')
        self.t.replace_text('cloud/src/hotel-rulesrun.js', 'function free() { return 1; }', 'function free() { return 5; }')
        self.t.write_file('hotel/app/other.js', 'let x = 2;\n'); self.t.write_file('hotel/app/new.js', 'let y = 1;\n')
        self.assertIn('return 22', self.read('hotel/app/app.js'))
        self.assertEqual(ca.protected_broken(self.d, 'HEAD'), [])

    def test_second_lock_sees_a_change_made_another_way(self):
        with open(os.path.join(self.d, 'hotel/app/paylist.js'), 'a') as f:
            f.write('// changed\n')
        with open(os.path.join(self.d, 'hotel/app/app.js'), 'w') as f:
            f.write(APP.replace('!!S.flags.payDelete', 'true'))
        self.assertEqual(sorted(ca.protected_broken(self.d, 'HEAD')), ['hotel/app/app.js', 'hotel/app/paylist.js'])

    def test_the_real_files_still_hold_the_protected_words(self):   # if someone renames the protected code, this list must follow
        root = os.path.join(os.path.dirname(__file__), '..', '..')
        for p in ca.PROTECTED_FILES + ca.PROTECTED_IN:
            self.assertTrue(os.path.isfile(os.path.join(root, p)), p)
        for p in ca.PROTECTED_IN:
            with open(os.path.join(root, p), encoding='utf-8') as f:
                self.assertTrue(ca.protected_lines(f.read()), p + ' has no protected line')


class Environment(unittest.TestCase):
    def test_only_what_is_needed(self):
        os.environ['MADE_UP_TOKEN'] = 'not-a-real-key'; os.environ['GH_TOKEN_SAMPLE'] = 'not-a-real-key'
        try:
            e = ca.safe_env({'npm': '/tmp/npm'}, '/opt/sample/bin/node')
        finally:
            del os.environ['MADE_UP_TOKEN']; del os.environ['GH_TOKEN_SAMPLE']
        self.assertNotIn('MADE_UP_TOKEN', e); self.assertNotIn('GH_TOKEN_SAMPLE', e)
        self.assertTrue(e['PATH'].startswith('/opt/sample/bin')); self.assertEqual(e['NODE_PATH'], '/tmp/npm'); self.assertEqual(e['GIT_CONFIG_GLOBAL'], os.devnull)

    def test_profile_and_fallback(self):
        p = ca.box_profile({'dataDir': '/tmp/sample-data'}, ('/tmp/sample-out',))
        self.assertIn('sample-data', p); self.assertIn('Keychains', p); self.assertIn('config.json', p); self.assertIn('(deny network-outbound)', p); self.assertIn('sample-out', p)
        self.assertEqual(ca.boxed(['a', 'b'], {'sandbox': False}), ['a', 'b'])
        if sys.platform != 'darwin':
            self.assertEqual(ca.boxed(['a', 'b'], {}), ['a', 'b'])
        r = ca.run_quiet([sys.executable, '-c', 'import time; time.sleep(5)'], capture_output=True, text=True, timeout=1)
        self.assertEqual(r.returncode, 124)


@unittest.skipUnless(sys.platform == 'darwin', 'the sandbox is a Mac thing')
class Sandbox(unittest.TestCase):
    def setUp(self):
        self.d = os.path.realpath(tempfile.mkdtemp()); self.data = os.path.join(self.d, 'data'); self.out = os.path.join(self.data, 'jobs', 'j1', 'pictures'); os.makedirs(self.out)
        with open(os.path.join(self.data, 'other.json'), 'w') as f:
            f.write('private')
        with open(os.path.join(self.d, 'ok.txt'), 'w') as f:
            f.write('fine')
        self.c = {'dataDir': self.data}

    def run_py(self, code):
        return subprocess.run(ca.boxed([sys.executable, '-c', code], self.c, (self.out,)), capture_output=True, text=True, timeout=60)

    def test_the_sandbox_is_used_on_this_mac(self):
        self.assertEqual(ca.boxed(['x'], self.c)[0], '/usr/bin/sandbox-exec')

    def test_files(self):
        self.assertEqual(self.run_py("print(open(%r).read())" % os.path.join(self.d, 'ok.txt')).stdout.strip(), 'fine')
        self.assertNotEqual(self.run_py("print(open(%r).read())" % os.path.join(self.data, 'other.json')).returncode, 0, 'another job could be read')
        self.assertEqual(self.run_py("open(%r, 'w').write('pic'); print('ok')" % os.path.join(self.out, '1.png')).stdout.strip(), 'ok')

    def test_network(self):
        local = "import socket,threading\ns=socket.socket(); s.bind(('127.0.0.1',0)); s.listen(1); p=s.getsockname()[1]\nthreading.Thread(target=lambda: s.accept(), daemon=True).start()\nc=socket.create_connection(('127.0.0.1',p),timeout=5); print('local ok')"
        self.assertIn('local ok', self.run_py(local).stdout)
        far = "import socket\ntry:\n    socket.create_connection(('1.1.1.1',443),timeout=6); print('REACHED')\nexcept Exception as e:\n    print('blocked')"
        self.assertIn('blocked', self.run_py(far).stdout)


if __name__ == '__main__':
    unittest.main(verbosity=1)
