"""Runs Maya 2 Native (Maya Research, Apache 2.0, github.com/MayaResearch/maya2-native) on an ordinary processor, so it works on a Mac.
Maya's own engine needs an NVIDIA card; this uses the same model code and the same rules for choosing sounds and stopping
(maya3/engine.py _plan, _cb0 and _tick), one voice at a time, without the NVIDIA-only speed-ups."""
import os, sys
import numpy as np

class Maya:
    def __init__(self, repo, model='maya-research/maya2-native', voice='Vaidehi', paths=None, log=print):
        for p in (repo, repo + '/scripts'): sys.path.insert(0, p)
        import torch
        self.t = torch; torch.set_grad_enabled(False)
        from maya3.prompt import VoiceRegistry, load_named_voices
        from tts.data.packing_v2 import PackerV2
        from tts.model.load_s3 import load_model_for_eval
        from scripts import s2_serve_controls as S
        import serve.fast_depth as FD
        from transformers import MimiModel
        if paths is None:
            from maya3 import hub
            d = hub.snapshot(model, (hub.RELEASE_CONFIG,), hub.RELEASE_PATTERNS)
            paths = {'ckpt': d, 'backbone': d + '/backbone', 'voices': hub.voices_file(d), 'mimi': hub.snapshot(hub.MIMI_REPO, hub.MIMI_FILES, hub.MIMI_PATTERNS)}
        log('Loading the voice...', flush=True)
        self.m, _ = load_model_for_eval(paths['ckpt'], device='cpu', dtype=torch.float32, cfg={'model': {'backbone': paths['backbone'], 'attn': 'sdpa'}},
                                        config=repo + '/configs/s3_fresh_v1.yaml', require_anchor=True, verbose=False)
        self.S = S; self.packer = PackerV2(self.m.backbone.tokenizer, self.m.backbone.token_ids, max_tokens=8192); self.prior = S.load_prior(repo + '/configs/text_frames_prior.json')
        reg = VoiceRegistry(); load_named_voices(reg, paths['voices']); self.v = reg.get(voice)
        if self.v.mode != 'named': raise RuntimeError('voice %s is not a built-in one' % voice)
        self.v.spk_refs = np.zeros((1, 192), np.float32)
        keep, FD.copy.deepcopy = FD.copy.deepcopy, lambda x: x            # one copy of the model is enough here
        try: self.depth = FD.FastDepth(self.m, 1, dtype=torch.float32, batch_buckets=(1,), fused=False)
        finally: FD.copy.deepcopy = keep
        mem = self.m.depth.spk_memory(torch.zeros(1, 1, 192), 'ecapa', null_mask=torch.tensor([True]))
        self.depth.set_speaker(0, mem, torch.ones(1, 1, dtype=torch.bool))
        self.mimi = MimiModel.from_pretrained(paths['mimi']).eval(); self.dev = 'cpu'; self.tune(log)

    def move(self, dev):
        d = self.depth; self.m.to(dev)
        for k in ('embed', 'level0', 'feedback_offsets', 'cross_const'): setattr(d, k, getattr(d, k).to(dev))
        d.device = self.m.backbone.cb0_head.weight.device; d.generator = self.t.Generator(device=dev); self.dev = dev

    def tune(self, log):
        """tries the graphics chip and different numbers of processor threads for a moment and keeps the fastest"""
        import time
        t = self.t; g = t.Generator().manual_seed(7); D = self.m.backbone.d_model
        emb = t.randn(1, 40, D, generator=g) * .05; h0 = t.randn(1, D, generator=g); cb = t.tensor([5]); ref = None; best = None
        def trial(dev):
            self.depth.greedy = True; e = emb.to(dev); h, c = self.m.backbone(e, use_cache=True)
            codes, fb = self.depth._compute(t.zeros(1, dtype=t.long, device=dev), h0.to(dev), cb.to(dev)); same = (h[0, -1].cpu().float(), codes.cpu()[0, :4].tolist())
            for n in range(5):
                if n == 1: t0 = time.time()
                codes, fb = self.depth._compute(t.zeros(1, dtype=t.long, device=dev), h[:, -1], cb.to(dev)); h, c = self.m.backbone(fb[:, None], past_key_values=c, use_cache=True); int(codes[0, -1])
            self.depth.greedy = False; return (time.time() - t0) / 4, same
        ways = [('cpu', n) for n in dict.fromkeys((t.get_num_threads(), 8, 4))] + ([('mps', 4)] if t.backends.mps.is_available() and not os.environ.get('KQ_CPU') else [])
        for dev, n in ways:
            try:
                t.set_num_threads(n)
                if dev != self.dev: self.move(dev)
                sec, same = trial(dev); ref = ref or same
                ok = float(t.cosine_similarity(ref[0], same[0], 0)) > .995 and ref[1] == same[1]
                log('  speed test: %s, %d threads: %.2f seconds of work per second of sound%s' % ('graphics chip' if dev == 'mps' else 'processor', n, sec * 12.5, '' if ok else ' (gives different sounds, not used)'), flush=True)
                if ok and (best is None or sec < best[0]): best = (sec, dev, n)
            except Exception as e: log('  speed test: %s not usable: %s' % (dev, str(e)[:160]), flush=True)
        self.depth.greedy = False; t.set_num_threads(best[2])
        if best[1] != self.dev: self.move(best[1])

    def say(self, text, lang='gu', seed=1, max_s=60):
        t, m, dev = self.t, self.m, self.dev
        ex = self.v.builder.example(self.packer, self.v, text, lang)
        prompt, _ = self.S.prompt_from_example(ex, m, dev, t.float32, 32)
        ef, er = self.S.expected_frames(self.prior, lang, len(text)); cap = min(int(max_s * 12.5), int(2 * (ef + er) + 40)); least = max(4, int(.5 * ef))
        g = t.Generator().manual_seed(seed); self.depth.generator.manual_seed(seed + 1)
        h, cache = m.backbone(prompt, use_cache=True); h = h[:, -1]; out, seen, hz, end = [], [], 0., m.backbone.cb0_head.out_features - 1
        slot = t.zeros(1, dtype=t.long, device=dev)
        for n in range(cap):
            lg = m.backbone.cb0_logits(h).float().cpu() / .9
            for c in set(seen[-12:]): lg[0, c] -= .8
            kth = lg.topk(64, -1).values[:, -1:]; p = lg.masked_fill(lg < kth, -float('inf')).softmax(-1); pe = float(p[0, end])
            if n >= least:
                hz = 1 - (1 - hz) * (1 - pe)
                if hz >= .6 or pe >= .35 or int(p.argmax()) == end: break
            p[:, end] = 0; cb0 = t.multinomial(p / p.sum(), 1, generator=g)[:, 0]; seen.append(int(cb0))
            codes, fb = self.depth._compute(slot, h, cb0.to(dev)); out.append(codes.cpu())
            h, cache = m.backbone(fb[:, None], past_key_values=cache, use_cache=True); h = h[:, -1]
        if not out: return np.zeros(0, 'float32'), 24000
        return self.mimi.decode(t.stack(out, -1)).audio_values[0, 0].numpy().astype('float32'), 24000
