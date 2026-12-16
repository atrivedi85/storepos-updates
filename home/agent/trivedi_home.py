#!/usr/bin/env python3
"""Trivedi Home: the small program on the owner's Mac for trivedipos.com/studio (Dec 13 2026).

It connects OUT to the website and keeps asking "anything for me?". The website hands it the requests the owner makes
from his phone or PC (new job, a piece of an uploaded file, start, read a piece of the result ...). Photos, videos and
the job list stay in the data folder on this Mac. Nothing listens for incoming connections.

Only the Python that comes with macOS is needed for this file (no pip installs). The face swap itself is done by a
separate tool named in config.json ("engine"); see home/README.md.

Run:  python3 trivedi_home.py            (uses config.json next to this file)
"""
import base64, json, mimetypes, os, re, shutil, signal, subprocess, sys, threading, time, urllib.error, urllib.request, uuid

VERSION = '1.1.0'   # 1.1.0 (Dec 15 2026): TrivediAI chat, answered by Ollama on this Mac
HERE = os.path.dirname(os.path.abspath(__file__))
CFG_PATH = os.environ.get('TRIVEDI_HOME_CONFIG') or os.path.join(HERE, 'config.json')
POLLERS = 4                      # how many "anything for me?" calls wait at the same time
MAX_FILE = 8 * 1024 ** 3
IMG = ('.jpg', '.jpeg', '.png', '.webp', '.heic')
VID = ('.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi')


def load_cfg():
    with open(CFG_PATH, 'r', encoding='utf-8') as f:
        c = json.load(f)
    c.setdefault('server', 'https://trivedipos.com')
    c.setdefault('dataDir', os.path.join(HERE, 'data'))
    c.setdefault('copyTo', '')           # a folder (for example on the NAS) that gets a copy of every finished result
    c.setdefault('engine', {})
    c.setdefault('ollama', 'http://127.0.0.1:11434')   # TrivediAI: where Ollama answers on this Mac
    c.setdefault('aiMax', 3)             # how many answers may be written at the same time
    c.setdefault('aiModels', [])         # leave empty to offer every model Ollama has; or name the ones to offer
    return c


CFG = load_cfg()
JOBS_DIR = os.path.join(CFG['dataDir'], 'jobs')
os.makedirs(JOBS_DIR, exist_ok=True)
LOCK = threading.RLock()
FINISHED = []                    # jobs that just ended: told to the website once (it e-mails the owner)
WORK = threading.Event()
RUNNING = {'job': None, 'proc': None}


def log(*a):
    print(time.strftime('%Y-%m-%d %H:%M:%S'), *a, flush=True)


# ---------- jobs on disk: data/jobs/<id>/job.json + face.* + target.* + result.* + log.txt ----------
def job_dir(jid):
    if not re.fullmatch(r'[a-z0-9]{6,32}', jid or ''):
        raise ValueError('Bad job')
    return os.path.join(JOBS_DIR, jid)


def read_job(jid):
    with open(os.path.join(job_dir(jid), 'job.json'), 'r', encoding='utf-8') as f:
        return json.load(f)


def save_job(j):
    d = job_dir(j['id'])
    tmp = os.path.join(d, 'job.json.tmp')
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(j, f)
    os.replace(tmp, os.path.join(d, 'job.json'))


def all_jobs():
    out = []
    for jid in os.listdir(JOBS_DIR):
        try:
            out.append(read_job(jid))
        except Exception:
            pass
    out.sort(key=lambda j: j.get('made', 0), reverse=True)
    return out


def public(j):
    keep = ('id', 'name', 'kind', 'state', 'made', 'started', 'ended', 'progress', 'note', 'error', 'quality')
    o = {k: j.get(k) for k in keep}
    o['files'] = {k: {'name': v.get('name'), 'size': v.get('size'), 'got': v.get('got'), 'type': v.get('type')} for k, v in (j.get('files') or {}).items()}
    return o


def file_path(j, kind):
    f = (j.get('files') or {}).get(kind)
    return os.path.join(job_dir(j['id']), f['file']) if f else None


# ---------- what the website can ask ----------
def op_info(a, body):
    return info(), None


def op_jobs(a, body):
    return {'jobs': [public(j) for j in all_jobs()][:200], 'info': info()}, None


def op_new(a, body):
    jid = uuid.uuid4().hex[:12]
    os.makedirs(job_dir(jid))
    j = {'id': jid, 'name': (a.get('name') or 'Face swap')[:120], 'kind': 'faceswap', 'state': 'new', 'made': int(time.time() * 1000), 'files': {}}
    save_job(j)
    return {'job': public(j)}, None


def op_write(a, body):
    with LOCK:
        j = read_job(a['job'])
        if j['state'] not in ('new',):
            raise ValueError('This job was already started.')
        kind, name, off, total = a['kind'], a.get('name') or '', int(a['offset']), int(a['total'])
        if kind not in ('face', 'target') or total < 1 or total > MAX_FILE:
            raise ValueError('Bad upload')
        ext = os.path.splitext(name)[1].lower()
        ok = IMG if kind == 'face' else IMG + VID
        if ext not in ok:
            raise ValueError('That kind of file is not supported (' + (ext or 'no ending') + '). Use ' + ', '.join(ok) + '.')
        f = j['files'].get(kind)
        if off == 0 or not f:
            f = {'name': name[:120], 'file': kind + ext, 'size': total, 'got': 0, 'type': mimetypes.guess_type('x' + ext)[0] or 'application/octet-stream'}
        if off != f['got'] or off + len(body) > total:
            raise ValueError('The upload got out of step. Start it again.')
        with open(os.path.join(job_dir(j['id']), f['file']), 'wb' if off == 0 else 'ab') as fh:
            fh.write(body)
        f['got'] = off + len(body)
        j['files'][kind] = f
        save_job(j)
        return {'got': f['got'], 'done': f['got'] == total}, None


def op_start(a, body):
    with LOCK:
        j = read_job(a['job'])
        if j['state'] not in ('new', 'failed', 'cancelled'):
            raise ValueError('This job is already ' + j['state'] + '.')
        for kind, label in (('face', 'face photo'), ('target', 'photo or video to change')):
            f = j['files'].get(kind)
            if not f or f.get('got') != f.get('size'):
                raise ValueError('Upload the ' + label + ' first.')
        j.update(state='waiting', quality=a.get('quality') or 'fast', progress=0, note='Waiting for its turn', error='')
        j.pop('ended', None)
        save_job(j)
    WORK.set()
    return {'job': public(j)}, None


def op_cancel(a, body):
    with LOCK:
        j = read_job(a['job'])
        if j['state'] == 'waiting':
            j.update(state='cancelled', note='Cancelled', ended=int(time.time() * 1000))
            save_job(j)
        elif j['state'] == 'working' and RUNNING['job'] == j['id'] and RUNNING['proc']:
            j['cancel'] = True
            save_job(j)
            try:
                RUNNING['proc'].terminate()
            except Exception:
                pass
    return {'job': public(read_job(a['job']))}, None


def op_delete(a, body):
    with LOCK:
        j = read_job(a['job'])
        if j['state'] in ('working', 'waiting'):
            raise ValueError('Cancel it first.')
        shutil.rmtree(job_dir(j['id']), ignore_errors=True)
    return {'ok': True}, None


def op_read(a, body):
    j = read_job(a['job'])
    kind = a['kind']
    p = file_path(j, kind)
    if not p or not os.path.isfile(p):
        raise ValueError('That file is not there (any more).')
    size = os.path.getsize(p)
    f = j['files'][kind]
    base = re.sub(r'[^A-Za-z0-9 ._-]', '_', j.get('name') or 'job').strip() or 'job'
    meta = {'size': size, 'type': f.get('type') or 'application/octet-stream', 'name': (base + ' - result' + os.path.splitext(f['file'])[1]) if kind == 'result' else f.get('name')}
    off, ln = int(a.get('offset') or 0), int(a.get('len') or 0)
    if ln <= 0:
        return meta, None
    with open(p, 'rb') as fh:
        fh.seek(off)
        return meta, fh.read(min(ln, 4 * 1024 * 1024))


def op_log(a, body):
    p = os.path.join(job_dir(a['job']), 'log.txt')
    try:
        with open(p, 'rb') as fh:
            fh.seek(max(0, os.path.getsize(p) - 6000))
            return {'log': fh.read().decode('utf-8', 'replace')}, None
    except OSError:
        return {'log': ''}, None


# ---------- TrivediAI (trivedipos.com/ai): chat answered by Ollama on this Mac ----------
# The website hands over a conversation ("ai_start"); a thread here asks Ollama and collects the answer as it is written;
# the page fetches the new text every moment ("ai_read"). Nothing is written to disk: an answer lives in memory until it is
# read (or 10 minutes), then it is gone.
AI = {}                          # answer id -> {'text', 'done', 'error', 'stop', 'at', 'stats', 'thinking', 'model'}
AI_KEEP = 600


def ollama(path, data=None, timeout=20):
    req = urllib.request.Request(CFG['ollama'].rstrip('/') + path, data=json.dumps(data).encode() if data is not None else None,
                                 method='POST' if data is not None else 'GET', headers={'content-type': 'application/json'})
    return urllib.request.urlopen(req, timeout=timeout)


def ai_models():
    try:
        with ollama('/api/tags', timeout=6) as r:
            ms = json.loads(r.read()).get('models') or []
    except Exception:
        return None                  # Ollama is not answering
    allow = [str(x) for x in (CFG.get('aiModels') or [])]
    out = [{'name': m.get('name'), 'gb': round((m.get('size') or 0) / 1024 ** 3, 1)} for m in ms if m.get('name')]
    return [m for m in out if not allow or m['name'] in allow or m['name'].split(':')[0] in allow]


def ai_sweep():
    now = time.time()
    with LOCK:
        for k in [k for k, v in AI.items() if v['done'] and now - v['at'] > AI_KEEP]:
            del AI[k]


def ai_run(aid, model, messages):
    a = AI[aid]
    try:
        with ollama('/api/chat', {'model': model, 'messages': messages, 'stream': True, 'keep_alive': '30m'}, timeout=600) as r:
            for line in r:
                if a['stop'].is_set():
                    break
                line = line.strip()
                if not line:
                    continue
                m = json.loads(line)
                if m.get('error'):
                    raise RuntimeError(str(m['error']))
                msg = m.get('message') or {}
                piece = msg.get('content') or ''
                with LOCK:
                    if piece:
                        a['text'] += piece
                        a['thinking'] = False
                    elif msg.get('thinking') and not a['text']:
                        a['thinking'] = True
                    if m.get('done'):
                        n, d = m.get('eval_count') or 0, m.get('eval_duration') or 0
                        a['stats'] = {'words': n, 'perSec': round(n / (d / 1e9), 1) if d else 0}
    except Exception as x:
        with LOCK:
            a['error'] = 'The AI on the Mac stopped: ' + (str(x)[:200] or 'unknown problem')
    finally:
        with LOCK:
            a['done'], a['at'], a['thinking'] = True, time.time(), False


def op_ai_models(a, body):
    ms = ai_models()
    with LOCK:
        busy = sum(1 for v in AI.values() if not v['done'])
    return {'ready': ms is not None, 'models': ms or [], 'busy': busy, 'max': int(CFG.get('aiMax') or 3)}, None


def op_ai_start(a, body):
    ai_sweep()
    try:
        b = json.loads(body.decode('utf-8'))
    except Exception:
        raise ValueError('Bad request')
    msgs = [{'role': m.get('role'), 'content': str(m.get('content') or '')} for m in (b.get('messages') or []) if isinstance(m, dict) and m.get('role') in ('system', 'user', 'assistant')]
    if not msgs or msgs[-1]['role'] != 'user':
        raise ValueError('Nothing to answer')
    ms = ai_models()
    if ms is None:
        raise ValueError('The AI program (Ollama) is not running on the Mac.')
    names = [m['name'] for m in ms]
    model = b.get('model') if b.get('model') in names else (names[0] if names else None)
    if not model:
        raise ValueError('No AI model is downloaded on the Mac yet.')
    with LOCK:
        if sum(1 for v in AI.values() if not v['done']) >= int(CFG.get('aiMax') or 3):
            raise ValueError('TrivediAI is busy with other people right now. Try again in a moment.')
        aid = uuid.uuid4().hex[:16]
        AI[aid] = {'text': '', 'done': False, 'error': '', 'stop': threading.Event(), 'at': time.time(), 'stats': {}, 'thinking': False, 'model': model}
    threading.Thread(target=ai_run, args=(aid, model, msgs), daemon=True).start()
    return {'id': aid, 'model': model}, None


def op_ai_read(a, body):
    with LOCK:
        v = AI.get(str(a.get('id') or ''))
        if not v:
            raise ValueError('That answer is no longer on the Mac. Ask again.')
        frm = max(0, int(a.get('from') or 0))
        text = v['text'][frm:frm + 60000]
        out = {'text': text, 'next': frm + len(text), 'done': v['done'] and frm + len(text) >= len(v['text']), 'error': v['error'], 'stats': v['stats'], 'thinking': v['thinking'], 'model': v['model']}
        if v['done']:
            v['at'] = time.time()
    return out, None


def op_ai_stop(a, body):
    with LOCK:
        v = AI.get(str(a.get('id') or ''))
        if v:
            v['stop'].set()
    return {'ok': True}, None


OPS = {'info': op_info, 'jobs': op_jobs, 'new': op_new, 'write': op_write, 'start': op_start, 'cancel': op_cancel, 'delete': op_delete, 'read': op_read, 'log': op_log,
       'ai_models': op_ai_models, 'ai_start': op_ai_start, 'ai_read': op_ai_read, 'ai_stop': op_ai_stop}


def engine_ready():
    e = CFG.get('engine') or {}
    if e.get('type') == 'copy':
        return True, 'test engine (copies the file, changes nothing)'
    cmd = e.get('command') or []
    if not cmd:
        return False, 'The face swap tool is not set up on this Mac yet.'
    exe = cmd[0]
    if not (os.path.isfile(exe) or shutil.which(exe)):
        return False, 'The face swap tool was not found (' + exe + ').'
    return True, e.get('name') or 'face swap tool'


def info():
    ok, what = engine_ready()
    free = shutil.disk_usage(CFG['dataDir']).free
    return {'version': VERSION, 'engineReady': ok, 'engine': what, 'busy': RUNNING['job'], 'freeGB': round(free / 1024 ** 3, 1), 'host': os.uname().nodename if hasattr(os, 'uname') else ''}


# ---------- doing the work, one job at a time ----------
def run_job(j):
    d = job_dir(j['id'])
    face, target = file_path(j, 'face'), file_path(j, 'target')
    ext = os.path.splitext(target)[1].lower()
    out_ext = '.mp4' if ext in VID else ('.png' if ext == '.png' else '.jpg')
    out = os.path.join(d, 'result' + out_ext)
    if os.path.exists(out):
        os.remove(out)
    e = CFG.get('engine') or {}
    logf = open(os.path.join(d, 'log.txt'), 'ab')
    try:
        if e.get('type') == 'copy':          # test engine: proves the upload -> work -> download path without any AI
            for i in range(5):
                time.sleep(float(e.get('delay', 0.2)))
                set_progress(j['id'], (i + 1) * 20, 'Working')
                if read_job(j['id']).get('cancel'):
                    return 'cancelled', ''
            shutil.copyfile(target, out)
        else:
            ok, why = engine_ready()
            if not ok:
                return 'failed', why
            sub = {'face': face, 'target': target, 'output': out, 'quality': j.get('quality') or 'fast'}
            cmd = [str(x).format(**sub) for x in e['command']] + [str(x).format(**sub) for x in (e.get('best') if sub['quality'] == 'best' else e.get('fast')) or []]
            logf.write(('\n$ ' + ' '.join(cmd) + '\n').encode())
            logf.flush()
            proc = subprocess.Popen(cmd, cwd=e.get('cwd') or None, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={**os.environ, **(e.get('env') or {})})
            RUNNING['proc'] = proc
            buf, last = b'', 0
            while True:
                ch = proc.stdout.read(256)
                if not ch:
                    break
                logf.write(ch)
                logf.flush()
                buf = (buf + ch)[-400:]
                m = re.findall(rb'(\d{1,3})(?:\.\d+)?\s?%', buf)
                if m and time.time() - last > 2:
                    last = time.time()
                    set_progress(j['id'], min(99, int(m[-1])), 'Working')
            code = proc.wait()
            if read_job(j['id']).get('cancel'):
                return 'cancelled', ''
            if code != 0 or not os.path.isfile(out) or os.path.getsize(out) == 0:
                return 'failed', 'The face swap tool stopped with a problem (code %s). Open the log to see why.' % code
        with LOCK:
            jj = read_job(j['id'])
            jj['files']['result'] = {'name': 'result' + out_ext, 'file': 'result' + out_ext, 'size': os.path.getsize(out), 'got': os.path.getsize(out), 'type': mimetypes.guess_type(out)[0] or 'application/octet-stream'}
            save_job(jj)
        if CFG.get('copyTo'):
            try:
                os.makedirs(CFG['copyTo'], exist_ok=True)
                safe = re.sub(r'[^A-Za-z0-9 ._-]', '_', j.get('name') or 'job').strip() or 'job'
                shutil.copyfile(out, os.path.join(CFG['copyTo'], '%s %s%s' % (safe, j['id'][:6], out_ext)))
            except OSError as x:
                logf.write(('\nCould not copy to ' + CFG['copyTo'] + ': ' + str(x) + '\n').encode())
        return 'done', ''
    finally:
        RUNNING['proc'] = None
        logf.close()


def set_progress(jid, pct, note):
    with LOCK:
        try:
            j = read_job(jid)
            j.update(progress=pct, note=note)
            save_job(j)
        except Exception:
            pass


def worker():
    with LOCK:                               # a job that was running when the Mac restarted goes back in line
        for j in all_jobs():
            if j['state'] == 'working':
                j.update(state='waiting', note='Waiting for its turn (the Mac restarted)')
                save_job(j)
    while True:
        nxt = None
        with LOCK:
            waiting = [j for j in all_jobs() if j['state'] == 'waiting']
            if waiting:
                nxt = sorted(waiting, key=lambda j: j.get('made', 0))[0]
                nxt.update(state='working', started=int(time.time() * 1000), progress=0, note='Working')
                nxt.pop('cancel', None)
                save_job(nxt)
                RUNNING['job'] = nxt['id']
        if not nxt:
            WORK.wait(15)
            WORK.clear()
            continue
        log('job', nxt['id'], 'started:', nxt.get('name'))
        try:
            state, err = run_job(nxt)
        except Exception as x:
            state, err = 'failed', str(x)[:300]
        with LOCK:
            try:
                j = read_job(nxt['id'])
                j.update(state=state, error=err, ended=int(time.time() * 1000), progress=100 if state == 'done' else j.get('progress', 0), note={'done': 'Done', 'failed': 'Stopped with a problem', 'cancelled': 'Cancelled'}[state])
                j.pop('cancel', None)
                save_job(j)
                if state in ('done', 'failed'):
                    FINISHED.append({'job': j['id'], 'name': j.get('name'), 'state': state, 'error': err})
            except Exception:
                pass
            RUNNING['job'] = None
        log('job', nxt['id'], state, err)


# ---------- talking to the website ----------
def b64u_enc(s):
    return base64.urlsafe_b64encode(s.encode('utf-8')).decode().rstrip('=')


def b64u_dec(s):
    return base64.urlsafe_b64decode(s + '=' * (-len(s) % 4)).decode('utf-8')


def post(path, data, headers, timeout):
    req = urllib.request.Request(CFG['server'].rstrip('/') + path, data=data, method='POST',
                                 headers={'x-studio-key': CFG['key'], 'x-ld': '1', 'content-type': 'application/octet-stream', 'user-agent': 'TrivediHome/' + VERSION, **headers})
    return urllib.request.urlopen(req, timeout=timeout)


def poller(n):
    wait = 1
    while True:
        try:
            with LOCK:
                fin = FINISHED[:]
                del FINISHED[:]
            st = dict(info(), finished=fin) if n == 0 else {}
            try:
                r = post('/api/studio-agent/poll', json.dumps(st).encode(), {}, 40)
            except Exception:
                with LOCK:
                    FINISHED[:0] = fin        # not delivered: tell it again next time
                raise
            wait = 1
            if r.status == 204:
                continue
            m = json.loads(b64u_dec(r.headers.get('x-studio-req') or ''))
            body = r.read()
            try:
                fn = OPS.get(m.get('op'))
                if not fn:
                    raise ValueError('Unknown request')
                data, out = fn(m.get('args') or {}, body)
                if out is None:              # no file bytes: the answer itself goes in the body (a job list can be long)
                    res, out = {'id': m['id'], 'json': True}, json.dumps(data).encode()
                else:
                    res = {'id': m['id'], 'data': data}
            except Exception as x:
                res, out = {'id': m.get('id'), 'error': str(x)[:300] or 'Problem on the Mac'}, None
            post('/api/studio-agent/done', out or b'', {'x-studio-res': b64u_enc(json.dumps(res))}, 40).read()
        except urllib.error.HTTPError as x:
            if x.code == 403:
                log('The website says the key is wrong. Make a new key on trivedipos.com/studio and put it in config.json.')
                time.sleep(60)
            else:
                time.sleep(wait)
                wait = min(wait * 2, 30)
        except Exception as x:
            if n == 0:
                log('not connected:', str(x)[:120])
            time.sleep(wait)
            wait = min(wait * 2, 30)


def main():
    if not re.fullmatch(r'[a-f0-9]{64}', CFG.get('key') or ''):
        sys.exit('config.json has no key yet. Make one on trivedipos.com/studio ("Connect my Mac") and put it in config.json.')
    signal.signal(signal.SIGTERM, lambda *a: os._exit(0))
    log('Trivedi Home', VERSION, 'data in', CFG['dataDir'], '| engine:', engine_ready()[1])
    threading.Thread(target=worker, daemon=True).start()
    for n in range(POLLERS):
        threading.Thread(target=poller, args=(n,), daemon=True).start()
    while True:
        time.sleep(3600)


if __name__ == '__main__':
    main()
