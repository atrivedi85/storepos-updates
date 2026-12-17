#!/usr/bin/env python3
"""TrivediAI Ad Maker: speaks the lines of an ad with Indic Parler-TTS (AI4Bharat, Apache 2.0) on this Mac (Dec 16 2026).

Run by trivedi_home.py with the private Python in ~/TrivediHome/venv (set up by the Ad Maker set-up file):
    python tts.py lines.json out_dir
lines.json: {"voice": "Neha", "who": "man" or "woman", "lang": "en", "style": "...", "lines": ["first line", "second line", ...]}
Writes out_dir/line1.wav, line2.wav ... (an empty line gets no file) and prints one line per finished line, e.g. "done 2 of 6".
"""
import json, os, sys

MODEL = os.environ.get('TRIVEDI_TTS_MODEL', 'ai4bharat/indic-parler-tts')


# Dec 17 2026 (owner: "the English accent is completely different, it needs to sound American"): English ads are spoken by
# Kokoro (hexgrad/Kokoro-82M, Apache 2.0) with its American voices; Gujarati and Hindi stay with Indic Parler-TTS.
# Kokoro is installed by the voice set-up file; if it is not there, English falls back to Parler-TTS as before.
KOKORO = {'man': 'am_michael', 'woman': 'af_heart'}


def kokoro(spec, out):
    from kokoro import KPipeline
    import numpy as np, soundfile as sf
    pipe = KPipeline(lang_code='a', repo_id='hexgrad/Kokoro-82M')   # 'a' = American English
    voice = KOKORO.get(spec.get('who'), KOKORO['woman'])
    lines = spec.get('lines') or []
    for i, text in enumerate(lines, 1):
        # the planner writes "state‑of‑the‑art" and "812‑602‑5522" with special hyphens and dashes; Kokoro slows down on them (Dec 17 2026)
        text = (text or '').replace('\u2010', '-').replace('\u2011', '-').replace('\u2012', '-').replace('\u2013', ', ').replace('\u2014', ', ').replace('\u2019', "'").replace('\u00a0', ' ').strip()
        if text:
            parts = [a for _, _, a in pipe(text, voice=voice, speed=1.1)]   # a touch quicker, like a TV commercial
            if parts:
                wav = np.concatenate([np.asarray(p, dtype='float32').reshape(-1) for p in parts])
                loud = np.flatnonzero(np.abs(wav) > 0.01)   # no silence before or after the words (a short breath kept)
                if loud.size:
                    wav = wav[max(0, loud[0] - 1200):loud[-1] + 2400]
                sf.write(os.path.join(out, 'line%d.wav' % i), wav, 24000)
        print('done %d of %d' % (i, len(lines)), flush=True)


def main():
    spec = json.load(open(sys.argv[1], encoding='utf-8'))
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    if spec.get('lang', 'en') == 'en':
        try:
            return kokoro(spec, out)
        except ImportError:
            print('Kokoro is not installed; using Parler-TTS', flush=True)
    import torch, soundfile as sf
    from parler_tts import ParlerTTSForConditionalGeneration
    from transformers import AutoTokenizer
    dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
    model = ParlerTTSForConditionalGeneration.from_pretrained(MODEL).to(dev)
    tok = AutoTokenizer.from_pretrained(MODEL)
    desc_tok = AutoTokenizer.from_pretrained(model.config.text_encoder._name_or_path)
    desc = spec.get('style') or (spec.get('voice', 'Neha') + "'s voice is clear, warm and confident, at a moderate pace, with very clear audio.")
    d = desc_tok(desc, return_tensors='pt').to(dev)
    lines = spec.get('lines') or []
    for i, text in enumerate(lines, 1):
        text = (text or '').strip()
        if text:
            p = tok(text, return_tensors='pt').to(dev)
            with torch.no_grad():
                g = model.generate(input_ids=d.input_ids, attention_mask=d.attention_mask, prompt_input_ids=p.input_ids, prompt_attention_mask=p.attention_mask)
            sf.write(os.path.join(out, 'line%d.wav' % i), g.cpu().numpy().squeeze(), model.config.sampling_rate)
        print('done %d of %d' % (i, len(lines)), flush=True)


if __name__ == '__main__':
    main()
