"""Makes the spoken Gujarati clips for Kid Quest on the Mac, with the voice the Ad Maker already uses
(AI4Bharat Indic Parler-TTS, Apache 2.0). Each line is said a few times; a Gujarati speech recogniser (Whisper) listens and the
take that sounds most like the right word is kept. python speak.py words.json out_dir [ffmpeg]"""
import difflib, json, os, re, subprocess, sys
import numpy as np, soundfile as sf
job = json.load(open(sys.argv[1], encoding='utf-8')); OUT = sys.argv[2]; FF = sys.argv[3] if len(sys.argv) > 3 else 'ffmpeg'
os.makedirs(OUT + '/voice', exist_ok=True)
key = lambda t: '-'.join('%x' % ord(c) for c in t)
bare = lambda t: re.sub(r'[^\u0A80-\u0AFF]', '', t)

def pieces(wav, sr):
    """cuts "ka, ka, ka" at the quiet gaps"""
    n = int(sr * .02); e = np.array([np.abs(wav[i:i + n]).max() for i in range(0, max(1, len(wav) - n), n)]); on = e > max(.02, e.max() * .06)
    out, start, quiet = [], None, 0
    for i, o in enumerate(on):
        if o: start = i if start is None else start; quiet = 0
        elif start is not None:
            quiet += 1
            if quiet >= 7: out.append((start, i - quiet)); start = None
    if start is not None: out.append((start, len(on)))
    return [wav[max(0, a * n - n):(b + 3) * n] for a, b in out if (b - a) * .02 > .12]
def tidy(wav, sr):
    p = pieces(wav, sr)
    if not p: return None
    a = wav; loud = np.flatnonzero(np.abs(a) > max(.02, np.abs(a).max() * .05)); a = a[max(0, loud[0] - int(sr * .03)):loud[-1] + int(sr * .08)]
    a = a / np.abs(a).max() * .85; f = min(len(a) // 4, int(sr * .02)); a[:f] *= np.linspace(0, 1, f); a[-f:] *= np.linspace(1, 0, f)
    return a.astype('float32')

def load():
    import torch
    from parler_tts import ParlerTTSForConditionalGeneration
    from transformers import AutoTokenizer, pipeline
    name = 'ai4bharat/indic-parler-tts'; dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
    model = ParlerTTSForConditionalGeneration.from_pretrained(name).to(dev); tok = AutoTokenizer.from_pretrained(name); dt = AutoTokenizer.from_pretrained(model.config.text_encoder._name_or_path)
    d = dt("Neha speaks slowly and very clearly in a warm, friendly voice, like a kind teacher. The recording is of very high quality, very clear audio, with no background noise.", return_tensors='pt').to(dev)
    def speak(text, seed):
        torch.manual_seed(seed); p = tok(text, return_tensors='pt').to(dev)
        with torch.no_grad(): g = model.generate(input_ids=d.input_ids, attention_mask=d.attention_mask, prompt_input_ids=p.input_ids, prompt_attention_mask=p.attention_mask, do_sample=True, temperature=.8, max_new_tokens=700)
        return g.cpu().float().numpy().squeeze(), model.config.sampling_rate
    hear = None
    try:
        asr = pipeline('automatic-speech-recognition', model='vasista22/whisper-gujarati-small', device=dev)
        def hear(wav, sr):
            x = np.interp(np.arange(0, len(wav), sr / 16000), np.arange(len(wav)), wav).astype('float32'); return asr({'raw': x, 'sampling_rate': 16000})['text']
    except Exception as e: print('The checker could not load, so takes are picked by length only:', e, flush=True)
    return speak, hear

def main():
    speak, hear = load(); items = job['items']; rep = []
    for n, it in enumerate(items, 1):
        t = it['text']; f = OUT + '/voice/' + key(t); short = it['short']; best = None
        if os.path.exists(f + '.json'): rep.append(json.load(open(f + '.json'))); continue   # run again carries on where it stopped
        for seed in range(1, 5):
            try: wav, sr = speak((t + ', ' + t + ', ' + t + '.') if short else t + ('' if t[-1] in '?!.' else '.'), seed)
            except Exception as e: print('  try again:', e, flush=True); continue
            for w in (pieces(wav, sr) if short else [wav]):
                w = tidy(w, sr)
                if w is None: continue
                sec = len(w) / sr; want = .5 if short else .35 + .16 * len(bare(t)); fit = max(0, 1 - abs(sec - want) / want)
                heard = hear(w, sr) if hear else ''; m = difflib.SequenceMatcher(None, bare(t), bare(heard)).ratio() if hear else 0
                score = m * 2 + fit
                if best is None or score > best[0]: best = (score, w, sr, m, heard, sec)
            if best and (best[3] > .95 or (not hear and best[0] > .7)): break
        if not best: print('no sound for', t, flush=True); continue
        sf.write(f + '.wav', best[1], best[2]); subprocess.run([FF, '-y', '-loglevel', 'error', '-i', f + '.wav', '-ac', '1', '-b:a', '48k', f + '.mp3'], check=True); os.remove(f + '.wav')
        r = {'text': t, 'key': key(t), 'match': round(best[3], 2), 'heard': best[4], 'sec': round(best[5], 2)}; json.dump(r, open(f + '.json', 'w'), ensure_ascii=False); rep.append(r)
        print('%d of %d  %s' % (n, len(items), t), flush=True)
    json.dump(rep, open(OUT + '/report.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    row = ''.join('<button data-t="%s" data-k="%s"%s>%s</button>' % (r['text'], r['key'], ' class="q"' if hear and r['match'] < .6 else '', r['text']) for r in rep)
    open(OUT + '/Listen.html', 'w', encoding='utf-8').write('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Listen</title><style>body{font:20px sans-serif;margin:20px}button{font-size:26px;margin:5px;padding:10px 14px;border-radius:12px;border:2px solid #bbb;background:#fff}.q{background:#fff3c4}.bad{background:#ffb3b3}</style><h2>Tap to hear. If one sounds wrong, tap it with the box below ticked.</h2><p>Yellow = the computer was not sure.</p><label><input type=checkbox id=b> Mark as wrong</label><div>' + row + '</div><p>Wrong ones (copy this to Claude): <b id=o></b></p><script>const a=new Audio();document.onclick=e=>{const x=e.target;if(!x.dataset.k)return;if(b.checked){x.classList.toggle("bad");o.textContent=[...document.querySelectorAll(".bad")].map(y=>y.dataset.t).join(", ")}else{a.src="voice/"+x.dataset.k+".mp3";a.play()}}</script>')
    print('FINISHED: %d clips' % len(rep), flush=True)
if __name__ == '__main__': main()
