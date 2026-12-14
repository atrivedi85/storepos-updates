"""Compare other open models with the ones in use, on the SAME exam the training uses. Changes nothing: no switch, config.json is only read.

Use: python compare_models.py                (hotel + id, the default candidates)
     python compare_models.py --skills id --id-models qwen3-vl:8b,glm-ocr
Made Dec 14 2026 (owner: "is there an open model that works better for our hotel desk? run the comparison").
It downloads a candidate with "ollama pull" when it is not on this PC yet. Result: out/compare.txt and out/compare.json.
The exam questions are the ones the last training run made (data/<skill>/eval.jsonl); the ID exam is made-up ID pictures only.
"""
import argparse
import os
import sys
import time

import common
import evaluate
import ollama_tools as ot

DEFAULT = {"hotel": ["qwen3.5:9b"], "id": ["qwen3-vl:8b", "glm-ocr", "qwen3.5:9b"]}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--skills", default="hotel,id")
    ap.add_argument("--hotel-models", default=",".join(DEFAULT["hotel"]))
    ap.add_argument("--id-models", default=",".join(DEFAULT["id"]))
    ap.add_argument("--limit", type=int, default=0, help="only the first N exam questions (0 = all)")
    a = ap.parse_args(argv)
    url, cfg = common.ollama_url(), common.read_config()
    want = {"hotel": [x for x in a.hotel_models.split(",") if x], "id": [x for x in a.id_models.split(",") if x]}
    results, lines = {}, ["Model comparison (nothing was switched)", "Made " + time.strftime("%Y-%m-%d %H:%M:%S"), ""]
    for skill in [s for s in a.skills.split(",") if s in want]:
        info = common.SKILL_INFO[skill]
        rows = common.read_jsonl(os.path.join(common.DATA, skill, "eval.jsonl"))
        if a.limit:
            rows = rows[:a.limit]
        if not rows:
            lines.append(info["name"] + ": no exam questions on this PC (run Train AI first).")
            continue
        models, seen = [], set()
        for m in [common.current_model(skill, cfg), common.base_model(skill)] + want[skill]:
            if m and m not in seen:
                seen.add(m)
                models.append(m)
        lines.append(info["name"] + " (" + str(len(rows)) + " exam questions):")
        results[skill] = {}
        for i, m in enumerate(models):
            tag = "in use now" if i == 0 else "plain, untrained" if m == common.base_model(skill) else "candidate, untrained"
            try:
                if not ot.has_model(url, m):
                    common.say("Downloading " + m + " ...")
                    ot.run_cli(["pull", m], timeout=3 * 3600)
                ot.unload_all(url)
                common.say(info["name"] + ": exam for " + m + " ...")
                t0 = time.time()

                def ans(msgs, schema, m=m, skill=skill):
                    return ot.chat(url, m, msgs, schema, num_ctx=24576 if skill != "id" else 8192, num_predict=1400 if skill == "id" else None, timeout=280 if skill != "id" else 120, keep_alive="2m")
                res = evaluate.run_exam(skill, rows, ans, os.path.join(common.DATA, skill), on_progress=lambda n, t, m=m: common.say("  " + m + ": " + str(n) + " of " + str(t)))
                res["seconds_each"] = round((time.time() - t0) / max(1, len(rows)), 1)
                results[skill][m] = res
                extra = ", right job picked " + str(res.get("tool_score")) + "%" if skill == "hotel" else ""
                if skill == "id" and res.get("score_by_field"):
                    extra = " (" + ", ".join(k + " " + str(v) + "%" for k, v in res["score_by_field"].items()) + ")"
                lines.append("    " + m + " [" + tag + "]: " + str(res["score"]) + "% right" + extra + ", " + str(res["seconds_each"]) + " s each" + (", could not answer " + str(res["errors"]) if res["errors"] else "") + (", unreadable answers " + str(res["bad_json"]) if res["bad_json"] else ""))
            except Exception as e:
                results[skill][m] = {"error": common.plain_error(e)}
                lines.append("    " + m + " [" + tag + "]: could not be tested: " + common.plain_error(e))
            common.say(lines[-1].strip())
        lines.append("")
    try:
        ot.unload_all(url)
    except Exception:
        pass
    lines.append("A candidate is untrained here. If one is close to or above the model in use, training it on our practice material is the next step.")
    common.write_json(os.path.join(common.OUT, "compare.json"), {"generated": time.strftime("%Y-%m-%d %H:%M:%S"), "skills": results})
    with open(os.path.join(common.OUT, "compare.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    common.say("\n" + "\n".join(lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
