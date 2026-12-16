#!/usr/bin/env python3
"""TrivediAI Ad Maker: speaks the lines of an ad with Indic Parler-TTS (AI4Bharat, Apache 2.0) on this Mac (Dec 16 2026).

Run by trivedi_home.py with the private Python in ~/TrivediHome/venv (set up by the Ad Maker set-up file):
    python tts.py lines.json out_dir
lines.json: {"voice": "Neha", "style": "...", "lines": ["first line", "second line", ...]}
Writes out_dir/line1.wav, line2.wav ... (an empty line gets no file) and prints one line per finished line, e.g. "done 2 of 6".
"""
import json, os, sys

MODEL = os.environ.get('TRIVEDI_TTS_MODEL', 'ai4bharat/indic-parler-tts')


def main():
    spec = json.load(open(sys.argv[1], encoding='utf-8'))
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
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
