#!/usr/bin/env python3
"""Teaches the AI PC's models (QLoRA fine-tuning with Unsloth), then makes a new Ollama model for each skill.

  A. Bookkeeping    -> trivedi-ledger     (from unsloth/Qwen2.5-7B-Instruct-bnb-4bit)
  B. Ask Hotel Desk -> trivedi-hotel-ask  (from unsloth/Qwen2.5-7B-Instruct-bnb-4bit)
  C. Reading IDs    -> trivedi-idread     (Qwen2.5-VL 7B on a card with 14 GB or more, else 3B; --vision-size to choose)

The new model is NOT switched on here. evaluate.py compares it with the model in use and only switches when it is clearly better.

  python train.py --skill all                 # real training (needs the Windows PC with its NVIDIA card; run by "Train AI.cmd")
  python train.py --skill hotel --dry-run     # a practice run on a tiny made-up model, on any computer, with a few steps (nothing is installed in Ollama)

--dry-run runs the real data loading, the real "learn only from the answer" masking, LoRA, merging and saving on a tiny model on the CPU.
It can not test the graphics-card parts (Unsloth, 4-bit loading, the vision model, Ollama model creation): those only run on the AI PC.
"""
import argparse
import datetime
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
from common import say

TEXT_BASE = "unsloth/Qwen2.5-7B-Instruct-bnb-4bit"
VISION_BASE = {"3b": "unsloth/Qwen2.5-VL-3B-Instruct-bnb-4bit", "7b": "unsloth/Qwen2.5-VL-7B-Instruct-bnb-4bit"}
IM_START, IM_END = "<|im_start|>", "<|im_end|>"


# ------------------------------------------------------------------ shared pieces (tested without any AI library)
def chatml_pair(messages):
    """messages ending with the assistant's answer -> (everything the model is given, the answer it must produce). Same layout the Qwen models use."""
    assert messages and messages[-1]["role"] == "assistant"
    prompt = "".join(f"{IM_START}{m['role']}\n{m['content']}{IM_END}\n" for m in messages[:-1]) + f"{IM_START}assistant\n"
    return prompt, messages[-1]["content"] + IM_END


def mask_labels(prompt_ids, answer_ids, max_len):
    """input ids + labels where only the answer counts (the AI learns to answer, not to repeat the question). None when the answer would be cut off."""
    ids = list(prompt_ids) + list(answer_ids)
    if len(ids) > max_len:
        over = len(ids) - max_len
        if over >= len(prompt_ids):
            return None
        prompt_ids = list(prompt_ids)[over:]    # cut the start of the question, never the answer
        ids = list(prompt_ids) + list(answer_ids)
    labels = [-100] * len(prompt_ids) + list(answer_ids)
    return ids, labels


def load_split(root, skill, name="train"):
    rows = common.read_jsonl(os.path.join(root, skill, name + ".jsonl"))
    return rows


def new_tag():
    return datetime.datetime.now().strftime("%Y%m%d-%H%M")


def file_sha(path):
    """A fingerprint of a file ('' when it is not there). Tells whether the practice material is the same as last time."""
    import hashlib
    h = hashlib.sha256()
    try:
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
    except OSError:
        return ""
    return h.hexdigest()


# ------------------------------------------------------------------ the practice run (tiny model, CPU)
def dry_run_skill(skill, root, out_root, steps=6, max_len=4096):
    rows = load_split(root, skill)
    if not rows:
        say(f"Practice run, {skill}: no practice examples in {root}. Run make_data.py --dry-run first.")
        return {"skill": skill, "ok": False}
    try:
        import torch
        import transformers
        import peft
        from tokenizers import Tokenizer, decoders, models, pre_tokenizers, trainers
    except ImportError as e:
        # Nothing to train with here: still prove the data is usable.
        ok = 0
        for r in rows:
            p, a = chatml_pair(r["messages"])
            ids = [ord(c) % 997 for c in p + a]
            if mask_labels(ids[: len(p)], ids[len(p):], 10 ** 9):
                ok += 1
        say(f"Practice run, {skill}: the training libraries are not installed here ({e.name}), so only the data was checked: {ok} of {len(rows)} examples are usable. The real training happens on the AI PC.")
        return {"skill": skill, "ok": ok == len(rows), "trained": False, "reason": "torch/transformers/peft not installed"}
    torch.manual_seed(7)
    texts = [m["content"] for r in rows for m in r["messages"]]
    tk = Tokenizer(models.BPE())
    tk.pre_tokenizer = pre_tokenizers.ByteLevel(add_prefix_space=False)
    tk.decoder = decoders.ByteLevel()
    tk.train_from_iterator(texts, trainers.BpeTrainer(vocab_size=1200, special_tokens=["<|pad|>", IM_START, IM_END], initial_alphabet=pre_tokenizers.ByteLevel.alphabet()))
    vocab = tk.get_vocab_size()
    cfg = transformers.Qwen2Config(vocab_size=vocab, hidden_size=64, intermediate_size=128, num_hidden_layers=2, num_attention_heads=4, num_key_value_heads=2, max_position_embeddings=max_len + 64, tie_word_embeddings=True)
    model = transformers.Qwen2ForCausalLM(cfg)
    lcfg = peft.LoraConfig(r=4, lora_alpha=8, lora_dropout=0.0, target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"], task_type="CAUSAL_LM")
    model = peft.get_peft_model(model, lcfg)
    n_train = sum(p.numel() for p in model.parameters() if p.requires_grad)
    opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=3e-3)
    losses, used = [], 0
    t0 = time.time()
    model.train()
    for step in range(steps):
        r = rows[step % len(rows)]
        p, a = chatml_pair(r["messages"])
        got = mask_labels(tk.encode(p).ids, tk.encode(a).ids, max_len)
        if got is None:
            continue
        ids, labels = got
        out = model(input_ids=torch.tensor([ids]), labels=torch.tensor([labels]))
        out.loss.backward()
        opt.step()
        opt.zero_grad()
        losses.append(float(out.loss))
        used += 1
    if not losses:
        say(f"Practice run, {skill}: no example fit in {max_len} tokens.")
        return {"skill": skill, "ok": False}
    out_dir = os.path.join(out_root, skill)
    os.makedirs(out_dir, exist_ok=True)
    model.save_pretrained(os.path.join(out_dir, "adapter"))
    merged = model.merge_and_unload()
    merged.save_pretrained(os.path.join(out_dir, "merged"))
    tk.save(os.path.join(out_dir, "merged", "tokenizer.json"))
    again = transformers.Qwen2ForCausalLM.from_pretrained(os.path.join(out_dir, "merged"))
    again.eval()
    with torch.no_grad():
        gen = again.generate(torch.tensor([tk.encode(chatml_pair(rows[0]["messages"])[0]).ids[-64:]]), max_new_tokens=5, do_sample=False)
    res = {"skill": skill, "ok": True, "trained": True, "steps": used, "loss_first": round(losses[0], 3), "loss_last": round(losses[-1], 3), "trainable_params": n_train, "seconds": round(time.time() - t0, 1), "reloaded_and_generated": int(gen.shape[1])}
    say(f"Practice run, {skill}: {used} steps on a tiny model, loss {res['loss_first']} -> {res['loss_last']}, LoRA saved, merged, reloaded and answered. (Not installed in Ollama: this is only a practice.)")
    if skill == "id":
        n_img = sum(1 for r in rows if all(os.path.exists(os.path.join(root, skill, i)) for m in r["messages"] for i in m.get("images", [])))
        say(f"Practice run, id: {n_img} of {len(rows)} practice pictures were found on disk. The picture part of the vision model can only be trained on the AI PC.")
        res["pictures_found"] = n_img
    return res


# ------------------------------------------------------------------ the real training (needs the NVIDIA card; Unsloth)
def _sft_args(**kw):
    from trl import SFTConfig
    try:
        return SFTConfig(**kw)
    except TypeError:
        kw["max_length"] = kw.pop("max_seq_length")       # newer TRL names it max_length
        return SFTConfig(**kw)


def _precision():
    from unsloth import is_bfloat16_supported
    b = is_bfloat16_supported()
    return {"fp16": not b, "bf16": b}


def train_text(skill, root, out_root, args):
    from unsloth import FastLanguageModel          # must be imported before trl/transformers
    from unsloth.chat_templates import get_chat_template, train_on_responses_only
    from datasets import Dataset
    from trl import SFTTrainer
    rows = load_split(root, skill)
    model, tok = FastLanguageModel.from_pretrained(model_name=TEXT_BASE, max_seq_length=args.max_seq, dtype=None, load_in_4bit=True)
    tok = get_chat_template(tok, chat_template="qwen-2.5")
    model = FastLanguageModel.get_peft_model(model, r=16, lora_alpha=16, lora_dropout=0, bias="none", target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"], use_gradient_checkpointing="unsloth", random_state=3407)
    ds = Dataset.from_list([{"text": tok.apply_chat_template(r["messages"], tokenize=False, add_generation_prompt=False)} for r in rows])
    cfg = _sft_args(per_device_train_batch_size=1, gradient_accumulation_steps=8, warmup_steps=5, num_train_epochs=args.epochs, max_steps=args.max_steps or -1, learning_rate=2e-4, optim="adamw_8bit", weight_decay=0.01,
                    lr_scheduler_type="linear", seed=3407, logging_steps=5, output_dir=os.path.join(out_root, skill, "checkpoints"), report_to="none", save_strategy="no",
                    dataset_text_field="text", max_seq_length=args.max_seq, dataset_num_proc=1, **_precision())      # dataset_num_proc=1: more than one breaks on Windows
    trainer = SFTTrainer(model=model, tokenizer=tok, train_dataset=ds, args=cfg)
    trainer = train_on_responses_only(trainer, instruction_part=f"{IM_START}user\n", response_part=f"{IM_START}assistant\n")
    stats = trainer.train()
    merged = os.path.join(out_root, skill, "merged")
    model.save_pretrained_merged(merged, tok, save_method="merged_16bit")
    return merged, {"steps": getattr(stats, "global_step", 0), "loss": round(float(getattr(stats, "training_loss", 0.0)), 4)}


def vision_size(choice):
    if choice != "auto":
        return choice
    try:
        import torch
        return "7b" if torch.cuda.get_device_properties(0).total_memory >= 14 * 2 ** 30 else "3b"
    except Exception:
        return "3b"


def train_vision(skill, root, out_root, args):
    from unsloth import FastVisionModel
    from unsloth.trainer import UnslothVisionDataCollator
    from trl import SFTTrainer
    from PIL import Image
    rows = load_split(root, skill)
    model, tok = FastVisionModel.from_pretrained(VISION_BASE[vision_size(args.vision_size)], load_in_4bit=True, use_gradient_checkpointing="unsloth")
    model = FastVisionModel.get_peft_model(model, finetune_vision_layers=True, finetune_language_layers=True, finetune_attention_modules=True, finetune_mlp_modules=True, r=16, lora_alpha=16, lora_dropout=0, bias="none", random_state=3407)

    def convert(r):
        user, ans = r["messages"][0], r["messages"][1]
        img = Image.open(os.path.join(root, skill, user["images"][0])).convert("RGB")
        img.thumbnail((896, 896))                   # fewer picture tokens: keeps a small card's memory in check
        return {"messages": [{"role": "user", "content": [{"type": "text", "text": user["content"]}, {"type": "image", "image": img}]}, {"role": "assistant", "content": [{"type": "text", "text": ans["content"]}]}]}
    ds = [convert(r) for r in rows]
    FastVisionModel.for_training(model)
    cfg = _sft_args(per_device_train_batch_size=1, gradient_accumulation_steps=8, warmup_steps=5, num_train_epochs=args.epochs, max_steps=args.max_steps or -1, learning_rate=2e-4, optim="adamw_8bit", weight_decay=0.01,
                    lr_scheduler_type="linear", seed=3407, logging_steps=5, output_dir=os.path.join(out_root, skill, "checkpoints"), report_to="none", save_strategy="no",
                    remove_unused_columns=False, dataset_text_field="", dataset_kwargs={"skip_prepare_dataset": True}, max_seq_length=2048, dataset_num_proc=1, **_precision())
    trainer = SFTTrainer(model=model, tokenizer=tok, data_collator=UnslothVisionDataCollator(model, tok), train_dataset=ds, args=cfg)
    stats = trainer.train()
    merged = os.path.join(out_root, skill, "merged")
    model.save_pretrained_merged(merged, tok, save_method="merged_16bit")
    return merged, {"steps": getattr(stats, "global_step", 0), "loss": round(float(getattr(stats, "training_loss", 0.0)), 4)}


NEED_TOOLS_HINT = ("This PC's Ollama can no longer pack this kind of model by itself. Run 'Get AI tools.cmd' once (it downloads the free llama.cpp tools, about 100 MB), "
                   "then start the training again. The practice already done is kept.")


def make_ollama_model(skill, merged, out_root, args):
    """merged 16-bit weights -> GGUF file(s) with llama.cpp -> an Ollama model 'trivedi-xxx:<date-time>'. Returns its name.
    Ollama 0.40 and newer can not import Qwen 2.5 weights folders, so the GGUF way is the normal one; the old folder way stays for older Ollama."""
    import ollama_tools as ot
    info = common.SKILL_INFO[skill]
    url = common.ollama_url()
    name = f"{info['model']}:{new_tag()}"
    base = common.base_model(skill)
    work = os.path.join(out_root, skill)
    gguf_dir = os.path.join(work, "gguf")
    g = None
    if args.export in ("auto", "llamacpp"):
        g = ot.export_gguf_llamacpp(merged, gguf_dir, vision=(skill == "id"), say=lambda m: say(f"{info['name']}: {m}"))
    if g:
        say(f"{info['name']}: packed the model with llama.cpp ({g['quant']}" + (", with its picture-reading part" if g["projector"] else "") + "). Giving it to Ollama...")
        ot.create_model(url, name, g["model"], base, work, projector=g["projector"], template=ot.CHATML_TEMPLATE, stops=ot.CHATML_STOPS)
        if not getattr(args, "keep_merged", False):
            import shutil
            shutil.rmtree(gguf_dir, ignore_errors=True)
        return name
    if args.export == "llamacpp":
        raise ot.OllamaError(NEED_TOOLS_HINT)
    if args.export == "auto":
        ver = ot.ollama_version(url)
        if ver >= (0, 40):
            raise ot.OllamaError(NEED_TOOLS_HINT)
        try:
            ot.create_model(url, name, merged, base, work, quantize="q4_K_M")   # older Ollama: it packs the weights folder itself
        except ot.OllamaError as e:
            if not ver:       # the version could not be read: it may be a new Ollama that can not do this
                raise ot.OllamaError(NEED_TOOLS_HINT + " (Ollama said: " + common.plain_error(e)[:120] + ")")
            raise
        return name
    ot.create_model(url, name, merged, base, work, quantize="q4_K_M")
    return name


def real_skill(skill, root, out_root, args):
    info = common.SKILL_INFO[skill]
    rows = load_split(root, skill)
    if not rows:
        say(f"{info['name']}: nothing to practice on (no examples in {root}). Skipped.")
        return {"skill": skill, "ok": False, "skipped": True}
    import ollama_tools as ot
    common.set_training_lock(skill)
    unloaded = ot.unload_all(common.ollama_url())
    if unloaded:
        say("Stopped the loaded AI models to free the graphics card: " + ", ".join(unloaded))
    left = os.path.join(out_root, skill, "merged")
    mark_path = os.path.join(out_root, skill, "practice.json")      # what the last practice was done on (so a left-over practice is never used for different material)
    data_sha = file_sha(os.path.join(root, skill, "train.jsonl"))
    have_left = os.path.exists(os.path.join(left, "config.json"))   # a finished practice whose Ollama model could not be made last time (a successful run deletes this folder)
    if have_left:
        mark = common.read_json(mark_path, None) or {}
        why = ""
        if getattr(args, "fresh", False):
            why = "a fresh practice was asked for"
        elif mark.get("train_sha") and data_sha and mark["train_sha"] != data_sha:
            why = "the practice material changed since then"
        if why:
            say(f"{info['name']}: not using the practice finished last time ({why}).")
            have_left = False
    if have_left:
        say(f"{info['name']}: using the practice already finished last time. Making the new Ollama model...")
        merged, st = left, {"reused": True}
    else:
        import shutil
        shutil.rmtree(left, ignore_errors=True)                                      # an old practice and its packed files are never mixed with a new one
        shutil.rmtree(os.path.join(out_root, skill, "gguf"), ignore_errors=True)
        say(f"{info['name']}: practicing on {len(rows)} examples. This can take an hour or more.")
        t0 = time.time()
        merged, st = (train_vision if skill == "id" else train_text)(skill, root, out_root, args)
        common.write_json(mark_path, {"train_sha": data_sha, "examples": len(rows), "at": int(time.time())})
        say(f"{info['name']}: practice finished in {round((time.time() - t0) / 60)} minutes. Making the new Ollama model...")
    try:
        name = make_ollama_model(skill, merged, out_root, args) if args.export != "none" else ""
    except Exception as e:     # the practice is kept (merged folder) so the next run only has to pack it; the exam reports why
        why = common.plain_error(e)
        common.write_json(os.path.join(out_root, skill, "candidate.json"), {"skill": skill, "model": "", "trained_at": int(time.time()), "error": why})
        raise
    if name and not args.keep_merged:
        import shutil
        shutil.rmtree(merged, ignore_errors=True)
    rec = {"skill": skill, "model": name, "base": common.base_model(skill), "trained_at": int(time.time()), "examples": len(rows), **st}
    common.write_json(os.path.join(out_root, skill, "candidate.json"), rec)
    say(f"{info['name']}: new model ready: {name or '(not created)'}. It is not used yet: the exam (evaluate.py) decides.")
    return {"ok": True, **rec}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--skill", default="all", help="ledger, hotel, id or all")
    ap.add_argument("--dry-run", action="store_true", help="practice run on a tiny made-up model (no GPU, nothing installed in Ollama)")
    ap.add_argument("--data", help="folder with ledger/ hotel/ id/ (default data/, or data/dry-run/ for a dry run)")
    ap.add_argument("--max-steps", type=int, default=0, help="stop after this many steps (0 = a full pass)")
    ap.add_argument("--epochs", type=float, default=1.0)
    ap.add_argument("--max-seq", type=int, default=4096, help="longest example in tokens (4096 is plenty; also fits smaller cards)")
    ap.add_argument("--vision-size", choices=["auto", "3b", "7b"], default="auto", help="auto: 7b on a card with 14 GB or more, else 3b")
    ap.add_argument("--export", choices=["auto", "ollama", "llamacpp", "none"], default="auto", help="how the new model reaches Ollama")
    ap.add_argument("--keep-merged", action="store_true", help="keep the big merged folder after making the Ollama model")
    ap.add_argument("--fresh", action="store_true", help="throw away a practice left over from last time and practice again")
    a = ap.parse_args(argv)
    skills = list(common.SKILLS) if a.skill == "all" else [a.skill]
    common.ensure_dirs()
    if a.dry_run:
        root = a.data or os.path.join(common.DATA, "dry-run")
        if not os.path.exists(os.path.join(root, "summary.json")):
            import make_data
            make_data.main(["--dry-run"] + (["--out", root] if a.data else []))
        out_root = os.path.join(common.OUT, "dry-run")
        res = [dry_run_skill(s, root, out_root, steps=a.max_steps or 6) for s in skills]
        print(json.dumps(res, indent=1))
        return 0 if all(r.get("ok") for r in res) else 1
    root, out_root = a.data or common.DATA, common.OUT
    res = []
    try:
        for s in skills:
            try:
                res.append(real_skill(s, root, out_root, a))
            except Exception as e:     # one skill failing must not stop the others
                say(f"{common.SKILL_INFO[s]['name']}: training stopped: {common.plain_error(e)}")
                res.append({"skill": s, "ok": False, "error": common.plain_error(e)})
    finally:
        if not os.environ.get("AITRAIN_KEEP_LOCK"):      # run_all.py keeps the lock until the exam is over
            common.clear_training_lock()
    return 0 if any(r.get("ok") for r in res) else 1


if __name__ == "__main__":
    sys.exit(main())
