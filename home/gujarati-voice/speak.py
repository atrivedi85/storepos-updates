"""Makes the spoken Gujarati clips for Kid Quest with Maya 2 Native (voice Vaidehi). Words are said in small groups, because Maya is
steadier on longer lines, then cut apart; a group only counts if it gives exactly as many pieces as words. Each group is said until
three takes are usable (five at most) and a Gujarati speech recogniser (Whisper) picks the clearest take of every word. A take whose pieces
sit one place off is thrown away, a letter only counts between words that were heard right, and weak ones are said a few more times alone.
python speak.py jobs.json out_dir ffmpeg maya_repo"""
import difflib, json, os, re, subprocess, sys, time
import numpy as np
key = lambda t: '-'.join('%x' % ord(c) for c in t)
bare = lambda t: re.sub(r'[^\u0A80-\u0AFF]', '', t)

# --- how alike are the wanted text and what Whisper heard, 0 to 1 ---
OK, C, SIGN, FREE = .6, 'ક-હ', 'ાિીુૂૃેૈોૌ', dict(zip('અઆઇઉએઐઓઔ', ['', *'ાિુેૈોૌ']))
SAME = str.maketrans('ીૂઈઊષઁૅૉઍઑ', 'િુઇઉશંેોએઓ')                                                # written differently, said the same
CLOSE = (({}, 1), (str.maketrans('ખઘછઝઠઢથધફભ', 'કગચજટડતદપબ'), .8), (str.maketrans('ટઠડઢણળસ', 'તથદધનલશ'), .8))   # with/without breath; tongue back/front
DIGIT = {ord(c): w for d in ('૦૧૨૩૪૫૬૭૮૯', '0123456789') for c, w in zip(d, 'શૂન્ય એક બે ત્રણ ચાર પાંચ છ સાત આઠ નવ'.split())}
ENDS = {'ં': '(?<=.)[મનણ]$', 'ઃ': '(?<=.)હ[ાે]?$', 'ૈ': 'ા?ઇ$', 'ૌ': 'ા?ઉ$'}                       # કં heard as કમ, કઃ as કહ, કૈ as કઇ, કૌ as કઉ
def fold(t):
    t = bare(re.sub('૧૦|10', 'દસ', t).translate(DIGIT)).translate(SAME)
    return re.sub('જ્ઞ|ગ્ય', 'ગ્ન', t).replace('ઋ', 'રુ')
def syl(t):
    """(consonant, vowel, ં, ઃ) of a single letter or syllable, None for a longer word"""
    m = re.match('(?:((?:[%s]્)*[%s])([%s]?)|([%s]))(ં?)(ઃ?)$' % (C, C, SIGN, ''.join(FREE)), t)
    return m and (m[1] or '', m[2] if m[1] else FREE[m[3]], m[4], m[5])
def like(x, heard, part=False):
    """part=True: a cut-off or run-together word still counts as that word (for finding where a piece belongs)"""
    x, h, top = fold(x), fold(heard), 0
    if not x or not h: return 0
    if syl(x) and x[-1] in ENDS: h = re.sub(ENDS[x[-1]], x[-1], h)
    for tab, w in CLOSE:
        a, b = x.translate(tab), h.translate(tab); p, q = syl(a), syl(b)
        if p:
            if not q or p[0] != q[0]: continue
            v = {p[1], q[1]}; m = 1 if len(v) == 1 or p[0] and p[1:] == ('', '', '') and q[1] == 'ા' else .8 if v in ({'', 'ા'}, {'ે', 'ૈ'}, {'ો', 'ૌ'}) or p[0] and not any(p[1:]) else .3
            m *= (1 if p[2] == q[2] else .5 if p[2] else .8) * (1 if p[3] == q[3] else .8)
        else:
            m = difflib.SequenceMatcher(None, a, b).ratio(); i, j = (re.findall('[%s%s]' % (C, ''.join(FREE)), t) for t in (a, b))
            if not part and (i[:1] != j[:1] or len(i) != len(j) and (a in b or b in a)): m *= .5     # a piece of the word, or more than the word
        top = max(top, m * w)
    return top
def placed(items, heard):
    """None if the pieces are not in their own places, else for every item: can its place be trusted?"""
    k = len(items); L = [[m if m >= OK else 0 for m in (like(x, h, True) for h in heard)] for x in items]; T = np.zeros((k + 1, k + 1))
    for i in range(k):
        for j in range(k): T[i + 1, j + 1] = max(T[i, j + 1], T[i + 1, j], T[i, j] + L[i][j])
    ok = [like(x, h) >= OK for x, h in zip(items, heard)]; words = [i for i, x in enumerate(items) if not syl(fold(x))]; base = words or range(k)
    if T[k, k] > sum(L[i][i] for i in range(k)) + .3 or 2 * sum(ok[i] for i in base) < len(base): return None
    return [i in words or all(ok[j] for j in [w for w in words if w < i][-1:] + [w for w in words if w > i][:1]) for i in range(k)]

def split(wav, sr, want):
    """cuts at the quiet gaps; None unless it finds exactly the wanted number of pieces"""
    n = int(sr * .01); e = np.array([np.sqrt(np.mean(wav[i:i + n] ** 2)) for i in range(0, len(wav) - n + 1, n)])
    if not len(e) or e.max() < .003: return None
    for th in (.04, .025, .06):
        for gap in (12, 16, 20, 9, 25):
            out, st, q = [], None, 0
            for i, x in enumerate(e > e.max() * th):
                if x: st = i if st is None else st; q = 0
                elif st is not None:
                    q += 1
                    if q >= gap: out.append((st, i - q)); st = None
            if st is not None: out.append((st, len(e)))
            out = [(a, b) for a, b in out if b - a > 7]
            if len(out) == want: return [wav[max(0, a - 4) * n:(b + 9) * n] for a, b in out]
    return None
def tidy(a, sr):
    a = a / max(1e-4, np.abs(a).max()) * .85; f = max(1, min(len(a) // 4, int(sr * .015))); a = a.copy(); a[:f] *= np.linspace(0, 1, f); a[-f:] *= np.linspace(1, 0, f)
    return a.astype('float32')

def listener():
    import torch
    from transformers import pipeline
    def make(dev):
        asr = pipeline('automatic-speech-recognition', model='vasista22/whisper-gujarati-small', device=dev)
        def hear(wav, sr):                                                                    # 64 is room for the longest saying; without a limit it rambles on for minutes after a single letter
            x = np.interp(np.arange(0, len(wav), sr / 16000), np.arange(len(wav)), wav).astype('float32')
            return asr({'raw': np.concatenate([np.zeros(3200, 'float32'), x, np.zeros(3200, 'float32')]), 'sampling_rate': 16000}, generate_kwargs={'max_new_tokens': 64})['text']
        hear(np.sin(np.arange(12000) / 20).astype('float32') * .3, 24000); return hear
    if torch.backends.mps.is_available() and not os.environ.get('KQ_CPU'):
        try: return make('mps')
        except Exception as e: print('  the checker runs on the processor:', str(e)[:120], flush=True)
    return make('cpu')

def run(jobs, out, ff, say, hear):
    import soundfile as sf
    os.makedirs(out + '/voice', exist_ok=True); rep = []; t0 = time.time(); did = 0
    for n, items in enumerate(jobs, 1):
        done = out + '/voice/group%d.json' % n
        if os.path.exists(done):                                                              # run again carries on
            old = json.load(open(done, encoding='utf-8'))
            if not hear or [r['text'] for r in old] == items and (all('unsure' in r for r in old) or placed(items, [r['heard'] for r in old]) and all(like(r['text'], r['heard']) >= OK for r in old)):
                rep += old; continue
            print('group %d has a doubtful sound, saying it again' % n, flush=True)
        line = ' '.join(x if x[-1] in '?!' else x + '.' for x in items); best = {}
        def offer(names, parts, alone=False):
            parts = [tidy(p, 24000) for p in parts]; said = [hear(p, 24000) if hear else '' for p in parts]
            if hear: print('    heard: ' + ' | '.join(h.strip()[:20] or '-' for h in said), flush=True)
            sure = [True] * len(parts) if alone or not hear else placed(names, said)
            for x, p, heard, y in zip(names, parts, said, sure or []):
                sec = len(p) / 24000; m = like(x, heard); s = m - (.5 if sec > .9 + .2 * len(bare(x)) else 0) - (0 if y else 2)      # -2: only if nothing else turns up
                if x not in best or s > best[x][0]: best[x] = (s, p, m, heard, sec)
            return bool(sure)
        good = 0; weak = lambda x: x not in best or bool(hear) and best[x][0] < OK
        for seed in range(1, 6):
            t1 = time.time(); wav, sr = say(line, seed); parts = split(wav, sr, len(items)); use = bool(parts) and offer(items, parts); good += use
            print('  group %d, try %d: %.0f seconds of sound in %.0f seconds, %s' % (n, seed, len(wav) / sr, time.time() - t1, 'match ' + ' '.join('%.1f' % best[x][2] for x in items) if use else 'pieces in the wrong places, not used' if parts else 'did not split into %d' % len(items)), flush=True)
            if n == 1: sf.write(out + '/work/try%d.wav' % seed if os.path.isdir(out + '/work') else out + '/try%d.wav' % seed, wav, sr)
            if good == 3 or (good and all(b[2] > .95 and b[0] > .95 for b in best.values())): break
        spare = 6                                                                             # weak or missing ones: alone, the worst first
        for seed in range(11, 16):
            for x in sorted(filter(weak, items), key=lambda x: best[x][0] if x in best else -9):
                if x in best:                                                                 # there is a clip already: two tries at most, six in the whole group
                    if seed > 12 or not spare: continue
                    spare -= 1
                parts = split(*say(x + '. ' + x + '. ' + x + '.', seed), 3)
                if parts: offer([x] * 3, parts, True)
        got = []
        for x in items:
            if x not in best: print('  no sound for', x, flush=True); continue
            f = out + '/voice/' + key(x); sf.write(f + '.wav', best[x][1], 24000); subprocess.run([ff, '-y', '-loglevel', 'error', '-i', f + '.wav', '-ac', '1', '-b:a', '64k', f + '.mp3'], check=True); os.remove(f + '.wav')
            got.append({'text': x, 'key': key(x), 'match': round(best[x][2], 2), 'heard': best[x][3], 'sec': round(best[x][4], 2), 'unsure': weak(x)})
        words = [g for g in got if len(bare(g['text'])) > 2]
        if n == 1 and hear and words and np.mean([g['match'] for g in words]) < .35:
            print('STOPPED: the first words do not sound like Gujarati.'); print(json.dumps(got, ensure_ascii=False)); return None
        json.dump(got, open(done, 'w', encoding='utf-8'), ensure_ascii=False); rep += got; did += 1
        left = (time.time() - t0) / did * (len(jobs) - n); print('group %d of %d done, about %d minutes left   %s' % (n, len(jobs), round(left / 60), items[0]), flush=True)
    json.dump(rep, open(out + '/report.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    row = ''.join('<button data-t="%s" data-k="%s"%s>%s</button>' % (r['text'], r['key'], ' class="q"' if r.get('unsure', bool(hear) and r['match'] < OK) else '', r['text']) for r in rep)
    open(out + '/Listen.html', 'w', encoding='utf-8').write('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Listen</title><style>body{font:20px sans-serif;margin:20px}button{font-size:26px;margin:5px;padding:10px 14px;border-radius:12px;border:2px solid #bbb;background:#fff}.q{background:#fff3c4}.bad{background:#ffb3b3}</style><h2>Tap to hear. If one sounds wrong, tick the box and tap it.</h2><p>Yellow = the computer was not sure.</p><label><input type=checkbox id=b> Mark as wrong</label><div>' + row + '</div><p>Wrong ones (copy this to Claude): <b id=o></b></p><script>const a=new Audio();document.onclick=e=>{const x=e.target;if(!x.dataset.k)return;if(b.checked){x.classList.toggle("bad");o.textContent=[...document.querySelectorAll(".bad")].map(y=>y.dataset.t).join(", ")}else{a.src="voice/"+x.dataset.k+".mp3";a.play()}}</script>')
    print('FINISHED: %d clips' % len(rep), flush=True); return rep

if __name__ == '__main__':
    jobs = json.load(open(sys.argv[1], encoding='utf-8')); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from maya_mac import Maya
    m = Maya(sys.argv[4])
    try: hear = listener()
    except Exception as e: print('The checker could not load, so nothing is checked for you:', e, flush=True); hear = None
    if run(jobs, sys.argv[2], sys.argv[3], lambda t, s: m.say(t, seed=s), hear) is None: sys.exit(2)
