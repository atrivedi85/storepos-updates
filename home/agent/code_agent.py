"""TrivediAI Code mode (Dec 16 2026): the site owner asks for a change to one of his projects in the website chat and the AI on
this Mac makes it in its own copy of the code, on its own branch.

Safety, by design:
- The AI never runs commands. It only has these tools: list a folder, search, read a file, replace text in a file, write a file,
  run the project's safety tests, and say it is done. It can read the whole project but only change files inside the project
  that was picked, and never .git, .github (publishing), keys or secrets.
- Nothing goes live by itself: the change waits on its branch until the owner presses "Make it live" on the website. Only then is
  it pushed to main, where GitHub runs its own safety tests before publishing.
- Every change is labelled: author "TrivediAI Mac", commit message starting "Mac AI:", and a HANDOFF.md log line.
"""
import json, os, re, shutil, subprocess, sys, time, urllib.request

PROJECTS = {
    'website': {'home': '/', 'name': 'Website pages (home, account, download)', 'edit': ['cloud/site/'], 'look': ['cloud/site/index.html', 'cloud/site/site.css', 'cloud/site/account.html'], 'tests': ['cloud']},
    'hotel': {'home': '/hotel/', 'name': 'Hotel Desk', 'edit': ['hotel/app/', 'cloud/src/hotel'], 'look': ['hotel/HANDOFF.md', 'hotel/README.md'], 'tests': ['hotel', 'cloud'],
              'rules': 'How charges work: everything posted to a bill is a posting code in each hotel\'s settings (config.codes: code, name, type ROOM / MISC / payment types, '
                       'tax = the tax codes it gets). The owner\'s own fees (early check-in, late check-out, cleaning ...) are usually codes he added in Setup > Posting Codes, '
                       'so searching the code for their name finds nothing. The starting list is in cloud/src/hotel-core.js (const codes = [C(...)]). Taxes are added in '
                       'postCharge() and preTax() in cloud/src/hotel-core.js. To change every hotel\'s settings once, copy addDepositCode() / earlyCheckinNoTax() '
                       '(run from the same place, kept in kv so it runs once). Tests for charges: hotel/test/charge.test.mjs.'},
    'books': {'home': '/books/', 'name': 'Ledger Desk', 'edit': ['ledger/', 'cloud/src/ledger.js'], 'look': ['ledger/README.md'], 'tests': ['cloud']},
    'office': {'home': '/office/', 'name': 'Back Office', 'edit': ['cloud/site/office/', 'cloud/src/office.js'], 'look': ['cloud/site/office/'], 'tests': ['cloud']},
    'math': {'home': '/math/', 'name': 'Kids Math', 'edit': ['cloud/site/math/', 'cloud/src/math.js'], 'look': ['cloud/site/math/'], 'tests': ['cloud']},
    'ai': {'home': '/ai/', 'name': 'TrivediAI page', 'edit': ['cloud/site/ai/', 'cloud/src/ai.js'], 'look': ['cloud/site/ai/'], 'tests': ['cloud']},
    'pdf': {'name': 'PdfStudio', 'edit': ['pdfstudio/'], 'look': ['pdfstudio/README.md', 'pdfstudio/HANDOFF.md'], 'tests': []},
    'draft': {'name': 'DraftStudio', 'edit': ['draftstudio/'], 'look': ['draftstudio/README.md'], 'tests': []},
    'shop': {'home': '/shop/', 'name': 'Shop Schedule & Bonus', 'edit': ['shopbonus/'], 'look': ['shopbonus/'], 'tests': []},
    'pos': {'home': '/pos/', 'name': 'Store POS', 'edit': ['source/app/'], 'look': ['source/README.md'], 'tests': [],
            'note': 'Store POS registers only get a change after a new update file is built (README step 3). The Mac AI does not do that step; ask Claude to finish it.'},
    # A project in its own GitHub repository (owner, Dec 16 2026: "add the IPTV app to the project as well")
    'iptv': {'name': "MD's IPTV (TV and phone app)", 'repo': 'https://github.com/atrivedi85/mds-iptv.git', 'edit': ['app/src/', 'docs/'], 'look': ['HANDOVER.md', 'HANDOFF.md', 'app/src/main/java/'], 'tests': [],
             'note': "TVs and phones get this only after a new app build: raise versionCode/versionName and run the \"Build MD's IPTV\" workflow with publish ticked. Ask Claude to do that step.",
             'rules': "This is MD's IPTV, an Android / Fire TV / Google TV app in Kotlin. Its hard rules: never send or read a device ID (only the entered MAC cookie and the fixed MAG250 user-agent go to the provider); never show the saved portal address or MAC anywhere; if the Terms of Use text changes, raise LEGAL_VERSION; the app name stays \"MD's IPTV\" and the app ID com.md.iptv. Never touch signing keys or passwords."},
}


def repo_dir(c, project):
    """The Mac's own copy of the project's repository: storepos-updates for most projects, its own folder for the rest."""
    p = PROJECTS.get(project) or {}
    return os.path.join(c['dir'], 'repo-' + project) if p.get('repo') else c['main']


def base_branch(main):
    r = subprocess.run(['git', 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], cwd=main, capture_output=True, text=True)
    return (r.stdout.strip() or 'origin/main').split('/', 1)[1]
BLOCK = re.compile(r'(^|/)(\.git|\.github|node_modules|keys)(/|$)|\.(pem|key|keystore|jks|p8|p12)$|(^|/)\.env|secret|(^|/)(CLAUDE|AGENTS)\.md$', re.I)
# The owner's master switches (CLAUDE.md "Protected code", owner's rule of Dec 20 2026): no AI changes this code. Enforced here since Dec 30 2026
# (the AI may not read CLAUDE.md, so it could not know the rule). Two whole files, and in four more files every line that names one of the words.
PROTECTED_FILES = ('hotel/app/paylist.js', 'hotel/test/delete.test.mjs')
PROTECTED_IN = ('cloud/src/hotel-dir.js', 'cloud/src/hotel-core.js', 'cloud/src/hotel-rulesrun.js', 'hotel/app/app.js')
PROTECTED_WORDS = ('payDelete', 'mkSet', 'mkOk', '/master/key', 'master/hotelSave', 'masterGate', 'masterFlags', 'deleteStay', 'mh_paydel', 'payDeleteOn', 'mKeyBox', 'askMasterKey', 'mHotelSave')
PROTECTED_MSG = ("That is the owner's protected code (the Delete button on Payments by Type, its switch and the Master key). No AI may change it. "
                 "Leave it exactly as it is. If his request cannot be done without it, stop and say so in the summary.")


def protected_lines(text):
    """The lines of a file that belong to the protected code, in order."""
    return [l for l in str(text or '').split('\n') if any(w in l for w in PROTECTED_WORDS)]


def protected_broken(wt, base):
    """After the work: the names of protected files that differ from `base` (a commit). Empty list = nothing protected was touched."""
    bad = []
    for r in PROTECTED_FILES + PROTECTED_IN:
        full = os.path.join(wt, r)
        old = subprocess.run(['git', 'show', base + ':' + r], cwd=wt, capture_output=True, text=True)
        if old.returncode != 0:          # not in this project's repository: nothing to compare
            continue
        new = ''
        if os.path.isfile(full):
            with open(full, encoding='utf-8', errors='replace') as fh:
                new = fh.read()
        if (new != old.stdout) if r in PROTECTED_FILES else (protected_lines(new) != protected_lines(old.stdout)):
            bad.append(r)
    return bad


def safe_env(c, node=''):
    """Dec 30 2026: the tests and the pictures RUN the changed code on this Mac. Give it only what it needs to run: nothing else from the Mac's
    own settings (keys, tokens, sign-ins that programs keep in their environment) reaches it."""
    keep = ('HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'PLAYWRIGHT_BROWSERS_PATH')
    env = {k: os.environ[k] for k in keep if os.environ.get(k)}
    paths = ([os.path.dirname(node)] if node else []) + ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
    env['PATH'] = os.pathsep.join(dict.fromkeys(p for p in paths if p))
    env['NODE_PATH'] = c['npm']
    env['GIT_TERMINAL_PROMPT'] = '0'
    env['GIT_CONFIG_NOSYSTEM'] = '1'
    env['GIT_CONFIG_GLOBAL'] = os.devnull          # no saved GitHub sign-in helper for anything the changed code starts
    return env


def box_profile(c, allow=()):
    """The rules for the Mac's own sandbox (sandbox-exec): the changed code may not read Trivedi Home's settings and other people's jobs, the
    Mac's keychains or sign-in files, and may talk only to this Mac itself (the test website runs here), not to the internet."""
    home = os.path.expanduser('~')
    q = lambda p: '"' + os.path.realpath(p).replace('\\', '\\\\').replace('"', '\\"') + '"'
    deny_dirs = [c.get('dataDir') or os.path.join(home, 'TrivediHome', 'data'), os.path.join(home, 'Library', 'Keychains'), os.path.join(home, '.ssh'), os.path.join(home, '.aws'),
                 os.path.join(home, '.config', 'gh'), os.path.join(home, '.gnupg'), os.path.join(home, 'Library', 'Application Support', 'Google', 'Chrome'), os.path.join(home, 'Library', 'Cookies')]
    deny_files = [os.path.join(home, 'TrivediHome', 'config.json'), os.path.join(home, '.git-credentials'), os.path.join(home, '.netrc'), os.path.join(home, '.npmrc')]
    lines = ['(version 1)', '(allow default)',
             '(deny file-read* file-write* ' + ' '.join('(subpath %s)' % q(d) for d in deny_dirs) + ' ' + ' '.join('(literal %s)' % q(f) for f in deny_files) + ')']
    if allow:
        lines.append('(allow file-read* file-write* ' + ' '.join('(subpath %s)' % q(a) for a in allow) + ')')     # this job's own picture folder
    lines += ['(deny network-outbound)', '(allow network-outbound (remote ip "localhost:*") (remote unix-socket))', '(allow network-inbound (local ip "localhost:*"))']
    return '\n'.join(lines)


def boxed(cmd, c, allow=()):
    """cmd, run inside the Mac's sandbox when this Mac has it and it works here; otherwise cmd as it is. ("sandbox": false in the code settings turns it off.)"""
    sb = '/usr/bin/sandbox-exec'
    if sys.platform != 'darwin' or c.get('sandbox') is False or not os.path.isfile(sb):
        return list(cmd)
    prof = box_profile(c, allow)
    try:
        if subprocess.run([sb, '-p', prof, '/usr/bin/true'], capture_output=True, timeout=20).returncode != 0:
            return list(cmd)
    except Exception:
        return list(cmd)
    return [sb, '-p', prof] + list(cmd)


def run_quiet(cmd, **kw):
    """subprocess.run that gives a failed result when the command takes too long (a program can hang inside the sandbox)."""
    try:
        return subprocess.run(cmd, **kw)
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(cmd, 124, '', 'It took too long.')


SKIP_DIRS = {'.git', 'node_modules', 'public', '.gradle', 'build', 'dist', 'Pods', 'DerivedData'}
BIG = 400_000                                    # files bigger than this are read in parts only


def cfg_of(CFG):
    c = dict(CFG.get('code') or {})
    root = os.path.expanduser(c.get('dir') or '~/TrivediHome/code')
    c.setdefault('repo', 'https://github.com/atrivedi85/storepos-updates.git')
    c.update(dir=root, main=os.path.join(root, 'repo'), work=os.path.join(root, 'work'), npm=c.get('npm') or os.path.join(root, 'npm-tools', 'node_modules'))
    c.setdefault('dataDir', os.path.expanduser(CFG.get('dataDir') or '~/TrivediHome/data'))   # other people's jobs live here: the sandbox keeps the changed code out of it
    c.setdefault('model', 'qwen3-coder-next')
    c.setdefault('maxSteps', 70)
    c.setdefault('maxMinutes', 30)
    c.setdefault('ctx', 65536)
    c.setdefault('vision', 'qwen3-vl:30b')   # reads the owner's screenshots (Dec 16 2026)
    return c


def find_node():
    for p in (shutil.which('node'), '/opt/homebrew/bin/node', '/usr/local/bin/node', os.path.expanduser('~/TrivediHome/node/bin/node')):
        if p and os.path.isfile(p):
            return p
    return ''


def git(args, cwd, timeout=300, check=True):
    p = subprocess.run(['git'] + args, cwd=cwd, capture_output=True, text=True, timeout=timeout,
                       env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})
    if check and p.returncode != 0:
        raise RuntimeError('git ' + args[0] + ' failed: ' + (p.stderr or p.stdout).strip()[-400:])
    return p.stdout


def ready(CFG, models):
    c = cfg_of(CFG)
    if not os.path.isdir(os.path.join(c['main'], '.git')):
        return {'ready': False, 'why': 'The code copy is not on the Mac yet (run file 17).'}
    m = pick_model(c, models)
    if not m:
        return {'ready': False, 'why': 'The coding model (' + c['model'] + ') is not installed in Ollama.'}
    v = next((x['name'] for x in (models or []) if x['name'] == c['vision'] or x['name'].split(':')[0] == c['vision']), '') if ':' not in c['vision'] else next((x['name'] for x in (models or []) if x['name'] == c['vision']), '')
    return {'ready': True, 'why': '', 'model': m, 'tests': bool(find_node()), 'vision': v, 'projects': [{'id': k, 'name': v2['name']} for k, v2 in PROJECTS.items()]}


def pick_model(c, models):
    names = [m['name'] for m in (models or [])]
    want = c['model']
    return next((n for n in names if n == want or n.split(':')[0] == want), '')


# ---------- the tools the AI may use (all inside the job's own copy) ----------
class Tools:
    def __init__(self, root, project, note):
        self.root, self.p, self.note = os.path.realpath(root), PROJECTS[project], note
        self.changed = set()
        self.tests_ok = None

    def path(self, rel, write=False):
        rel = str(rel or '').strip().lstrip('/').replace('\\', '/')
        full = os.path.realpath(os.path.join(self.root, rel))
        if full != self.root and not full.startswith(self.root + os.sep):
            raise ValueError('That path is outside the project.')
        r = os.path.relpath(full, self.root).replace(os.sep, '/')
        if BLOCK.search(r):
            raise ValueError('That file is off limits.')
        if write and not any(r == e.rstrip('/') or r.startswith(e) for e in self.p['edit']):
            raise ValueError('You may only change files under: ' + ', '.join(self.p['edit']))
        return full, r

    def list_files(self, folder='.'):
        full, r = self.path(folder)
        if not os.path.isdir(full):
            raise ValueError('No such folder: ' + r)
        out = []
        for n in sorted(os.listdir(full)):
            if n in SKIP_DIRS or n.startswith('.') or n.endswith('.png'):
                continue
            f = os.path.join(full, n)
            out.append(n + '/' if os.path.isdir(f) else '%s  (%d lines)' % (n, _lines(f)))
        return '\n'.join(out[:300]) or '(empty)'

    def search(self, text, folder='.'):
        full, r = self.path(folder)
        text = str(text or '')
        if len(text) < 2:
            raise ValueError('Search for at least 2 letters.')
        low, hits = text.lower(), []
        # Dec 20 2026: the model searched with patterns (postCharge\\(r, early.*fee, a|b) and got "Not found" for code that was there.
        rx = None
        if re.search(r'[\\.*+?|()\[\]{}^$]', text):
            try:
                rx = re.compile(text, re.I)
            except re.error:
                rx = None
        hit = (lambda line: rx.search(line) is not None) if rx else (lambda line: low in line.lower())
        walk = [(os.path.dirname(full), [], [os.path.basename(full)])] if os.path.isfile(full) else os.walk(full)   # a file given as the folder
        for dp, dn, fn in walk:
            dn[:] = [d for d in dn if d not in SKIP_DIRS and not d.startswith('.')]
            for n in fn:
                if not n.endswith(('.js', '.mjs', '.html', '.css', '.json', '.md', '.py', '.sh', '.toml', '.txt', '.kt', '.swift', '.sql')):
                    continue
                f = os.path.join(dp, n)
                rel = os.path.relpath(f, self.root).replace(os.sep, '/')
                if BLOCK.search(rel):
                    continue
                try:
                    with open(f, encoding='utf-8', errors='replace') as fh:
                        for i, line in enumerate(fh, 1):
                            if hit(line):
                                hits.append('%s:%d: %s' % (rel, i, line.strip()[:200]))
                                if len(hits) >= 60:
                                    return '\n'.join(hits) + '\n(more results not shown; search for something more exact)'
                except OSError:
                    pass
        return '\n'.join(hits) or 'Not found.'

    def read_file(self, path, start_line=None, end_line=None, offset=None, limit=None, start=None, end=None, line=None, lines=None):
        # Dec 20 2026: the model asked for {"offset": "575.0", "end_line": 700}; offset was dropped, so it got lines 1-400 thirty times.
        num = lambda v: int(float(v)) if v not in (None, '') else None
        start_line = num(start_line) or num(offset) or num(start) or num(line) or 1
        end_line = num(end_line) or num(end) or ((start_line + num(limit or lines) - 1) if num(limit or lines) else None)
        full, r = self.path(path)
        if not os.path.isfile(full):
            raise ValueError('No such file: ' + r)
        self.note('Reading ' + r)
        with open(full, encoding='utf-8', errors='replace') as fh:
            lines = fh.read().split('\n')
        a = max(1, int(start_line or 1))
        b = min(len(lines), int(end_line or a + 299), a + 399)
        body = '\n'.join('%d| %s' % (i, lines[i - 1]) for i in range(a, b + 1))
        more = '' if b >= len(lines) else '\n(file has %d lines; read more with start_line=%d)' % (len(lines), b + 1)
        return r + ' lines %d-%d:\n' % (a, b) + body + more

    def replace_text(self, path, old, new):
        full, r = self.path(path, write=True)
        if r in PROTECTED_FILES:
            raise ValueError(PROTECTED_MSG)
        with open(full, encoding='utf-8') as fh:
            s = fh.read()
        old, new = str(old or ''), str(new if new is not None else '')
        if r in PROTECTED_IN and old and (any(w in old for w in PROTECTED_WORDS) or protected_lines(s.replace(old, new, 1)) != protected_lines(s)):
            raise ValueError(PROTECTED_MSG + ' (Your text included or added a protected line: pick a smaller piece of text that does not.)')
        if not old:
            raise ValueError('old must not be empty.')
        n = s.count(old)
        if n != 1:
            raise ValueError('The old text was found %d times in %s; it must be found exactly once. Copy it exactly (no line numbers) and include more lines around it.' % (n, r))
        with open(full, 'w', encoding='utf-8') as fh:
            fh.write(s.replace(old, new, 1))
        self.changed.add(r)
        self.note('Changed ' + r)
        return 'Done. ' + r + ' changed.'

    def write_file(self, path, content):
        full, r = self.path(path, write=True)
        if r in PROTECTED_FILES or r in PROTECTED_IN:
            raise ValueError(PROTECTED_MSG + (' This file holds some of it, so it cannot be rewritten whole: change other parts of it with replace_text.' if r in PROTECTED_IN else ''))
        if os.path.isfile(full) and os.path.getsize(full) > 4000 and len(str(content or '')) < os.path.getsize(full) * 0.5:
            raise ValueError('That would throw away most of ' + r + '. Use replace_text to change part of an existing file.')
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, 'w', encoding='utf-8') as fh:
            fh.write(str(content or ''))
        self.changed.add(r)
        self.note('Wrote ' + r)
        return 'Done. ' + r + ' written.'

    def run_tests(self):
        self.note('Running the safety tests')
        ok, text = run_tests(self.root, self.p, self._c)
        self.tests_ok = ok
        return text


TOOLS = [
    ('list_files', 'List a folder of the project (relative path, "." is the top).', {'folder': 'string'}, []),
    ('search', 'Find text in the project files. Returns file:line: text.', {'text': 'string', 'folder': 'string'}, ['text']),
    ('read_file', 'Read a file with line numbers, up to 400 lines at a time.', {'path': 'string', 'start_line': 'integer', 'end_line': 'integer'}, ['path']),
    ('replace_text', 'Change a file: replace old (copied exactly from the file, without line numbers, found exactly once) with new.', {'path': 'string', 'old': 'string', 'new': 'string'}, ['path', 'old', 'new']),
    ('write_file', 'Create a new file, or rewrite a small file completely.', {'path': 'string', 'content': 'string'}, ['path', 'content']),
    ('run_tests', 'Run the project\'s safety tests. Do this after your changes.', {}, []),
    ('done', 'Finish. summary: 2-4 short sentences in plain words for the owner (not a programmer): what you changed and where he will see it.', {'summary': 'string'}, ['summary']),
]


def tool_specs():
    return [{'type': 'function', 'function': {'name': n, 'description': d, 'parameters': {'type': 'object', 'properties': {k: {'type': t} for k, t in props.items()}, 'required': req}}}
            for n, d, props, req in TOOLS]


def _lines(f):
    try:
        if os.path.getsize(f) > 5_000_000:
            return 0
        with open(f, 'rb') as fh:
            return fh.read().count(b'\n') + 1
    except OSError:
        return 0


def run_tests(root, p, c):
    node = find_node()
    if c.get('tests') is not True:   # Dec 16 2026: on the Mac only when "tests": true in the config; GitHub always runs them before publishing
        return None, 'The safety tests run on GitHub before anything is published (not on this Mac).'
    if not p['tests']:
        return None, 'This project has no automatic tests here.'
    if not node:
        return None, 'Tests skipped: Node is not installed on this Mac. GitHub runs them before anything is published.'
    env = safe_env(c, node)
    out, ok = [], True
    for t in p['tests']:
        cmd = [node, '--no-warnings', 'hotel/test/api.test.mjs', root] if t == 'hotel' else [node, '--import', './cloud/test/hooks.mjs', '--test'] + sorted('cloud/test/' + f for f in os.listdir(os.path.join(root, 'cloud/test')) if f.endswith('.test.mjs'))
        try:
            r = subprocess.run(boxed(cmd, c), cwd=root, capture_output=True, text=True, timeout=1200, env=env)
            text = (r.stdout + r.stderr)
            good = r.returncode == 0
        except subprocess.TimeoutExpired:
            text, good = 'The tests took too long.', False
        ok = ok and good
        fails = [l for l in text.split('\n') if re.match(r'\s*(not ok|FAIL|✗|AssertionError|Error:)', l)][:15]
        tail = '\n'.join(l for l in text.strip().split('\n')[-6:])
        out.append('%s tests: %s\n%s' % (t, 'PASSED' if good else 'FAILED', '\n'.join(fails) + '\n' + tail if not good else tail))
    subprocess.run(['git', 'checkout', '--', '*.png'], cwd=root, capture_output=True)   # tests redraw some pictures; never keep those
    return ok, '\n\n'.join(out)[-4000:]


RULES = """You are the coding helper on the owner's own Mac. The owner (Arpit) is not a programmer. He asked, in plain words:

"{ask}"

Project: {name}. You may read any file, but you may only change files under: {edit}.{rules}
Start by looking at: {look}.

How to work:
1. Find the right place first (search, list_files, read_file). Do not guess file contents.
2. Make the smallest change that does what he asked. Keep the style of the code around it. Do not rename or reorganise anything else.
3. Change files with replace_text (copy the old text exactly as it is in the file, without the line numbers).
4. If you change a .js or .css file under cloud/site/, also raise its ?v= number where an .html page loads it, so browsers get the new copy.
5. Never put passwords, keys, card numbers or customer data in any file.
   Never change the owner's protected code: the Delete button on Hotel Desk's Payments by Type, its switch (payDelete) and the Master key. The tools refuse it.
6. Then call run_tests (if the project has tests). If a test fails because of your change, fix it; never delete or weaken a test.
7. Finish with done(summary): 2-4 short sentences in plain words: what changed and where he will see it. If you could not do it, say why.
Do not ask questions: he is not watching. If something is unclear, take the most sensible reading and say so in the summary."""


LONGEST = 12000   # tokens in one answer (Dec 17 2026: a step ran past 15 minutes, the AI kept on writing); a whole page file fits in it


def chat(ollama, model, messages, c):
    with ollama('/api/chat', {'model': model, 'messages': messages, 'tools': tool_specs(), 'stream': False, 'keep_alive': '10m',
                              'options': {'num_ctx': c['ctx'], 'temperature': 0.2, 'num_predict': c.get('longest') or LONGEST, 'repeat_last_n': 256}}, timeout=1200) as r:
        m = json.loads(r.read())
    if m.get('error'):
        raise RuntimeError(str(m['error']))
    out = m.get('message') or {}
    if m.get('done_reason') == 'length' and not out.get('tool_calls'):   # cut off: tell it instead of using half an answer
        out = {'role': 'assistant', 'content': '', 'cut': True}
    return out


def agent(j, root, c, ollama, model, note, cancelled, logf):
    p = PROJECTS[j['project']]
    t = Tools(root, j['project'], note)
    t._c = c
    hist = ''.join('\n- "%s" -> %s%s' % ((h.get('ask') or '')[:400], {'pushed': 'made live', 'discarded': 'thrown away (not in the code)'}.get(h.get('live'), 'not finished (not in the code)'),
                                         (': ' + (h.get('summary') or '')[:400]) if h.get('summary') else '') for h in (j.get('history') or [])[-10:])
    if hist:
        hist = '\n\nEarlier in this same chat he asked for these (only the ones made live are in the code now):' + hist
    seen = hist + ''.join('\n\nFILE "%s" (he attached it; its text, read from his PDF / Word / Excel / text file):\n%s' % (n, t) for n, t in (j.get('docs') or [])) + ''.join('\n\nSCREENSHOT %d (he attached it; described for you by the picture reader):\n%s' % (n, x) for n, x in enumerate(j.get('seen') or [], 1))
    msgs = [{'role': 'system', 'content': RULES.format(ask=j['ask'], name=p['name'], edit=', '.join(p['edit']), look=', '.join(p['look']), rules=('\n' + p['rules']) if p.get('rules') else '') + seen}]
    for f in j.get('more') or []:
        msgs.append({'role': 'user', 'content': 'You already made changes for the request above (they are in the files now). He then asked for this as well: "' + f + '"'})
    if not j.get('more'):
        msgs.append({'role': 'user', 'content': 'Begin.'})
    end = time.time() + c['maxMinutes'] * 60
    summary, nudged, cuts, same = '', 0, 0, {}
    for step in range(c['maxSteps']):
        if cancelled():
            raise InterruptedError()
        if time.time() > end:
            summary = summary or 'I ran out of time before finishing.'
            break
        m = chat(ollama, model, msgs, c)
        if m.get('cut'):
            cuts += 1
            if cuts > 2:
                raise RuntimeError('The AI kept writing too much in one go (it may have been repeating itself).')
            note('The answer was too long; asking for smaller steps')
            msgs.append({'role': 'user', 'content': 'Your last answer was too long and was cut off. Make the change in small steps: use replace_text on a few lines at a time, not write_file for a whole file.'})
            continue
        calls = m.get('tool_calls') or []
        msgs.append({'role': 'assistant', 'content': m.get('content') or '', 'tool_calls': calls} if calls else {'role': 'assistant', 'content': m.get('content') or ''})
        if not calls:
            if nudged < 2:
                nudged += 1
                msgs.append({'role': 'user', 'content': 'Use the tools to make the change, then call done(summary).'})
                continue
            summary = (m.get('content') or '').strip()[:1500]
            break
        stop = False
        for call in calls:
            fn = (call.get('function') or {})
            name, args = fn.get('name'), fn.get('arguments') or {}
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except Exception:
                    args = {}
            logf.write(('\n> %s %s\n' % (name, json.dumps(args, ensure_ascii=False)[:600])).encode('utf-8', 'replace'))
            if name == 'done':
                summary, stop = str(args.get('summary') or '').strip()[:1500], True
                break
            try:
                f = getattr(t, name) if name in ('list_files', 'search', 'read_file', 'replace_text', 'write_file', 'run_tests') else None
                if not f:
                    raise ValueError('There is no tool called ' + str(name))
                key = name + json.dumps(args, sort_keys=True, ensure_ascii=False)
                same[key] = same.get(key, 0) + 1
                if same[key] >= 3 and name in ('read_file', 'search', 'list_files'):
                    raise ValueError('You already did exactly this %d times and got the same answer each time. Do something else: read other lines '
                                     '(read_file with start_line and end_line), search for other words, or make the change with replace_text.' % (same[key] - 1))
                known = f.__code__.co_varnames[1:f.__code__.co_argcount]
                odd = [k for k in args if k not in known]
                res = f(**{k: v for k, v in args.items() if k in known})
                if odd:
                    res = str(res) + '\n(Note: %s has no %s; its arguments are: %s.)' % (name, ', '.join(odd), ', '.join(k for k in known if not k.startswith('_')))
            except Exception as x:
                res = 'Problem: ' + str(x)
            res = str(res)
            logf.write((res[:1500] + '\n').encode('utf-8', 'replace'))
            logf.flush()
            msgs.append({'role': 'tool', 'content': res[:24000], 'tool_name': name})
        if stop:
            break
    return summary, t


SEE = ("This is a screenshot from the owner's {name}. He wants this change: \"{ask}\"\n"
       "Describe exactly what you see that matters for making that change: which screen or page it is, every visible title, label, "
       "button and field (copy their words exactly), colours, where things sit on the screen, and anything he marked, circled, "
       "pointed at or highlighted. Plain English, no guessing about code.")


def read_shots(paths, j, c, ollama, tmp, logf):
    """The picture reader (Qwen3-VL) describes each screenshot in words, for the coding model (which cannot see pictures)."""
    import base64
    vision = c['vision']
    out = []
    os.makedirs(tmp, exist_ok=True)
    for n, p in enumerate(paths, 1):
        small = os.path.join(tmp, 'shot%d.jpg' % n)        # JPEG at most 1600 px: what the picture reader takes best
        try:
            r = subprocess.run(['sips', '-s', 'format', 'jpeg', '-Z', '1600', p, '--out', small], capture_output=True)
            src = small if r.returncode == 0 and os.path.isfile(small) else p
        except OSError:                                  # no sips (not a Mac): send the picture as it is
            src = p
        with open(src, 'rb') as fh:
            img = base64.b64encode(fh.read()).decode()
        try:
            with ollama('/api/chat', {'model': vision, 'stream': False, 'keep_alive': 0, 'options': {'temperature': 0.2, 'num_ctx': 16384},
                                      'messages': [{'role': 'user', 'content': SEE.format(name=PROJECTS[j['project']]['name'], ask=j['ask'][:1500]), 'images': [img]}]}, timeout=600) as resp:
                m = json.loads(resp.read())
            text = ((m.get('message') or {}).get('content') or '').strip()
            text = re.sub(r'<think>[\s\S]*?</think>', '', text).strip()
        except Exception as x:
            text = '(The picture reader could not read this screenshot: ' + str(x)[:150] + ')'
        logf.write(('screenshot %d: %s\n' % (n, text[:1500])).encode('utf-8', 'replace'))
        out.append(text[:4000])
    return out


# ---------- pictures of the change (Dec 16 2026): "before" and "after" of the pages it touched, with sample data ----------
PAGE_OF = [('cloud/site/office/', '/office/'), ('cloud/src/office.js', '/office/'), ('hotel/app/', '/hotel/'), ('cloud/src/hotel', '/hotel/'),
           ('ledger/', '/books/'), ('cloud/src/ledger.js', '/books/'), ('source/app/', '/pos/'), ('shopbonus/', '/shop/'), 
           ('cloud/site/math/', '/math/'), ('cloud/src/math.js', '/math/'), ('cloud/site/ai/code/', '/ai/code/'),
           ('cloud/site/ai/', '/ai/'), ('cloud/src/ai.js', '/ai/'), ('cloud/site/account', '/account'), ('cloud/site/download', '/download'),
           ('cloud/site/index.html', '/'), ('cloud/site/site.css', '/')]


def pages_for(names, home):
    """Which pages to picture for these changed files (at most 3); the project's main page when nothing matches."""
    out = []
    for n in names:
        u = next((u for pre, u in PAGE_OF if n.startswith(pre)), None)
        if u is None:
            m = re.match(r'cloud/site/([\w-]+)/', n) or re.match(r'cloud/site/([\w-]+)\.html$', n)
            u = ('/' + m.group(1) + ('/' if n.count('/') > 2 else '')) if m else None
        if u and u not in out:
            out.append(u)
    return (out or [home])[:3]


def find_chrome(c):
    for p in (c.get('chrome'), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', os.path.expanduser('~/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')):
        if p and os.path.isfile(p):
            return p
    return ''


def pictures_ready(c):
    node = find_node()
    if not node:
        return '', 'Pictures of the change need Node on the Mac (run file 21).'
    if not any(os.path.isdir(os.path.join(c['npm'], m)) for m in ('playwright-core', 'playwright')):
        return '', 'Pictures of the change need the picture helper on the Mac (run file 21).'
    return node, ''


def take_pictures(j, wt, c, out, logf):
    """Runs the website on the Mac with sample data (cloud/test/preview.mjs) in the changed copy and in the unchanged one.
    Returns ([{'url', 'before': file or '', 'after': file or '', 'error'}], why-not)."""
    p = PROJECTS[j['project']]
    if p.get('repo') or not p.get('home'):
        return [], ''
    node, why = pictures_ready(c)
    if not node:
        return [], why
    base = 'origin/' + base_branch(wt)
    urls = pages_for([l for l in git(['diff', '--name-only', base + '...HEAD'], wt).split('\n') if l], p['home'])
    before = wt + '-before'
    git(['worktree', 'remove', '--force', before], wt, check=False)
    shutil.rmtree(before, ignore_errors=True)
    git(['worktree', 'add', '-q', '--detach', before, git(['merge-base', base, 'HEAD'], wt).strip()], wt)
    env = safe_env(c, node)
    chrome = find_chrome(c)
    if chrome:
        env['CHROME'] = chrome
    views = [{'url': u, 'before': '', 'after': '', 'error': ''} for u in urls]
    try:
        for side, root in (('after', wt), ('before', before)):
            if not os.path.isfile(os.path.join(root, 'cloud/test/preview.mjs')):
                shutil.copy(os.path.join(wt, 'cloud/test/preview.mjs'), os.path.join(root, 'cloud/test/preview.mjs'))
            dst = os.path.join(out, side)
            shutil.rmtree(dst, ignore_errors=True)
            box = boxed(['x'], c) != ['x']          # is the sandbox in use on this Mac?
            b = run_quiet(boxed(['bash', 'cloud/build-public.sh'], c, (out,)), cwd=root, env=env, capture_output=True, text=True, timeout=300 if not box else 120)
            if b.returncode != 0 and box:           # the sandbox itself may be what stopped it: once more without it (still with the cut-down settings)
                logf.write(('build (%s) failed inside the sandbox, trying without it: %s\n' % (side, (b.stdout + b.stderr)[-600:])).encode())
                b = subprocess.run(['bash', 'cloud/build-public.sh'], cwd=root, env=env, capture_output=True, text=True, timeout=300)
            if b.returncode != 0:
                logf.write(('build (%s) failed: %s\n' % (side, (b.stdout + b.stderr)[-1500:])).encode())
                continue
            pcmd = [node, '--no-warnings', '--import', './cloud/test/hooks.mjs', 'cloud/test/preview.mjs', dst] + urls
            r = run_quiet(boxed(pcmd, c, (out,)), cwd=root, env=env, capture_output=True, text=True, timeout=300 if not box else 150)
            if box and not any(os.path.isfile(os.path.join(dst, str(i + 1) + '.png')) for i in range(len(urls))):   # Chrome may refuse to start inside the sandbox on some Macs
                logf.write(('pictures (%s) did not work inside the sandbox, trying without it: %s\n' % (side, (r.stdout + r.stderr)[-600:])).encode())
                r = subprocess.run(pcmd, cwd=root, env=env, capture_output=True, text=True, timeout=300)
            logf.write(('pictures (%s): %s\n' % (side, (r.stdout + r.stderr)[-1500:])).encode())
            line = next((l for l in reversed(r.stdout.strip().split('\n')) if l.startswith('{')), '{}')
            for i, pg in enumerate((json.loads(line).get('pages') or [])[:len(views)]):
                f = os.path.join(dst, str(i + 1) + '.png')
                if pg.get('ok') and os.path.isfile(f):
                    views[i][side] = f
                elif side == 'after':
                    views[i]['error'] = (pg.get('error') or '')[:300]
    finally:
        git(['worktree', 'remove', '--force', before], wt, check=False)
        shutil.rmtree(before, ignore_errors=True)
    if not any(v['after'] for v in views):
        return [], 'The pictures could not be taken this time (see the log on the Mac).'
    return views, ''


def prepare(j, c, logf):
    """A clean copy of main on the job's own branch."""
    main, p = repo_dir(c, j['project']), PROJECTS[j['project']]
    if not os.path.isdir(os.path.join(main, '.git')):
        if not p.get('repo'):
            raise RuntimeError('The code copy is not on the Mac yet (run file 17).')
        url = (c.get('repos') or {}).get(j['project']) or p['repo']
        logf.write(('getting ' + url + ' for the first time\n').encode())     # uses the GitHub key in the Keychain (file 17)
        git(['-c', 'credential.helper=osxkeychain', '-c', 'credential.https://github.com.username=atrivedi85', 'clone', '-q', url, main], c['dir'], timeout=1800)
        git(['config', 'credential.helper', 'osxkeychain'], main)
        git(['config', 'credential.https://github.com.username', 'atrivedi85'], main)
    base = base_branch(main)
    git(['fetch', '-q', 'origin', base], main, timeout=600)
    wt = os.path.join(c['work'], j['id'])
    if not os.path.isdir(wt):
        os.makedirs(c['work'], exist_ok=True)
        git(['worktree', 'add', '-q', '-b', j['branch'], wt, 'origin/' + base], main)
    return wt


def finish(j, wt, summary, logf):
    git(['add', '-A'], wt)
    git(['reset', '-q', '--', '*.png'], wt, check=False)
    if not git(['diff', '--cached', '--name-only'], wt).strip():
        return [], '', False
    bad = protected_broken(wt, git(['merge-base', 'origin/' + base_branch(wt), 'HEAD'], wt).strip())
    if bad:                       # the tools already refuse this; a second lock in case anything got past them
        raise RuntimeError("Stopped: the change touched the owner's protected code (" + ', '.join(bad) + '). It was not kept. Ask again without that part.')
    msg = 'Mac AI: ' + j['ask'].split('\n')[0][:72] + '\n\n' + (summary or '') + '\n\nAsked by the owner in TrivediAI Code mode; made by the AI on the Mac (' + j.get('model', '') + ').'
    git(['-c', 'user.name=TrivediAI Mac', '-c', 'user.email=mac-ai@trivedipos.com', 'commit', '-q', '-m', msg], wt)
    base = 'origin/' + base_branch(wt)
    files = [l for l in git(['diff', '--stat=120', base + '...HEAD'], wt).strip().split('\n') if l]
    diff = git(['diff', base + '...HEAD'], wt)
    return files, diff, True


def make_live(j, c):
    """Owner pressed Make it live: put it on top of the newest main, add the log line, push to main."""
    wt = os.path.join(c['work'], j['id'])
    if not os.path.isdir(wt):
        raise RuntimeError('This change is no longer on the Mac.')
    base = base_branch(wt)
    git(['fetch', '-q', 'origin', base], wt, timeout=600)
    r = subprocess.run(['git', 'rebase', '-q', 'origin/' + base], cwd=wt, capture_output=True, text=True, timeout=300)
    if r.returncode != 0:
        subprocess.run(['git', 'rebase', '--abort'], cwd=wt, capture_output=True)
        raise RuntimeError('Someone changed the same lines since. Ask for the change again so it is made on the newest code.')
    bad = protected_broken(wt, 'origin/' + base)
    if bad:
        raise RuntimeError("Not made live: this change touches the owner's protected code (" + ', '.join(bad) + ').')
    hp = os.path.join(wt, 'HANDOFF.md')
    if os.path.isfile(hp):
        with open(hp, encoding='utf-8') as fh:
            s = fh.read()
        files = ', '.join(f.split('|')[0].strip() for f in (j.get('changes') or [])[:-1][:8])
        line = '- **%s, Mac AI (TrivediAI Code, %s)**: owner asked "%s". %s Files: %s. (Made by the AI on the Mac; treat like DeepSeek changes: do not undo without the owner.)\n' % (
            time.strftime('%Y-%m-%d %-I:%M %p'), j.get('model', ''), j['ask'][:200].replace('\n', ' '), (j.get('summary') or '').replace('\n', ' ')[:400], files)
        m = re.search(r'^## Log[^\n]*\n\n?', s, re.M)     # "## Log" or "## Log (newest first)": the newest entry goes on top
        if m:
            s = s[:m.end()].rstrip('\n') + '\n\n' + line + s[m.end():]
            with open(hp, 'w', encoding='utf-8') as fh:
                fh.write(s)
            git(['add', 'HANDOFF.md'], wt)
            git(['-c', 'user.name=TrivediAI Mac', '-c', 'user.email=mac-ai@trivedipos.com', 'commit', '-q', '-m', 'Mac AI: HANDOFF log for ' + j['id']], wt)
    git(['push', '-q', 'origin', 'HEAD:' + base], wt, timeout=600)
    sha = git(['rev-parse', '--short', 'HEAD'], wt).strip()
    drop(j, c)
    return sha


def drop(j, c):
    wt, main = os.path.join(c['work'], j['id']), repo_dir(c, j.get('project'))
    if os.path.isdir(wt):
        git(['worktree', 'remove', '--force', wt], main, check=False)
    git(['branch', '-D', j['branch']], main, check=False)
