"""Makes the spoken Gujarati clips for Kid Quest with Maya 2 Native (voice Vaidehi). Words are said in small groups, because Maya is
steadier on longer lines, then cut apart; a group only counts if it gives exactly as many pieces as words. Each group is said up to
three times and a Gujarati speech recogniser (Whisper) picks the clearest take of every word.
python speak.py jobs.json out_dir ffmpeg maya_repo"""
import difflib, json, os, re, subprocess, sys, time
import numpy as np
key = lambda t: '-'.join('%x' % ord(c) for c in t)
bare = lambda t: re.sub(r'[^\u0A80-\u0AFF]', '', t)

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
    from transformers import pipeline
    asr = pipeline('automatic-speech-recognition', model='vasista22/whisper-gujarati-small', device='cpu')
    def hear(wav, sr):
        x = np.interp(np.arange(0, len(wav), sr / 16000), np.arange(len(wav)), wav).astype('float32'); return asr({'raw': np.concatenate([np.zeros(3200, 'float32'), x, np.zeros(3200, 'float32')]), 'sampling_rate': 16000})['text']
    return hear

def run(jobs, out, ff, say, hear):
    import soundfile as sf
    os.makedirs(out + '/voice', exist_ok=True); rep = []; t0 = time.time(); did = 0
    for n, items in enumerate(jobs, 1):
        done = out + '/voice/group%d.json' % n
        if os.path.exists(done): rep += json.load(open(done, encoding='utf-8')); continue      # run again carries on
        line = ' '.join(x if x[-1] in '?!' else x + '.' for x in items); best = {}
        def offer(parts):
            for x, p in zip(items, parts):
                p = tidy(p, 24000); sec = len(p) / 24000; heard = hear(p, 24000) if hear else ''; m = difflib.SequenceMatcher(None, bare(x), bare(heard)).ratio()
                s = m - (.5 if sec > .9 + .2 * len(bare(x)) else 0)
                if x not in best or s > best[x][0]: best[x] = (s, p, m, heard, sec)
        good = 0
        for seed in range(1, 6):
            parts = split(*say(line, seed), len(items))
            if parts: offer(parts); good += 1
            if good == 3 or (good and all(b[2] > .95 for b in best.values())): break
        if not good:                                                                          # the group never came apart cleanly: one at a time
            for x in items:
                for seed in range(11, 16):
                    parts = split(*say(x + '. ' + x + '. ' + x + '.', seed), 3)
                    if parts:
                        for p in parts:
                            keep = items; items = [x]; offer([p]); items = keep
                        break
        got = []
        for x in items:
            if x not in best: print('  no sound for', x, flush=True); continue
            f = out + '/voice/' + key(x); sf.write(f + '.wav', best[x][1], 24000); subprocess.run([ff, '-y', '-loglevel', 'error', '-i', f + '.wav', '-ac', '1', '-b:a', '64k', f + '.mp3'], check=True); os.remove(f + '.wav')
            got.append({'text': x, 'key': key(x), 'match': round(best[x][2], 2), 'heard': best[x][3], 'sec': round(best[x][4], 2)})
        words = [g for g in got if len(bare(g['text'])) > 2]
        if n == 1 and hear and words and np.mean([g['match'] for g in words]) < .35:
            print('STOPPED: the first words do not sound like Gujarati.'); print(json.dumps(got, ensure_ascii=False)); return None
        json.dump(got, open(done, 'w', encoding='utf-8'), ensure_ascii=False); rep += got; did += 1
        left = (time.time() - t0) / did * (len(jobs) - n); print('group %d of %d done, about %d minutes left   %s' % (n, len(jobs), round(left / 60), items[0]), flush=True)
    json.dump(rep, open(out + '/report.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    row = ''.join('<button data-t="%s" data-k="%s"%s>%s</button>' % (r['text'], r['key'], ' class="q"' if hear and r['match'] < .6 else '', r['text']) for r in rep)
    open(out + '/Listen.html', 'w', encoding='utf-8').write('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Listen</title><style>body{font:20px sans-serif;margin:20px}button{font-size:26px;margin:5px;padding:10px 14px;border-radius:12px;border:2px solid #bbb;background:#fff}.q{background:#fff3c4}.bad{background:#ffb3b3}</style><h2>Tap to hear. If one sounds wrong, tick the box and tap it.</h2><p>Yellow = the computer was not sure.</p><label><input type=checkbox id=b> Mark as wrong</label><div>' + row + '</div><p>Wrong ones (copy this to Claude): <b id=o></b></p><script>const a=new Audio();document.onclick=e=>{const x=e.target;if(!x.dataset.k)return;if(b.checked){x.classList.toggle("bad");o.textContent=[...document.querySelectorAll(".bad")].map(y=>y.dataset.t).join(", ")}else{a.src="voice/"+x.dataset.k+".mp3";a.play()}}</script>')
    print('FINISHED: %d clips' % len(rep), flush=True); return rep

if __name__ == '__main__':
    jobs = json.load(open(sys.argv[1], encoding='utf-8')); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from maya_mac import Maya
    m = Maya(sys.argv[4])
    try: hear = listener()
    except Exception as e: print('The checker could not load, so nothing is checked for you:', e, flush=True); hear = None
    if run(jobs, sys.argv[2], sys.argv[3], lambda t, s: m.say(t, seed=s), hear) is None: sys.exit(2)
