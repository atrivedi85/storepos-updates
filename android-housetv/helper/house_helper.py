#!/usr/bin/env python3
"""My House helper. Runs on the owner's Mac at home.

It looks at the cameras through Home Assistant, finds cars and people in the pictures, and tells Home Assistant what it saw
(sensor.my_house_view). Every My House app (phone, TV) then shows that, instead of each one doing the looking itself.
Which cameras and parking spots to look at comes from the app (sensor.my_house_setup); nothing about the house is in this file.
The Home Assistant key is read from config.json next to this file and is never written anywhere else.
Model: YOLOX-S (Apache-2.0, Megvii), run with onnxruntime (MIT)."""
import hashlib, io, json, os, sys, time, datetime, traceback, urllib.request, urllib.error, uuid, zipfile
import numpy as np
from PIL import Image
import onnxruntime as ort

D = os.path.dirname(os.path.abspath(__file__))
CFG = json.load(open(os.environ.get('HOUSE_CONFIG', os.path.join(D, 'config.json'))))
HA = CFG['ha'].rstrip('/'); TOKEN = CFG['token']; EVERY = float(CFG.get('every', 15))
SETUP, VIEW, ASK, PACKS = 'sensor.my_house_setup', 'sensor.my_house_view', 'sensor.my_house_ask', 'sensor.my_house_pack'
PACK = os.path.join(D, 'pack'); PART = 8 * 1024 * 1024   # the house itself (pictures, 3D models, the list of rooms and cameras): only on this Mac and in Home Assistant
# Following people as they walk: a camera that sees a person is looked at about once a second (at most FOLLOW_MAX cameras at a time),
# until nobody has been in its picture for FOLLOW_KEEP seconds. "follow": false in config.json switches it off (back to the slow round only).
FOLLOW = CFG.get('follow', True) is not False; FOLLOW_MAX = int(CFG.get('follow_max', 3)); FOLLOW_KEEP = float(CFG.get('follow_keep', 20))
# The Mac is only kept busy when a camera itself reports a person or a car: then that one camera is looked at (now, and twice more
# while things settle). Besides that there is only a slow round, every camera once in ROUND seconds, in case a report was missed.
ROUND = float(CFG.get('round', 300))
# A coat, a statue or a big toy can look like a person to the finder, all day long. Real people move, at least a little: a shape that
# sits in exactly the same place for STILL seconds is furniture and is left out, until it has been gone for a while.
STILL = float(CFG.get('still', 1200)); STILLS = os.path.join(D, 'still.json')
FRESH = max(600, 2.5 * ROUND)   # people from a camera that gave no usable picture for this long are forgotten
SZ = 640; VEH = (2, 5, 7)   # car, bus, truck; class 0 is a person

def log(*a):
    print(time.strftime('%m-%d %H:%M:%S'), *a, flush=True)

def ha(path, body=None, raw=False, timeout=12):
    r = urllib.request.Request(HA + path, data=None if body is None else json.dumps(body).encode(),
                               headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(r, timeout=timeout) as f:
        d = f.read()
    return d if raw else json.loads(d)

def state(e):
    try:
        return ha('/api/states/' + e)
    except urllib.error.HTTPError as x:
        if x.code == 404: return None
        raise

_grid = None
def find(sess, im):
    """im: PIL RGB. Returns [score, x0, y0, x1, y1, 1 person / 0 car] as parts of the picture."""
    global _grid
    w, h = im.size; r = min(SZ / w, SZ / h); fw, fh = round(w * r), round(h * r)
    p = np.full((SZ, SZ, 3), 114, np.uint8); p[:fh, :fw] = np.asarray(im.resize((fw, fh), Image.BILINEAR))
    x = p[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32)          # the model wants blue, green, red
    o = sess.run(None, {sess.get_inputs()[0].name: x})[0][0].copy()
    if _grid is None:
        g, s = [], []
        for st in (8, 16, 32):
            n = SZ // st; yy, xx = np.meshgrid(np.arange(n), np.arange(n), indexing='ij')
            g.append(np.stack([xx, yy], 2).reshape(-1, 2)); s.append(np.full((n * n, 1), st))
        _grid = (np.concatenate(g), np.concatenate(s))
    g, s = _grid
    o[:, :2] = (o[:, :2] + g) * s; o[:, 2:4] = np.exp(o[:, 2:4]) * s
    veh = o[:, [5 + c for c in VEH]].max(1); per = o[:, 5]; who = per > veh; sc = o[:, 4] * np.maximum(veh, per)
    out = []
    for i in np.argsort(-sc):
        if sc[i] < .3: break
        cx, cy, bw, bh = o[i, :4]; b = [float(sc[i]), (cx - bw / 2) / fw, (cy - bh / 2) / fh, (cx + bw / 2) / fw, (cy + bh / 2) / fh, int(who[i])]
        if all(a[5] != b[5] or iou(a, b) < .45 for a in out): out.append(b)
    return out

def iou(a, b):
    x = max(0, min(a[3], b[3]) - max(a[1], b[1])); y = max(0, min(a[4], b[4]) - max(a[2], b[2])); i = x * y
    return i / ((a[3] - a[1]) * (a[4] - a[2]) + (b[3] - b[1]) * (b[4] - b[2]) - i + 1e-9)

def bare(im, fl, rf):
    """A parking spot: how much of its floor looks like the bare floor next to it (0 to 1). A parked car hides the floor."""
    w, h = im.size; r = min(416 / w, 416 / h); a = np.asarray(im.resize((round(w * r), round(h * r)), Image.BILINEAR)).astype(np.float32); h, w = a.shape[:2]
    def feat(z):
        p = a[int(z[1] * h):max(int(z[1] * h) + 1, int(np.ceil(z[3] * h))), int(z[0] * w):max(int(z[0] * w) + 1, int(np.ceil(z[2] * w)))].reshape(-1, 3)
        s = p.sum(1) + 1; return np.stack([s / 3, p[:, 0] / s * 255, p[:, 1] / s * 255], 1)
    R, F = feat(rf), feat(fl)
    if not len(R) or not len(F): return 1.0
    m = R.mean(0); lim = 3 * np.maximum(R.std(0), [10, 3, 3])
    return float((np.abs(F - m) < lim).all(1).mean())

def warm(im, fl):
    """A parking spot on a warm-coloured floor (tan, brown): how much of it shows that floor colour (0 to 1). Cars are white, grey
    or black, so a parked car takes the colour away. This does not care how bright the room is. None = a black-and-white
    night picture, where colour says nothing."""
    w, h = im.size; r = min(416 / w, 416 / h); a = np.asarray(im.resize((round(w * r), round(h * r)), Image.BILINEAR)).astype(np.float32); h, w = a.shape[:2]
    if float(np.abs(a[:, :, 0] - a[:, :, 2]).mean() / (a.mean() + 1)) < .03: return None
    p = a[int(fl[1] * h):max(int(fl[1] * h) + 1, int(np.ceil(fl[3] * h))), int(fl[0] * w):max(int(fl[0] * w) + 1, int(np.ceil(fl[2] * w)))].reshape(-1, 3); s = p.sum(1) + 1
    return float((((p[:, 0] - p[:, 2]) / s > .05) & (p[:, 0] >= p[:, 1]) & (p[:, 1] >= p[:, 2])).mean()) if len(p) else None

def night(im, fl, rf):
    """The same question on a black-and-white night picture: how much of the spot is about as bright as the bare floor (0 to 1)."""
    w, h = im.size; a = np.asarray(im.convert('L')).astype(np.float32)
    cut = lambda z: a[int(z[1] * h):max(int(z[1] * h) + 1, int(np.ceil(z[3] * h))), int(z[0] * w):max(int(z[0] * w) + 1, int(np.ceil(z[2] * w)))]
    m = float(np.median(cut(rf)))
    if m < 12: return None
    q = cut(fl) / m; return float(((q > .45) & (q < 1.35)).mean())

def inz(b, z):
    x, y = (b[1] + b[3]) / 2, (b[2] + b[4]) / 2
    return z[0] <= x <= z[2] and z[1] <= y <= z[3]

def place(walk, x, y):
    """Where a person stands on the house picture. walk: the same four floor corners in the camera picture (img, as parts of
    the picture) and on the house picture (pic, in its own dots), in the order near-left, near-right, far-right, far-left."""
    A, b = [], []
    for (u, v), (X, Y) in zip(walk['img'], [(0, 0), (1, 0), (1, 1), (0, 1)]):
        A += [[u, v, 1, 0, 0, 0, -X * u, -X * v], [0, 0, 0, u, v, 1, -Y * u, -Y * v]]; b += [X, Y]
    h = np.append(np.linalg.solve(np.array(A, float), np.array(b, float)), 1).reshape(3, 3)
    q = h @ [x, y, 1]; w = q[2] if abs(q[2]) > 1e-6 else 1e-6; s, t = float(q[0] / w), float(q[1] / w)
    if w < 0: t = 1.0                                              # above the horizon of that floor: as far away as the room goes
    s, t = min(1, max(0, s)), min(1, max(0, t)); P = walk['pic']    # never outside the room
    return [round((1 - s) * (1 - t) * P[0][i] + s * (1 - t) * P[1][i] + s * t * P[2][i] + (1 - s) * t * P[3][i]) for i in (0, 1)]

def upload(name, data):
    """Puts one file into Home Assistant's own media folder (only signed-in people can read it there)."""
    b = uuid.uuid4().hex; nl = b'\r\n'
    body = b''.join([b'--', b.encode(), nl, b'Content-Disposition: form-data; name="media_content_id"', nl, nl, b'media-source://media_source/local/.', nl,
                     b'--', b.encode(), nl, ('Content-Disposition: form-data; name="file"; filename="%s"' % name).encode(), nl, b'Content-Type: image/png', nl, nl, data, nl, b'--', b.encode(), b'--', nl])
    r = urllib.request.Request(HA + '/api/media_source/local_source/upload', data=body, headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'multipart/form-data; boundary=' + b})
    with urllib.request.urlopen(r, timeout=120) as f: f.read()

class Pack:
    """Keeps the house in Home Assistant the same as the folder 'pack' next to this file. The apps fetch it from there after sign-in."""
    def __init__(self): self.stamp = None; self.info = None; self.at = 0
    def sync(self):
        if time.time() - self.at < 30 or not os.path.exists(os.path.join(PACK, 'config.json')): return
        self.at = time.time()
        names = sorted(f for f in os.listdir(PACK) if not f.startswith('.') and os.path.isfile(os.path.join(PACK, f)))
        stamp = [(f, os.path.getsize(os.path.join(PACK, f)), int(os.path.getmtime(os.path.join(PACK, f)))) for f in names]
        if stamp != self.stamp or not self.info:
            if any(time.time() - m < 5 for _, _, m in stamp): return          # still being copied in
            z = io.BytesIO()
            with zipfile.ZipFile(z, 'w', zipfile.ZIP_STORED) as o:
                for f in names: o.writestr(zipfile.ZipInfo(f, (2026, 1, 1, 0, 0, 0)), open(os.path.join(PACK, f), 'rb').read())
            data = z.getvalue(); sha = hashlib.sha256(data).hexdigest(); ver = sha[:16]; up = os.path.join(D, 'pack-up.json'); info = None
            try: info = json.load(open(up))
            except Exception: pass
            if not info or info.get('ver') != ver:
                parts = [data[i:i + PART] for i in range(0, len(data), PART)]; info = {'ver': ver, 'sha256': sha, 'size': len(data), 'parts': []}
                for i, p in enumerate(parts):
                    n = 'my-house-%s-%d.png' % (ver, i)   # not a picture: Home Assistant only hands out files with a media name
                    try: upload(n, p)
                    except urllib.error.HTTPError as e: log('house: Home Assistant answered %d for %s (%s)' % (e.code, n, e.read()[:160].decode('utf-8', 'replace')))
                    back = ha('/media/local/' + n, raw=True, timeout=120)
                    if hashlib.sha256(back).digest() != hashlib.sha256(p).digest(): raise RuntimeError('the copy in Home Assistant is not the same as ' + n)
                    info['parts'].append(n)
                json.dump(info, open(up, 'w')); log('house: put into Home Assistant, %d files, %.1f MB, version %s' % (len(names), len(data) / 1e6, ver))
            self.stamp = stamp; self.info = info
        s = state(PACKS)
        if not s or s['state'] != self.info['ver']:
            ha('/api/states/' + PACKS, {'state': self.info['ver'], 'attributes': {'friendly_name': 'My House pictures', 'v': 1, **self.info}})

class House:
    def __init__(self):
        so = ort.SessionOptions(); so.intra_op_num_threads = int(CFG.get('threads', 2))
        self.sess = ort.InferenceSession(os.path.join(D, 'yolox_s.onnx'), so, providers=['CPUExecutionProvider'])
        self.at, self.cars, self.own, self.sure, self.asked, self.setup, self.hash, self.k, self.said = {}, {}, {}, set(), '', None, None, 0, ''
        self.was, self.woke, self.todo, self.of, self.ofat = {}, '', [], {}, None
        self.hot, self.trk, self.miss, self.still, self.fk, self.cpu = {}, {}, {}, {}, 0, [time.time(), time.process_time(), 0]
        self.good = {}; self.fur = {}; self.listat = None; self.list = {}
        try: self.fur = json.load(open(STILLS))
        except Exception: pass
        self.pack = Pack(); self.born = os.path.getmtime(os.path.abspath(__file__))
        try: self.setup = json.load(open(os.path.join(D, 'setup.json'))); self.hash = self.setup.get('hash')
        except Exception: pass

    def furniture(self, cam, boxes):
        """Takes out the shapes that have not moved at all for a long time. Every shape seen is remembered with when it was first there."""
        now = time.time(); L = self.fur.setdefault(cam, []); out = []; n0 = sum(f['fix'] for f in L)
        for b in boxes:
            if not b[5] or b[0] < .3: out.append(b); continue
            f = max(L, key=lambda f: iou(f['b'], b), default=None)
            if f and iou(f['b'], b) >= (.6 if f['fix'] else .8):
                f['last'] = now; f['n'] += 1
                if not f['fix'] and now - f['first'] >= STILL and f['n'] >= 4: f['fix'] = True
                if f['fix']: continue
            elif b[0] >= .45: L.append({'b': b[:], 'first': now, 'last': now, 'n': 1, 'fix': False})
            out.append(b)
        self.fur[cam] = [f for f in L if now - f['last'] < (3 * 86400 if f['fix'] else 2.5 * ROUND)][-40:]
        n = sum(f['fix'] for f in self.fur[cam])
        if n != n0:
            log('%s: %d shape(s) there never move, left out from now on' % (cam.split('.')[-1], n))
            json.dump({c: [f for f in l if f['fix']] for c, l in self.fur.items()}, open(STILLS, 'w'), default=float)
        return out

    def show(self):
        """For finding out what the helper sees: put a camera's name in show.txt, and its picture and boxes land in the folder 'show'."""
        p = os.path.join(D, 'show.txt')
        try: cams = [c for c in open(p).read().split() if c.startswith('camera.') and all(x.isalnum() or x in '._' for x in c)]
        except OSError: return
        os.remove(p); o = os.path.join(D, 'show'); os.makedirs(o, exist_ok=True); info = {}
        for c in cams[:4]:
            try:
                d = ha('/api/camera_proxy/' + c + '?width=960&height=540', raw=True); open(os.path.join(o, c + '.jpg'), 'wb').write(d); info[c] = find(self.sess, Image.open(io.BytesIO(d)).convert('RGB'))
            except Exception as e: info[c] = type(e).__name__
        info['reports'] = {i: [(state(i) or {}).get(k) for k in ('state', 'last_changed')] for i in (self.setup or {}).get('wake', [])}
        v = state(VIEW); info['view'] = v and v['attributes']; json.dump(info, open(os.path.join(o, 'show.json'), 'w'), indent=1, default=float)

    def one(self, cam):
        spots = [s for s in self.setup.get('spots', []) if s['camera'] == cam]; people = [p for p in self.setup.get('people', []) if p['camera'] == cam]
        try: im = Image.open(io.BytesIO(ha('/api/camera_proxy/' + cam + '?width=960&height=540', raw=True))).convert('RGB')
        except Exception as e: return self.say('no picture from ' + cam.split('.')[-1] + ': ' + type(e).__name__)
        if np.asarray(im.resize((64, 36))).mean() < 16: return       # too dark to tell: keep what was last seen
        boxes = self.furniture(cam, find(self.sess, im)); what = []
        for c in {tuple(s['crop']) for s in spots if s.get('crop')}:   # a closer look at one part of the picture: finds far or dark cars
            w, h = im.size
            for b in find(self.sess, im.crop((int(c[0] * w), int(c[1] * h), int(c[2] * w), int(c[3] * h)))):
                if not b[5]: boxes.append([b[0], c[0] + b[1] * (c[2] - c[0]), c[1] + b[2] * (c[3] - c[1]), c[0] + b[3] * (c[2] - c[0]), c[1] + b[4] * (c[3] - c[1]), 0]); self.good[cam] = time.time()
        for s in spots:
            c = self.cars.setdefault(s['id'], {'on': False, 'n': 0}); lo, hi = s.get('lo', .35), s.get('hi', .6)
            f = None if not s.get('floor') else warm(im, s['floor']) if s.get('warm') else bare(im, s['floor'], s['ref'])
            dark = f is None and s.get('floor') and s.get('warm')
            if dark: f, lo, hi = night(im, s['floor'], s['ref']), .3, .7
            hit = any(not b[5] and inz(b, s['zone']) and (s.get('floor') or (b[0] >= .5 and (b[3] - b[1]) * (b[4] - b[2]) >= .008)) for b in boxes)
            if f is not None:                                         # the floor decides; in between, the car finder, else no change
                if dark and hit: pass                                 # at night a car that is plainly seen counts
                elif f < lo: hit = True
                elif f > hi: hit = False
                elif not hit: hit = c['on']
            elif s.get('floor') and not hit: hit = c['on']            # a night picture: the floor says nothing, so no change
            if s['id'] not in self.sure: self.sure.add(s['id']); c['on'] = hit; c['n'] = 0
            elif hit == c['on']: c['n'] = 0
            else:
                c['n'] += 1
                if c['n'] >= (2 if hit else 3): c['on'] = hit; c['n'] = 0   # two looks to add a car, three to take one away
            if c['on']: what.append(s['id'])
        o = self.own[cam] = {}; at = self.at[cam] = []
        for p in people:
            got = [b for b in boxes if b[5] and b[0] >= .45 and b[4] - b[2] >= p.get('min', .12) and (not p.get('zone') or inz(b, p['zone']))]
            o[p['key']] = o.get(p['key'], False) or bool(got)
            if got: what.append(p['key'])
            if p.get('walk'):                                         # feet = the middle of the bottom of the box
                for b in got[:4]:
                    x, y = place(p['walk'], (b[1] + b[3]) / 2, min(1, b[4])); at.append({'k': p['key'], 'f': p.get('floor', '1'), 'x': x, 'y': y})
        # steady steps: each person is drawn half way between where they were and where they are now; one missed look keeps them in place
        old = self.trk.get(cam, [])
        if not at and old and self.hot.get(cam, 0) > time.time() and self.miss.get(cam, 0) < 2: self.miss[cam] = self.miss.get(cam, 0) + 1; at.extend(old)
        else:
            self.miss[cam] = 0; left = list(old)
            for a in at:
                near = min((o for o in left if o['k'] == a['k']), key=lambda o: (o['x'] - a['x']) ** 2 + (o['y'] - a['y']) ** 2, default=None)
                if near: left.remove(near); a['x'] = round((near['x'] + a['x']) / 2); a['y'] = round((near['y'] + a['y']) / 2)
        # worth following only while somebody moves: a person who appeared, or one who is not where they were (a coat on a chair
        # that the finder takes for a person never moves, so it never keeps the Mac busy)
        raw = [(a['x'], a['y']) for a in at] if not self.miss[cam] else None
        if raw is not None:
            was = self.still.get(cam, [])
            if raw and (len(raw) != len(was) or any(min((x - u) ** 2 + (y - v) ** 2 for u, v in was) > 30 ** 2 for x, y in raw)): self.hot[cam] = time.time() + FOLLOW_KEEP; self.still[cam] = raw
            elif not raw: self.still[cam] = []
        self.trk[cam] = [dict(a) for a in at]
        return what

    def say(self, t):
        if t != self.said: self.said = t; log(t)

    def tell(self):
        for c in list(self.own):
            if time.time() - self.good.get(c, 0) > FRESH and (self.own[c] or self.at.get(c)): self.own[c] = {}; self.at[c] = []; self.trk[c] = []
        now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        ha('/api/states/' + VIEW, {'state': now, 'attributes': {'friendly_name': 'My House helper', 'v': 1, 'asked': self.asked,
            'cars': {k: bool(v['on']) for k, v in self.cars.items()}, 'own': self.own, 'at': [a for l in self.at.values() for a in l]}})

    def step(self):
        """One look (or every camera, when somebody pressed refresh). Returns how long to rest."""
        s = state(SETUP)
        if s and s['attributes'].get('spots') is not None and s['attributes'].get('hash') != self.hash:
            self.setup = s['attributes']; self.hash = self.setup.get('hash'); self.sure.clear(); self.cars = {}; self.own = {}; self.at = {}
            json.dump(self.setup, open(os.path.join(D, 'setup.json'), 'w')); log('got the list of cameras and parking spots from the app')
        if not self.setup:
            self.say('waiting: open the My House app once, so it can tell me which cameras to watch'); return 3
        self.house()
        cams = list(dict.fromkeys(c['camera'] for c in self.setup.get('spots', []) + self.setup.get('people', [])))
        if not cams: return 10
        a = state(ASK); want = a['state'] if a else ''
        rush = bool(want) and want != self.asked; why = 'refresh asked'
        if self.woke: rush = True; why = self.woke; self.woke = ''
        now = time.time(); due = list(dict.fromkeys(c for t, c in self.todo if t <= now and c in cams)); self.todo = [x for x in self.todo if x[0] > now]
        seen = []
        if rush: self.sure.clear(); look = cams; self.todo = []
        elif due:
            look = due; why = 'alert, looked at ' + ', '.join(c.split('.')[-1].replace('_high_resolution_channel', '') for c in due)
            self.sure -= {s['id'] for s in self.setup.get('spots', []) if s['camera'] in due}
        else: look = [cams[self.k % len(cams)]]; self.k += 1
        for cam in look: seen += self.one(cam) or []
        if rush: self.asked = want
        if rush or due: log(why + ': ' + (', '.join(seen) or 'nothing seen'))
        self.tell(); self.say('watching ' + str(len(cams)) + ' cameras')
        return 0 if rush else ROUND / len(cams)

    def house(self):
        """The parking spots and rooms in the house's own list (pack/config.json) go before what an app sent: an app may still have an old house."""
        p = os.path.join(PACK, 'config.json')
        try: at = os.path.getmtime(p)
        except OSError: return
        if at != self.listat:
            try: c = json.load(open(p)); self.list = {k: c[k] for k in ('spots', 'people') if c.get(k)}
            except Exception: return                                 # still being copied in: next time
            self.listat = at; self.sure.clear()
        self.setup.update(self.list)

    def follow(self):
        """Look again at the cameras that have a person in the picture, so the figure in the house walks with them."""
        if not FOLLOW or not self.setup: return
        now = time.time(); self.hot = {c: t for c, t in self.hot.items() if t > now}
        cams = sorted(self.hot)
        if cams:
            n = min(FOLLOW_MAX, len(cams))
            for i in range(n): self.one(cams[(self.fk + i) % len(cams)])
            self.fk += n; self.cpu[2] += n; self.tell()
        if now - self.cpu[0] >= 300:                                   # every five minutes: how busy this made the Mac
            used = (time.process_time() - self.cpu[1]) / (now - self.cpu[0])
            if self.cpu[2]: log('following people: %d looks in 5 minutes, using %.0f%% of one processor core' % (self.cpu[2], used * 100))
            self.cpu = [now, time.process_time(), 0]

    def cams_of(self):
        """Which camera each report belongs to, from the house's own list (pack/config.json). A report from a camera I do not
        watch gives None: nothing to look at."""
        p = os.path.join(PACK, 'config.json')
        try: at = os.path.getmtime(p)
        except OSError: return self.of
        if at != self.ofat:
            self.ofat = at; m = {}
            try:
                c = json.load(open(p)); mine = {x['camera'] for x in self.setup.get('spots', []) + self.setup.get('people', [])}
                for w in c.get('watch', []):
                    for i in [w.get('when')] if isinstance(w.get('when'), str) else w.get('when') or []: m[i] = w.get('camera') if w.get('camera') in mine else None
                for n, l in (c.get('layers') or {}).items():
                    k = next((x['camera'] for x in self.setup.get('people', []) if x['key'] in (n, n[2:])), None)
                    for i in [l.get('when')] if isinstance(l.get('when'), str) else l.get('when') or []:
                        if k or i not in m: m[i] = k
            except Exception as e: log('could not read which camera each report belongs to: ' + type(e).__name__)
            self.of = m
        return self.of

    def alerts(self):
        """Did a camera just report a car or a person (the same alert UniFi Protect acts on)? One small question to Home Assistant."""
        ids = [i for i in (self.setup or {}).get('wake', []) if all(c.isalnum() or c in '._' for c in i)]
        if not ids: return False
        now = json.loads(ha('/api/template', {'template': '{{ [' + ','.join("states('%s')" % i for i in ids) + '] | tojson }}'}, raw=True))
        new = [i for i, v in zip(ids, now) if v == 'on' and self.was.get(i, v) != 'on']; self.was = dict(zip(ids, now))
        for i in new:   # look at the camera that reported it: now, and twice more while the car is still pulling in
            cam = self.cams_of().get(i, ''); t = time.time()
            if cam: self.todo += [(t, cam), (t + 8, cam), (t + 22, cam)]
            elif cam is not None: self.woke = 'alert from ' + i.split('.')[-1]   # a report I cannot tie to one camera: look at them all
        return bool(new)

    def run(self):
        while True:
            if os.path.getmtime(os.path.abspath(__file__)) != self.born: log('a new helper file is here: starting again'); sys.exit(0)   # launchd starts it again
            try: self.pack.sync()
            except Exception as e: self.say('house: could not put it into Home Assistant: ' + type(e).__name__ + ' ' + str(e)[:160])
            try: self.show()
            except Exception as e: self.say('show: ' + type(e).__name__)
            try: rest = self.step()
            except Exception as e: self.say('trouble: ' + type(e).__name__ + ' ' + str(e)[:120]); rest = 8
            end = time.time() + rest
            while time.time() < end:                                   # rest, but wake up at once when somebody presses refresh
                time.sleep(min(1, max(0, end - time.time())))
                try: self.follow()
                except Exception as e: self.say('trouble following: ' + type(e).__name__ + ' ' + str(e)[:120])
                try:
                    a = state(ASK)
                    if a and a['state'] and a['state'] != self.asked: break
                    if self.alerts() or self.woke or (self.todo and time.time() >= min(t for t, _ in self.todo)): break
                except Exception: pass

if __name__ == '__main__':
    if '--check' in sys.argv:
        try: print('Home Assistant says:', ha('/api/').get('message', 'ok')); sys.exit(0)
        except urllib.error.HTTPError as e: print('Home Assistant did not accept the key.' if e.code in (401, 403) else 'Home Assistant answered with error ' + str(e.code)); sys.exit(1)
        except Exception as e: print('Could not reach Home Assistant at ' + HA + ' (' + type(e).__name__ + ').'); sys.exit(1)
    try: os.nice(10)                                                # a background job: anything else on this Mac goes first
    except Exception: pass
    h = House()
    if '--once' in sys.argv:
        h.pack.sync()
        for _ in range(int(os.environ.get('LOOKS', '1'))): h.step()
    else: h.run()
