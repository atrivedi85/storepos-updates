#!/usr/bin/env python3
"""The exam: asks the model in use now and the newly trained model the same held-back questions (through Ollama, exactly as the website would),
scores both, writes out/report.json and out/report.txt in plain words, and switches a skill to the new model ONLY when it is clearly better.

  Bookkeeping:     share of transactions given exactly the owner's category.
  Ask Hotel Desk:  share of questions where the right lookup AND the right details (room, dates ...) were chosen.
  Reading IDs:     average over six boxes (name, date of birth, address, ID number, expiry, state).

The switch: the new model must beat the one in use by at least 2 points (--margin) on at least 30 exam questions (20 pictures). Otherwise nothing changes.
Switching means: config.json of the Ledger Desk AI program gets the new model name (ledgerModel / hotelAskModel / idReadModel / guestReplyModel). That program restarts itself and uses it.

  python evaluate.py                # the real exam through Ollama
  python evaluate.py --dry-run      # tries the whole exam with made-up answers (no Ollama, config.json untouched)
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
import prompts
import scoring
from common import say

MARGIN = 2.0
MIN_ITEMS = {"ledger": 30, "hotel": 30, "id": 20, "reply": 30}


def strip_answer(row):
    """The row without the right answer, as Ollama messages (pictures turned into the base64 text Ollama wants)."""
    return [dict(m) for m in row["messages"][:-1]]


def with_images(msgs, skill_dir):
    import ollama_tools as ot
    out = []
    for m in msgs:
        m = dict(m)
        if m.get("images"):
            m["images"] = [ot.image_b64(os.path.join(skill_dir, p)) for p in m["images"]]
        out.append(m)
    return out


def schema_for(skill, row):
    if skill == "ledger":
        return prompts.schema_categorize(row["meta"]["categories"])
    if skill == "reply":
        return prompts.SCHEMA_REPLY
    return prompts.SCHEMA_ASK if skill == "hotel" else prompts.SCHEMA_ID


def score_one(skill, row, content):
    """-> dict of counts for this one exam question."""
    meta = row["meta"]
    parsed = scoring.parse_json_loose(content)
    if skill == "ledger":
        right, total = scoring.score_ledger(meta["gold"], parsed)
        return {"right": right, "total": total, "bad_json": parsed is None}
    if skill == "hotel":
        tool, params = scoring.parse_ask(content)
        s = scoring.score_hotel(meta["tool"], meta["params"], tool, params)
        return {"right": int(s["exact"]), "total": 1, "tool_right": int(s["tool"]), "bad_json": parsed is None}
    if skill == "reply":
        ok, _why = scoring.score_reply(meta, content)
        return {"right": ok, "total": 1, "bad_json": parsed is None}
    f = scoring.score_id(meta["gold"], parsed)
    return {"right": sum(f.values()), "total": len(f), "fields": {k: int(v) for k, v in f.items()}, "bad_json": parsed is None}


def run_exam(skill, rows, answer, skill_dir=None, on_progress=None):
    """answer(messages, schema) -> text. Returns the summary of one model's exam."""
    agg = {"right": 0, "total": 0, "tool_right": 0, "items": 0, "errors": 0, "bad_json": 0, "fields": {k: [0, 0] for k in scoring.ID_FIELDS}}
    for i, row in enumerate(rows):
        msgs = strip_answer(row)
        if skill == "id":
            msgs = with_images(msgs, skill_dir)
        try:
            content = answer(msgs, schema_for(skill, row))
        except Exception as e:     # an AI that can not answer is a wrong answer, not a crash
            content = ""
            agg["errors"] += 1
            last = common.plain_error(e)
        r = score_one(skill, row, content)
        agg["items"] += 1
        agg["right"] += r["right"]
        agg["total"] += r["total"]
        agg["tool_right"] += r.get("tool_right", 0)
        agg["bad_json"] += int(r["bad_json"])
        for k, v in (r.get("fields") or {}).items():
            agg["fields"][k][0] += v
            agg["fields"][k][1] += 1
        if on_progress and (i + 1) % 20 == 0:
            on_progress(i + 1, len(rows))
    if skill == "id":
        # a picture the AI could not answer at all counts against every box
        for k in agg["fields"]:
            agg["fields"][k][1] = agg["items"]
        agg["score"] = round(sum(scoring.pct(a, b) for a, b in agg["fields"].values()) / len(scoring.ID_FIELDS), 1) if agg["items"] else 0.0
    elif skill in ("hotel", "reply"):
        agg["score"] = scoring.pct(agg["right"], agg["items"])
    else:
        agg["score"] = scoring.pct(agg["right"], agg["total"])
    agg["score_by_field"] = {k: scoring.pct(a, b) for k, (a, b) in agg["fields"].items()} if skill == "id" else None
    if skill == "hotel":
        agg["tool_score"] = scoring.pct(agg["tool_right"], agg["items"])
    return agg


def decide(old_score, new_score, n_items, skill, margin=MARGIN, same_model=False):
    """-> (switch?, plain reason)"""
    if same_model:
        return False, "the new model is the one already in use"
    if n_items < MIN_ITEMS[skill]:
        return False, f"only {n_items} exam questions (at least {MIN_ITEMS[skill]} are needed to judge fairly), so nothing was changed"
    if new_score - old_score >= margin:
        return True, "using the new one"
    if new_score > old_score:
        return False, f"keeping the old one (the new one is better by {round(new_score - old_score, 1)}, but it must be at least {margin:g} points better)"
    return False, "keeping the old one (the new one was not better)"


def plain_line(name, res):
    if res.get("skipped"):
        return f"{name}: {res['skipped']}"
    unit = {"Bookkeeping": "right", "Ask Hotel Desk": "right", "Reading IDs": "right"}.get(name, "right")
    return f"{name}: old {res['old']['score']:g}% {unit}, new {res['new']['score']:g}% {unit} → {res['reason']}"


def write_report(out_dir, results, dry):
    os.makedirs(out_dir, exist_ok=True)
    rep = {"generated": time.strftime("%Y-%m-%d %H:%M:%S"), "dry_run": dry, "skills": results}
    common.write_json(os.path.join(out_dir, "report.json"), rep)
    lines = ["AI training report" + (" (practice run, made-up answers)" if dry else ""), "Made " + rep["generated"], ""]
    for s in common.SKILLS:
        if s in results:
            lines.append(plain_line(common.SKILL_INFO[s]["name"], results[s]))
            r = results[s]
            if not r.get("skipped") and s == "id":
                lines.append("    by box (new): " + ", ".join(f"{k} {v:g}%" for k, v in r["new"]["score_by_field"].items()))
            if not r.get("skipped") and s == "hotel":
                lines.append(f"    right lookup chosen: old {r['old'].get('tool_score', 0):g}%, new {r['new'].get('tool_score', 0):g}%")
    lines += ["", "Nothing is switched unless the new model is at least 2 points better on at least 30 exam questions."]
    with open(os.path.join(out_dir, "report.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    return rep


def prune_old_versions(url, skill, keep):
    """Older trained models of this skill are big (about 5 GB each) and not needed: keep the one in use, the one it replaced and the plain alias."""
    import ollama_tools as ot
    base = common.SKILL_INFO[skill]["model"]
    for n in sorted(ot.list_models(url)):
        if n.startswith(base + ":") and n != base + ":latest" and n not in keep:
            ot.remove_model(n)


def evaluate_skill(skill, root, out_root, margin, answer_for, dry, switch, cfg):
    info = common.SKILL_INFO[skill]
    cand = common.read_json(os.path.join(out_root, skill, "candidate.json"), None)
    if not cand or not cand.get("model"):
        if not dry:
            why = (cand or {}).get("error")
            return {"skipped": "no new model to test (training did not make one)." + (" Why: " + str(why) if why else "")}
    rows = common.read_jsonl(os.path.join(root, skill, "eval.jsonl"))
    new_name = cand["model"] if cand else "practice-new"
    old_name = common.current_model(skill, cfg) if not dry else "practice-old"
    if not rows:
        return {"skipped": "no exam questions were made."}
    skill_dir = os.path.join(root, skill)
    old = run_exam(skill, rows, answer_for(old_name, skill, 0), skill_dir)
    new = run_exam(skill, rows, answer_for(new_name, skill, 1), skill_dir)
    go, reason = decide(old["score"], new["score"], len(rows), skill, margin, same_model=(old_name == new_name))
    res = {"old_model": old_name, "new_model": new_name, "old": old, "new": new, "exam_items": len(rows), "switched": bool(go and switch and not dry), "reason": reason}
    if dry:
        res["reason"] += " (practice run: nothing was changed)"
    return res


def apply_switches(results, switch, cfg_path_ok=True):
    import ollama_tools as ot
    url = common.ollama_url()
    updates = {s: r["new_model"] for s, r in results.items() if r.get("switched")}
    if updates:
        keys = {common.SKILL_INFO[s]["config_key"]: m for s, m in updates.items()}
        common.set_config_models(keys)
        for s, m in updates.items():
            try:
                ot.copy_model(m, common.SKILL_INFO[s]["model"])    # the plain name trivedi-ledger etc. also points to the winner
            except ot.OllamaError as e:
                say("Could not tag " + m + " as " + common.SKILL_INFO[s]["model"] + ": " + common.plain_error(e))
            try:
                prune_old_versions(url, s, {m, results[s].get("old_model", "")})
            except ot.OllamaError:
                pass
        say("Switched to the new model for: " + ", ".join(common.SKILL_INFO[s]["name"] for s in updates) + ". The AI program restarts by itself and uses it.")
    for s, r in results.items():
        if r.get("skipped") or r.get("switched"):
            continue
        if r.get("new_model") and r["new_model"] != r.get("old_model"):
            ot.remove_model(r["new_model"])                       # the loser is big: free the disk
    return updates


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--skills", default="ledger,hotel,id,reply")
    ap.add_argument("--dry-run", action="store_true", help="practice exam with made-up answers: no Ollama, config.json untouched")
    ap.add_argument("--margin", type=float, default=MARGIN, help="points the new model must win by (default 2)")
    ap.add_argument("--no-switch", action="store_true", help="report only; never change config.json")
    ap.add_argument("--data", help="folder with ledger/ hotel/ id/ eval.jsonl files")
    a = ap.parse_args(argv)
    skills = [s for s in a.skills.split(",") if s in common.SKILLS]
    common.ensure_dirs()
    dry = a.dry_run
    root = a.data or (os.path.join(common.DATA, "dry-run") if dry else common.DATA)
    out_root = os.path.join(common.OUT, "dry-run") if dry else common.OUT
    cfg = {} if dry else common.read_config()
    results = {}
    if dry:
        def answer_for(model, skill, which):        # "old" gets every 3rd answer wrong, "new" gets all right: just to try the scoring and the report
            counter = {"n": 0}

            def ans(msgs, schema):
                counter["n"] += 1
                return DRY_ANSWERS[(skill, counter["n"] - 1)] if which == 1 else DRY_BAD(skill, DRY_ANSWERS[(skill, counter["n"] - 1)], counter["n"])
            return ans
        DRY_ANSWERS = {}
        for s in skills:
            for i, r in enumerate(common.read_jsonl(os.path.join(root, s, "eval.jsonl"))):
                DRY_ANSWERS[(s, i)] = r["messages"][-1]["content"]
        DRY_BAD = lambda skill, text, n: ("" if n % 3 == 0 else text)
    else:
        import ollama_tools as ot
        url = common.ollama_url()

        def answer_for(model, skill, which):
            def ans(msgs, schema):
                return ot.chat(url, model, msgs, schema, num_ctx=24576 if skill != "id" else 8192, num_predict=1400 if skill == "id" else None, timeout=280 if skill != "id" else 120, keep_alive="2m")
            return ans
    for s in skills:
        name = common.SKILL_INFO[s]["name"]
        try:
            if not dry:
                import ollama_tools as ot
                ot.unload_all(common.ollama_url())
            res = evaluate_skill(s, root, out_root, a.margin, answer_for, dry, not a.no_switch, cfg)
        except Exception as e:
            res = {"skipped": "the exam could not run: " + common.plain_error(e)}
        results[s] = res
        say(plain_line(name, res))
    rep = write_report(out_root, results, dry)
    if not dry and not a.no_switch:
        try:
            apply_switches(results, True)
        except Exception as e:
            say("Could not change config.json: " + common.plain_error(e))
    common.safe_print(open(os.path.join(out_root, "report.txt"), encoding="utf-8").read())
    return 0


if __name__ == "__main__":
    sys.exit(main())
