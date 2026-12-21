#!/usr/bin/env python3
"""Builds the practice material (chat-style JSONL files) for the three skills. 15% of everything is kept back for the exam (evaluate.py).

  A. Bookkeeping   <- the owner's OWN categorized transactions, sent to this PC by the Ledger Desk button (data/private/ledger-pairs.jsonl). Stays on this PC.
  D. Guest replies <- made-up conversations + the masked guest message -> desk reply pairs the website hands over (data/private/export-replies.json).
  B. Ask Hotel Desk <- made-up questions from templates + the masked, everyday-words-only question list the website hands over (data/private/export-hotel.json).
  C. Reading IDs    <- made-up ID pictures (synth_id.py). No real person, no real card.
No guest data is ever used. Run with --dry-run to try everything with tiny amounts of made-up material (nothing private is read or written).

  python make_data.py                      # all three skills, normal size
  python make_data.py --skills hotel,id    # only some
  python make_data.py --dry-run            # tiny practice run into data/dry-run/
"""
import argparse
import collections
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
import prompts
import privacy
import synth_hotel
import synth_reply
import synth_id
import synth_ledger
from common import say

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_CHARS = {"ledger": 14000, "hotel": 12000}   # about 3.5 characters per token: keeps one practice example under about 4000 tokens


def split_eval(items, rnd, key=None, fraction=common.EVAL_FRACTION):
    """15% for the exam, the rest for practice; the same share of every group (key) goes to the exam."""
    groups = collections.defaultdict(list)
    for it in items:
        groups[key(it) if key else ""].append(it)
    train, ev = [], []
    for k in sorted(groups):
        g = groups[k][:]
        rnd.shuffle(g)
        n_ev = int(round(len(g) * fraction)) if len(g) >= 3 else 0
        ev += g[:n_ev]
        train += g[n_ev:]
    rnd.shuffle(train)
    rnd.shuffle(ev)
    return train, ev


def message_set(messages, answer, meta):
    return {"messages": messages + [{"role": "assistant", "content": answer}], "meta": meta}


# ------------------------------------------------------------------ A. bookkeeping
def payee_key(p):
    t = re.sub(r"[#*\d]+", " ", str(p).upper())
    t = re.sub(r"[^A-Z& ]+", " ", t)
    return " ".join(t.split()[:3])


def ledger_confidence(stats, key, cat):
    c = stats.get(key)
    if not c:
        return "low"
    total = sum(c.values())
    share = c.get(cat, 0) / total
    if total >= 2 and share >= 0.8:
        return "high"
    return "medium" if share >= 0.5 else "low"


def ledger_reason(stats, key, cat, payee):
    c = stats.get(key)
    short = payee_key(payee).title() or "This payee"
    if c and c.get(cat):
        return f"Your past {short} transactions are {cat}."
    return f"{short} looks like {cat}; there are no past entries for it."


def examples_from(pool, batch_ids, k, rnd):
    """'PAYEE (money out) -> category' lines like Ledger Desk's own list of past choices (one per payee, never the transactions being asked)."""
    seen, out = set(), []
    batch_payees = {t["payee"] for t in pool if t["_id"] in batch_ids}   # the same payee text with another memo is still the question being asked
    cand = [t for t in pool if t["_id"] not in batch_ids and t["payee"] not in batch_payees]
    rnd.shuffle(cand)
    for t in cand:
        key = payee_key(t["payee"]) + "|" + ("o" if t["amount"] < 0 else "i")
        if key in seen:
            continue
        seen.add(key)
        out.append({"payee": t["payee"] + (" (money out)" if t["amount"] < 0 else " (money in)"), "category": t["category"]})
        if len(out) >= k:
            break
    return out


def build_ledger(pairs, categories_by_company, rnd, n_prompts, eval_batch=10):
    by_co = collections.defaultdict(list)
    for i, p in enumerate(pairs):
        if p.get("payee") and p.get("category"):
            by_co[p.get("company") or "My company"].append(dict(p))
    train_rows, eval_rows, stats = [], [], {}
    pools = {}
    for co, items in by_co.items():
        seen, uniq = set(), []
        for t in items:   # the same payee/memo/amount sign/category again adds nothing
            k = (t["payee"], t.get("memo", ""), t["amount"] < 0, t.get("accountKind", ""), t["category"])
            if k not in seen:
                seen.add(k)
                uniq.append(t)
        for j, t in enumerate(uniq):
            t["_id"] = f"{co}:{j}"
        tr, ev = split_eval(uniq, rnd, key=lambda t: t["category"])
        cats = categories_by_company.get(co) or [{"name": n, "type": ""} for n in sorted({t["category"] for t in uniq})]
        names = {c["name"] for c in cats}
        for t in uniq:   # a category that is no longer in the list can not be asked for
            if t["category"] not in names:
                cats = cats + [{"name": t["category"], "type": ""}]
                names.add(t["category"])
        st = collections.defaultdict(collections.Counter)
        for t in tr:
            st[payee_key(t["payee"]) + "|" + ("o" if t["amount"] < 0 else "i")][t["category"]] += 1
        pools[co] = (tr, ev, cats, st)
    total_tr = sum(len(v[0]) for v in pools.values())
    if not total_tr:
        return [], []

    def tx_dict(t, n):
        return {"id": f"t{n}", "date": t.get("date", ""), "payee": t["payee"], "memo": t.get("memo", ""), "amount": t["amount"], "account": t.get("account", ""), "accountKind": t.get("accountKind", "bank"), "bankDeposit": bool(t.get("bankDeposit"))}

    def one(co, batch, pool, cats, st, ex_k):
        ex = examples_from(pool, {t["_id"] for t in batch}, ex_k, rnd)
        txns = [tx_dict(t, i + 1) for i, t in enumerate(batch)]
        names = [c["name"] for c in cats[:400]]
        while True:
            msgs = prompts.categorize_messages(co if co != "My company" else "", cats, txns, ex)
            if sum(len(m["content"]) for m in msgs) <= MAX_CHARS["ledger"] or len(ex) < 8:
                break
            ex = ex[: int(len(ex) * 0.7)]
        results = []
        for i, t in enumerate(batch):
            key = payee_key(t["payee"]) + "|" + ("o" if t["amount"] < 0 else "i")
            results.append({"id": f"t{i + 1}", "category": t["category"], "confidence": ledger_confidence(st, key, t["category"]), "reason": ledger_reason(st, key, t["category"], t["payee"])})
        return message_set(msgs, prompts.categorize_answer(results), {"skill": "ledger", "gold": [{"id": r["id"], "category": r["category"]} for r in results], "categories": names})

    cos = sorted(pools)
    weights = [len(pools[c][0]) for c in cos]
    for _ in range(n_prompts):
        co = rnd.choices(cos, weights=weights)[0]
        tr, _ev, cats, st = pools[co]
        if not tr:
            continue
        batch = rnd.sample(tr, min(len(tr), rnd.randint(5, 12)))
        train_rows.append(one(co, batch, tr, cats, st, rnd.randint(20, 60)))
    for co in cos:
        tr, ev, cats, st = pools[co]
        for i in range(0, len(ev), eval_batch):
            eval_rows.append(one(co, ev[i:i + eval_batch], tr, cats, st, 60))
    return train_rows, eval_rows


# ------------------------------------------------------------------ B. Ask Hotel Desk
def hotel_example(snapshot, item):
    q, ctx = prompts.hotel_question(snapshot, item["kind"], item["q"], item["today"])
    msgs = prompts.ask_messages(q, ctx, item["today"])
    ans = prompts.hotel_answer(item["tool"] if item["tool"] != "none" else "none", item["params"] or None)
    return message_set(msgs, ans, {"skill": "hotel", "tool": item["tool"], "params": item["params"], "source": item.get("source", "synthetic")})


def build_hotel(snapshot, n_synth, real_rows, rnd, salt="b"):
    items = synth_hotel.generate(n_synth, snapshot, salt)
    for it in items:
        it["source"] = "synthetic"
    for r in real_rows:
        kind = rnd.choices(["boss", "desk", "night"], weights=[5, 3, 2])[0]
        if r["tool"] == "run_report" and r["params"].get("report") not in {x["id"] for x in snapshot["roles"][kind]["reports"]}:
            kind = "boss"
        today = r.get("today") or "2026-12-03"
        for _ in range(2 if r.get("n", 1) >= 2 else 1):
            items.append({"q": r["q"], "tool": r["tool"], "params": r["params"], "today": today, "kind": kind, "source": "real"})
    seen, uniq = set(), []
    for it in items:   # the same sentence, day and kind again adds nothing and must never be in both the practice and the exam
        k = (it["q"], it["today"], it["kind"])
        if k not in seen:
            seen.add(k)
            uniq.append(it)
    train, ev = split_eval(uniq, rnd, key=lambda it: it["tool"])
    return [hotel_example(snapshot, it) for it in train], [hotel_example(snapshot, it) for it in ev]


# ------------------------------------------------------------------ D. guest replies
def reply_example(item):
    msgs = prompts.reply_messages(item["facts"], item["convo"])
    meta = {"skill": "reply", "source": item.get("source", "synthetic"), "must": item.get("must") or [], "any": item.get("any") or [], "never": item.get("never") or [], "gold": item["reply"]}
    return message_set(msgs, prompts.reply_answer(item["reply"]), meta)


def build_reply(n_synth, real_pairs, rnd):
    items = synth_reply.generate(n_synth)
    for it in items:
        it["source"] = "synthetic"
    for p in real_pairs:
        items.append({**p, "source": "real"})
    train, ev = split_eval(items, rnd, key=lambda it: it.get("intent") or it["source"])
    return [reply_example(it) for it in train], [reply_example(it) for it in ev]


# ------------------------------------------------------------------ C. reading IDs
def build_id(snapshot, n, outdir, rnd, prefix="id"):
    img_dir = os.path.join(outdir, "images")
    os.makedirs(img_dir, exist_ok=True)
    rows = []
    for i in range(n):
        jpg, lab = synth_id.make_id(rnd)
        rel = f"images/{prefix}_{i:05d}.jpg"
        with open(os.path.join(outdir, rel), "wb") as f:
            f.write(jpg)
        hint = prompts.id_hint(snapshot, ("KY",) if rnd.random() < 0.6 else ())
        msgs = [{"role": "user", "content": prompts.id_prompt(hint), "images": [rel]}]
        rows.append(message_set(msgs, prompts.id_answer(lab["title"], lab["summary"], lab["fields"]), {"skill": "id", "gold": lab["gold"], "layout": lab["layout"]}))
    return rows


# ------------------------------------------------------------------ main
def load_snapshot():
    snap = common.read_json(os.path.join(HERE, "hotel_prompt.json"))
    if not snap:
        raise SystemExit("hotel_prompt.json is missing. It is made by: node --import ./cloud/test/hooks.mjs ai-train/tools/dump_hotel_prompt.mjs (in the repo).")
    return snap


def run(skills, dry, sizes, out_root):
    snap = load_snapshot()
    summary = {"dry_run": dry, "skills": {}}
    rnd = common.rng("make:dry" if dry else "make")
    os.makedirs(out_root, exist_ok=True)
    if "ledger" in skills:
        d = os.path.join(out_root, "ledger")
        if dry:
            pairs, cats = synth_ledger.generate(sizes["ledger_pairs"])
            cats_by = {"Practice Motel LLC": cats}
            say("Bookkeeping: practice run, using an imaginary motel's books (not anyone's real books).")
        else:
            pairs = common.read_jsonl(os.path.join(common.PRIVATE, "ledger-pairs.jsonl"))
            cats_by = common.read_json(os.path.join(common.PRIVATE, "ledger-categories.json"), {}) or {}
        if len(pairs) < sizes["ledger_min"]:
            msg = f"Bookkeeping: skipped. Only {len(pairs)} categorized transactions are on this PC (at least {sizes['ledger_min']} are needed). In Ledger Desk open AI Assistant and press 'Teach my AI PC from these books'."
            say(msg)
            summary["skills"]["ledger"] = {"skipped": msg}
        else:
            n_prompts = sizes["ledger_prompts"] or max(40, min(1500, math.ceil(len(pairs) * 0.85 * 1.5 / 8)))
            tr, ev = build_ledger(pairs, cats_by, rnd, n_prompts)
            common.write_jsonl(os.path.join(d, "train.jsonl"), tr)
            common.write_jsonl(os.path.join(d, "eval.jsonl"), ev)
            summary["skills"]["ledger"] = {"train": len(tr), "eval": len(ev), "transactions": len(pairs)}
            say(f"Bookkeeping: {len(tr)} practice examples and {len(ev)} exam examples from {len(pairs)} transactions.")
    if "hotel" in skills:
        d = os.path.join(out_root, "hotel")
        real, dropped = [], 0
        if not dry:
            exp = common.read_json(os.path.join(common.PRIVATE, "export-hotel.json"), None)
            if exp and exp.get("ok"):
                real, dropped = privacy.clean_rows(exp.get("rows") or [], snap["vocab"], set(snap["tools"]))
            elif exp:
                say("Ask Hotel Desk: the website's question list could not be fetched (" + str(exp.get("error", "?")) + "). Using made-up questions only.")
            else:
                say("Ask Hotel Desk: no question list from the website yet. Using made-up questions only.")
        tr, ev = build_hotel(snap, sizes["hotel"], real, rnd)
        common.write_jsonl(os.path.join(d, "train.jsonl"), tr)
        common.write_jsonl(os.path.join(d, "eval.jsonl"), ev)
        summary["skills"]["hotel"] = {"train": len(tr), "eval": len(ev), "real_questions": len(real), "real_questions_dropped_again": dropped}
        say(f"Ask Hotel Desk: {len(tr)} practice examples and {len(ev)} exam examples ({len(real)} real anonymous questions, {sizes['hotel']} made-up).")
    if "reply" in skills:
        d = os.path.join(out_root, "reply")
        real, dropped = [], 0
        if not dry:
            exp = common.read_json(os.path.join(common.PRIVATE, "export-replies.json"), None)
            if exp and exp.get("ok"):
                real, dropped = privacy.clean_replies(exp.get("rows") or [], snap["vocab"])
            elif exp:
                say("Guest replies: the website's list could not be fetched (" + str(exp.get("error", "?")) + "). Using made-up conversations only.")
            else:
                say("Guest replies: no list from the website yet. Using made-up conversations only.")
        tr, ev = build_reply(sizes["reply"], real, rnd)
        common.write_jsonl(os.path.join(d, "train.jsonl"), tr)
        common.write_jsonl(os.path.join(d, "eval.jsonl"), ev)
        summary["skills"]["reply"] = {"train": len(tr), "eval": len(ev), "real_pairs": len(real), "real_pairs_dropped_again": dropped}
        say(f"Guest replies: {len(tr)} practice examples and {len(ev)} exam examples ({len(real)} real anonymous conversations, {sizes['reply']} made-up).")
    if "id" in skills:
        d = os.path.join(out_root, "id")
        n = sizes["id"]
        n_ev = max(2, int(round(n * common.EVAL_FRACTION / (1 - common.EVAL_FRACTION))))
        say(f"Reading IDs: drawing {n + n_ev} made-up ID pictures (this takes a while)...")
        tr = build_id(snap, n, d, common.rng("id:train" + ("dry" if dry else "")), prefix="t")
        ev = build_id(snap, n_ev, d, common.rng("id:eval" + ("dry" if dry else "")), prefix="e")
        common.write_jsonl(os.path.join(d, "train.jsonl"), tr)
        common.write_jsonl(os.path.join(d, "eval.jsonl"), ev)
        summary["skills"]["id"] = {"train": len(tr), "eval": len(ev)}
        say(f"Reading IDs: {len(tr)} practice pictures and {len(ev)} exam pictures made.")
    common.write_json(os.path.join(out_root, "summary.json"), summary)
    return summary


SIZES = {"normal": {"ledger_pairs": 0, "ledger_min": 150, "ledger_prompts": 0, "hotel": 1600, "id": 500, "reply": 800},
         "dry": {"ledger_pairs": 150, "ledger_min": 20, "ledger_prompts": 14, "hotel": 60, "id": 10, "reply": 40}}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--skills", default="ledger,hotel,id,reply", help="comma list of ledger, hotel, id, reply")
    ap.add_argument("--dry-run", action="store_true", help="tiny practice run with made-up material into data/dry-run/")
    ap.add_argument("--hotel-n", type=int, help="how many made-up hotel questions")
    ap.add_argument("--id-n", type=int, help="how many made-up ID pictures for practice")
    ap.add_argument("--out", help="folder to write into")
    a = ap.parse_args(argv)
    skills = [s for s in a.skills.split(",") if s in common.SKILLS]
    sizes = dict(SIZES["dry" if a.dry_run else "normal"])
    if a.hotel_n:
        sizes["hotel"] = a.hotel_n
    if a.id_n:
        sizes["id"] = a.id_n
    out_root = a.out or (os.path.join(common.DATA, "dry-run") if a.dry_run else common.DATA)
    common.ensure_dirs()
    summary = run(skills, a.dry_run, sizes, out_root)
    for s, v in summary["skills"].items():
        print(s, v)
    return 0


if __name__ == "__main__":
    sys.exit(main())
