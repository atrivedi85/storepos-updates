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

VERSION = '1.2.0'   # 1.1.0 (Dec 15 2026): TrivediAI chat, answered by Ollama on this Mac. 1.2.0: TrivediAI pictures and video (Draw Things)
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
    m = c.setdefault('media', {})        # TrivediAI pictures and video, made by draw-things-cli (Draw Things' own command-line tool)
    m.setdefault('cli', os.path.join(os.path.expanduser('~'), 'TrivediHome', 'bin', 'draw-things-cli'))
    # Its own copy of the models: macOS does not let other programs read the files inside the Draw Things app's folder
    # (App Data protection), so the tool would run with empty models. Filled by "models ensure" (see home/README.md).
    m.setdefault('modelsDir', os.path.join(os.path.expanduser('~'), 'TrivediHome', 'Models'))
    m.setdefault('imageModel', 'z_image_turbo_1.0_i8x.ckpt')
    m.setdefault('videoModel', 'ltx_2.3_22b_distilled_1.1_i8x.ckpt')
    m.setdefault('imageArgs', [])        # extra words for every picture, e.g. ["--steps", "8"]
    m.setdefault('videoArgs', [])        # extra words for every video
    m.setdefault('fps', 25)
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
    keep = ('id', 'name', 'kind', 'state', 'made', 'started', 'ended', 'progress', 'note', 'error', 'quality', 'prompt', 'shape', 'seconds', 'eta', 'w', 'h')
    o = {k: j.get(k) for k in keep}
    o['files'] = {k: {'name': v.get('name'), 'size': v.get('size'), 'got': v.get('got'), 'type': v.get('type')} for k, v in (j.get('files') or {}).items()}
    return o


def file_path(j, kind):
    f = (j.get('files') or {}).get(kind)
    return os.path.join(job_dir(j['id']), f['file']) if f else None


# ---------- what the website can ask ----------
def op_info(a, body):
    return info(), None


def op_jobs(a, body):   # Studio's list: face swap jobs only (TrivediAI's pictures and videos are found by their own id)
    return {'jobs': [public(j) for j in all_jobs() if j.get('kind', 'faceswap') == 'faceswap'][:200], 'info': info()}, None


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
        media = j.get('kind') in MEDIA
        if (kind not in ('face', 'target') if not media else kind != 'source') or total < 1 or total > MAX_FILE:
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
        need = ((('source', 'picture or video'),) if j.get('needSource') else ()) if j.get('kind') in MEDIA else (('face', 'face photo'), ('target', 'photo or video to change'))
        for kind, label in need:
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
        elif j['state'] == 'working' and RUNNING['job'] == j['id']:
            j['cancel'] = True                   # also when the tool has not started yet: it then never starts
            save_job(j)
            try:
                if RUNNING['proc']:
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
    meta = {'size': size, 'type': f.get('type') or 'application/octet-stream', 'name': (base + ('' if j.get('kind') in MEDIA else ' - result') + os.path.splitext(f['file'])[1]) if kind == 'result' else f.get('name')}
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
    if MEDIA_RUN['video']:
        raise ValueError('The Mac is making a video right now and needs all its memory for it. Chat is back as soon as the video is done (usually a few minutes).')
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


# ---------- TrivediAI pictures and video (trivedipos.com/ai, Dec 16 2026) ----------
# A picture or video is a job like a face swap: it waits its turn, one at a time, and its files stay in data/jobs/<id>/ on
# this Mac. The work is done by draw-things-cli (Draw Things' own command-line tool), using the models Draw Things downloaded.
# Before a video, the chat model is let go of (a video needs most of the memory); chat says "busy" until the video is done.
MEDIA = ('image', 'video')
MEDIA_RUN = {'video': False}
SHAPES = {'wide': {'image': (1280, 768), 'video': (1280, 768)},
          'square': {'image': (1024, 1024), 'video': (896, 896)},
          'tall': {'image': (768, 1280), 'video': (768, 1280)}}


def media_cfg():
    return CFG.get('media') or {}


def video_frames(seconds):   # LTX wants 8 x n + 1 frames
    fps = int(media_cfg().get('fps') or 25)
    return max(9, min(257, 8 * int(float(seconds) * fps / 8) + 1))   # 5 s -> 121, 10 s -> 249


def media_ready():
    m = media_cfg()
    cli = m.get('cli') or ''
    if not (os.path.isfile(cli) and os.access(cli, os.X_OK)):
        return False, 'The picture and video tool (draw-things-cli) is not set up on this Mac yet.', {}
    have = {}
    for k in ('imageModel', 'videoModel'):
        p = os.path.join(m.get('modelsDir') or '', m.get(k) or '')
        try:
            have[k] = os.path.isfile(p)
        except OSError:
            have[k] = False
    if not any(have.values()):
        return False, 'No picture or video model was found on this Mac.', have
    return True, '', have


def op_media_new(a, body):
    mode = a.get('mode')
    if mode not in MEDIA:
        raise ValueError('Choose picture or video.')
    prompt = re.sub(r'\s+', ' ', str(a.get('prompt') or '')).strip()[:2000]
    if not prompt:
        raise ValueError('Say what to make.')
    ok, why, have = media_ready()
    if not ok:
        raise ValueError(why)
    if not have.get('imageModel' if mode == 'image' else 'videoModel'):
        raise ValueError('The ' + ('picture' if mode == 'image' else 'video') + ' model is not downloaded on this Mac yet.')
    shape = a.get('shape') if a.get('shape') in SHAPES else 'auto'
    seconds = max(1, min(10, int(a.get('seconds') or 5)))
    jid = uuid.uuid4().hex[:12]
    os.makedirs(job_dir(jid))
    j = {'id': jid, 'name': prompt[:60], 'kind': mode, 'prompt': prompt, 'shape': shape, 'seconds': seconds if mode == 'video' else None,
         'state': 'new', 'made': int(time.time() * 1000), 'files': {}, 'needSource': bool(a.get('source'))}
    frm = a.get('from') or ''
    if frm:                                  # "change this": the earlier result becomes the starting point
        src = read_job(frm)
        p = file_path(src, 'result')
        if not p or not os.path.isfile(p):
            raise ValueError('That earlier picture or video is no longer on the Mac.')
        ext = os.path.splitext(p)[1].lower()
        shutil.copyfile(p, os.path.join(job_dir(jid), 'source' + ext))
        sz = os.path.getsize(p)
        j['files']['source'] = {'name': (src.get('name') or 'earlier') + ext, 'file': 'source' + ext, 'size': sz, 'got': sz, 'type': mimetypes.guess_type(p)[0] or 'application/octet-stream'}
        j['needSource'] = True
        if shape == 'auto' and src.get('shape') in SHAPES:
            j['shape'] = src['shape']
    if not j['needSource'] or j['files'].get('source'):
        j.update(state='waiting', progress=0, note='Waiting for its turn')
        save_job(j)
        WORK.set()
    else:
        save_job(j)
    return {'job': public(j)}, None


def op_media_job(a, body):
    j = read_job(a['job'])
    if j.get('kind') not in MEDIA:
        raise ValueError('That is not a TrivediAI picture or video.')
    o = public(j)
    with LOCK:
        o['ahead'] = sum(1 for x in all_jobs() if x['state'] in ('waiting', 'working') and x.get('made', 0) < j.get('made', 0)) if j['state'] == 'waiting' else 0
    return {'job': o, 'now': int(time.time() * 1000)}, None


def run(cmd, timeout=60):
    try:
        return subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout).stdout.decode('utf-8', 'replace')
    except Exception as x:
        return str(x)


def picture_size(p):
    out = run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', p])
    w, h = re.search(r'pixelWidth:\s*(\d+)', out), re.search(r'pixelHeight:\s*(\d+)', out)
    return (int(w.group(1)), int(h.group(1))) if w and h else (0, 0)


def prepare_source(j, d, logf):
    """The uploaded picture (or one frame of an uploaded video) as a PNG of exactly the size we will make, filled and centred."""
    src = file_path(j, 'source')
    still = src
    if os.path.splitext(src)[1].lower() in VID:             # a video: take one frame with macOS's own preview maker
        tmp = os.path.join(d, 'frame')
        shutil.rmtree(tmp, ignore_errors=True)
        os.makedirs(tmp)
        logf.write(run(['qlmanage', '-t', '-s', '2048', '-o', tmp, src], 90).encode())
        got = [os.path.join(tmp, x) for x in os.listdir(tmp) if x.lower().endswith('.png')]
        if not got:
            raise RuntimeError('Could not take a picture out of the uploaded video.')
        still = got[0]
    sw, sh = picture_size(still)
    if not sw or not sh:
        raise RuntimeError('Could not read the uploaded picture.')
    if j.get('shape') not in SHAPES:                       # "auto": follow the upload's own shape
        j['shape'] = 'wide' if sw > sh * 1.15 else ('tall' if sh > sw * 1.15 else 'square')
    W, H = SHAPES[j['shape']][j['kind']]
    f = max(W / sw, H / sh)
    out = os.path.join(d, 'start.png')
    logf.write(run(['sips', '-s', 'format', 'png', '--resampleHeightWidth', str(int(sh * f + 0.999)), str(int(sw * f + 0.999)), still, '--out', out], 90).encode())
    logf.write(run(['sips', '--cropToHeightWidth', str(H), str(W), out], 90).encode())
    if picture_size(out) != (W, H):
        raise RuntimeError('Could not prepare the uploaded picture.')
    return out


def free_chat_memory(logf):
    """Before a video: wait for chat answers to finish (up to 2 minutes), then ask Ollama to let go of its models."""
    t0 = time.time()
    while time.time() - t0 < 120:
        with LOCK:
            if not any(not v['done'] for v in AI.values()):
                break
        time.sleep(2)
    try:
        with ollama('/api/ps', timeout=6) as r:
            names = [m.get('name') for m in (json.loads(r.read()).get('models') or []) if m.get('name')]
        for n in names:
            with ollama('/api/generate', {'model': n, 'keep_alive': 0}, timeout=60) as r:
                r.read()
            logf.write(('let go of chat model ' + n + '\n').encode())
    except Exception as x:
        logf.write(('could not ask Ollama to let go: ' + str(x)[:200] + '\n').encode())


def run_media(j):
    d = job_dir(j['id'])
    m = media_cfg()
    video = j['kind'] == 'video'
    logf = open(os.path.join(d, 'log.txt'), 'ab')
    try:
        ok, why, have = media_ready()
        if not ok:
            return 'failed', why
        start = prepare_source(j, d, logf) if (j.get('files') or {}).get('source') else None
        if j.get('shape') not in SHAPES:
            j['shape'] = 'wide'
        W, H = SHAPES[j['shape']][j['kind']]
        frames = video_frames(j.get('seconds') or 5) if video else 0
        eta = int(40 + frames * 1.3 * (W * H) / (1280 * 768)) if video else 30
        with LOCK:
            jj = read_job(j['id'])
            jj.update(shape=j['shape'], w=W, h=H, eta=eta, note='Making your video' if video else 'Making your picture')
            save_job(jj)
        out = os.path.join(d, 'result.mp4' if video else 'result.png')
        if os.path.exists(out):
            os.remove(out)
        if video:
            free_chat_memory(logf)
        cmd = [m['cli'], 'generate', '--local', '--no-download-missing', '--disable-preview',   # always on this Mac; never downloads a model by surprise
               '--model', m['videoModel' if video else 'imageModel'], '--prompt', j['prompt'], '--width', str(W), '--height', str(H), '--output', out]
        if m.get('modelsDir'):
            cmd += ['--models-dir', m['modelsDir']]
        if video:
            cmd += ['--frames', str(frames), '--video-format', 'h264']
        if start:
            cmd += ['--image', start, '--crop'] + ([] if video else ['--strength', str(m.get('editStrength', 0.65))])
        cmd += [str(x) for x in (m.get('videoArgs') if video else m.get('imageArgs')) or []]
        logf.write(('\n$ ' + ' '.join(cmd) + '\n').encode())
        logf.flush()
        with LOCK:
            if read_job(j['id']).get('cancel'):
                return 'cancelled', ''
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            RUNNING['proc'] = proc
        buf, last = b'', 0
        while True:
            ch = proc.stdout.read(256)
            if not ch:
                break
            logf.write(ch)
            logf.flush()
            buf = (buf + ch)[-400:]
            pc = re.findall(rb'(\d{1,3})(?:\.\d+)?\s?%', buf)
            if pc and time.time() - last > 2:
                last = time.time()
                set_progress(j['id'], min(99, int(pc[-1])), 'Making your video' if video else 'Making your picture')
        code = proc.wait()
        if read_job(j['id']).get('cancel'):
            return 'cancelled', ''
        if code != 0 or not os.path.isfile(out) or os.path.getsize(out) == 0:
            text = re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', buf.decode('utf-8', 'replace'))   # no terminal colour codes in the message
            lines = [l.strip() for l in text.splitlines() if l.strip() and 'Quitting now' not in l]
            why = next((l for l in reversed(lines) if 'error' in l.lower()), lines[-1] if lines else '')
            return 'failed', ('The picture and video tool stopped with a problem (code %s). %s' % (code, why[:200])).strip()
        with LOCK:
            jj = read_job(j['id'])
            jj['files']['result'] = {'name': 'result' + os.path.splitext(out)[1], 'file': os.path.basename(out), 'size': os.path.getsize(out), 'got': os.path.getsize(out), 'type': 'video/mp4' if video else 'image/png'}
            save_job(jj)
        if CFG.get('copyTo'):
            try:
                os.makedirs(CFG['copyTo'], exist_ok=True)
                safe = re.sub(r'[^A-Za-z0-9 ._-]', '_', j.get('name') or 'TrivediAI').strip()[:50] or 'TrivediAI'
                shutil.copyfile(out, os.path.join(CFG['copyTo'], 'TrivediAI %s %s%s' % (safe, j['id'][:6], os.path.splitext(out)[1])))
            except OSError as x:
                logf.write(('\nCould not copy to ' + CFG['copyTo'] + ': ' + str(x) + '\n').encode())
        return 'done', ''
    finally:
        RUNNING['proc'] = None
        logf.close()


OPS = {'info': op_info, 'jobs': op_jobs, 'new': op_new, 'write': op_write, 'start': op_start, 'cancel': op_cancel, 'delete': op_delete, 'read': op_read, 'log': op_log,
       'ai_models': op_ai_models, 'ai_start': op_ai_start, 'ai_read': op_ai_read, 'ai_stop': op_ai_stop,
       'media_new': op_media_new, 'media_job': op_media_job}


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
    mok, mwhy, have = media_ready()
    return {'version': VERSION, 'engineReady': ok, 'engine': what, 'busy': RUNNING['job'], 'freeGB': round(free / 1024 ** 3, 1), 'host': os.uname().nodename if hasattr(os, 'uname') else '',
            'media': {'ready': mok, 'why': mwhy, 'image': bool(have.get('imageModel')), 'video': bool(have.get('videoModel'))}}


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
        MEDIA_RUN['video'] = nxt.get('kind') == 'video'
        try:
            state, err = run_media(nxt) if nxt.get('kind') in MEDIA else run_job(nxt)
        except Exception as x:
            state, err = 'failed', str(x)[:300]
        MEDIA_RUN['video'] = False
        with LOCK:
            try:
                j = read_job(nxt['id'])
                j.update(state=state, error=err, ended=int(time.time() * 1000), progress=100 if state == 'done' else j.get('progress', 0), note={'done': 'Done', 'failed': 'Stopped with a problem', 'cancelled': 'Cancelled'}[state])
                j.pop('cancel', None)
                save_job(j)
                if state in ('done', 'failed') and j.get('kind', 'faceswap') == 'faceswap':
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
