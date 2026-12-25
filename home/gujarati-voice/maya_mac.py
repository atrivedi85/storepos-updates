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
        log('Loading the voice...')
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
        self.mimi = MimiModel.from_pretrained(paths['mimi']).eval()

    def say(self, text, lang='gu', seed=1, max_s=60):
        t, m = self.t, self.m
        ex = self.v.builder.example(self.packer, self.v, text, lang)
        prompt, _ = self.S.prompt_from_example(ex, m, 'cpu', t.float32, 32)
        ef, er = self.S.expected_frames(self.prior, lang, len(text)); cap = min(int(max_s * 12.5), int(2 * (ef + er) + 40)); least = max(4, int(.5 * ef))
        g = t.Generator().manual_seed(seed); self.depth.generator.manual_seed(seed + 1)
        h, cache = m.backbone(prompt, use_cache=True); h = h[:, -1]; out, seen, hz, end = [], [], 0., m.backbone.cb0_head.out_features - 1
        slot = t.zeros(1, dtype=t.long)
        for n in range(cap):
            lg = m.backbone.cb0_logits(h).float() / .9
            for c in set(seen[-12:]): lg[0, c] -= .8
            kth = lg.topk(64, -1).values[:, -1:]; p = lg.masked_fill(lg < kth, -float('inf')).softmax(-1); pe = float(p[0, end])
            if n >= least:
                hz = 1 - (1 - hz) * (1 - pe)
                if hz >= .6 or pe >= .35 or int(p.argmax()) == end: break
            p[:, end] = 0; cb0 = t.multinomial(p / p.sum(), 1, generator=g)[:, 0]; seen.append(int(cb0))
            codes, fb = self.depth._compute(slot, h, cb0); out.append(codes)
            h, cache = m.backbone(fb[:, None], past_key_values=cache, use_cache=True); h = h[:, -1]
        if not out: return np.zeros(0, 'float32'), 24000
        return self.mimi.decode(t.stack(out, -1)).audio_values[0, 0].numpy().astype('float32'), 24000
