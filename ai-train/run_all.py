#!/usr/bin/env python3
"""The whole thing in one go, in plain words: fetch -> make practice material -> train -> exam -> report.   ("Train AI.cmd" runs this.)

  python run_all.py                  # everything
  python run_all.py --skills hotel   # only some skills (ledger, hotel, id, reply)
  python run_all.py --auto           # for the weekly schedule: runs only at a quiet hour (10 pm to 7 am) and never asks anything
  python run_all.py --dry-run        # the same steps with tiny made-up material on a tiny model; changes nothing on this PC

Every step runs as its own program (so the graphics card is free again between steps). The details go to train.log; this prints only plain sentences.
"""
import argparse
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common
from common import say


def step(title, script, args, quiet_ok=True):
    say(f"--- {title}")
    log = open(common.LOG, "a", encoding="utf-8")
    log.write(f"\n===== {script} {' '.join(args)} =====\n")
    log.flush()
    p = subprocess.run([sys.executable, os.path.join(HERE, script)] + args, stdout=log, stderr=subprocess.STDOUT, cwd=HERE)
    log.close()
    return p.returncode


def lock_busy():
    l = common.read_json(common.lock_path(), None)
    return bool(l) and time.time() * 1000 - float(l.get("at", 0)) < 12 * 3600e3


def train_args(skill, max_steps=0, fresh=False, keep_merged=False):
    """The command-line words train.py gets for one skill."""
    return ["--skill", skill] + (["--max-steps", str(max_steps)] if max_steps else []) + (["--fresh"] if fresh else []) + (["--keep-merged"] if keep_merged else [])


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--skills", default="ledger,hotel,id,reply")
    ap.add_argument("--auto", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--skip-export", action="store_true")
    ap.add_argument("--max-steps", type=int, default=0)
    ap.add_argument("--fresh", default="", help="skills whose left-over practice is thrown away and done again, e.g. ledger (or: all)")
    ap.add_argument("--no-switch", action="store_true", help="exam and report only: the models in use stay as they are")
    ap.add_argument("--keep-merged", action="store_true", help="keep the big practice folders after the Ollama models were made")
    a = ap.parse_args(argv)
    common.ensure_dirs()
    hour = time.localtime().tm_hour
    if a.auto and not (hour >= 22 or hour < 7):
        say("Not a quiet hour (training runs between 10 pm and 7 am when it starts by itself). Skipped.")
        return 0
    if not a.dry_run and lock_busy():
        say("Another training seems to be running right now (the lock file is fresh). Nothing was started.")
        return 2
    say("AI training started " + time.strftime("%Y-%m-%d %H:%M") + (" (practice run)" if a.dry_run else ""))
    skills = a.skills
    if not a.dry_run:
        cfg = common.read_config()
        if not cfg.get("key"):
            say("The Ledger Desk AI program is not set up on this PC yet (its config.json was not found at " + common.config_path() + "). Run 'Start Ledger Desk AI.cmd' first.")
            return 3
        try:
            import ollama_tools as ot
            have = ot.list_models(common.ollama_url())
        except Exception as e:
            say("Ollama is not answering on this PC: " + common.plain_error(e))
            return 3
        say("Ollama is running with " + str(len(have)) + " models.")
        if not ot.find_llamacpp()["conv"] and ot.ollama_version(common.ollama_url()) >= (0, 40):    # only a hint: nothing is downloaded from here
            say("Note: the llama.cpp tools are not on this PC yet. The practice will run, but packing the new model for Ollama will stop with a message. "
                "Run 'Get AI tools.cmd' once (it downloads the free tools, about 100 MB) before or after; the practice is kept either way.")
    ok = True
    if a.dry_run:
        ok &= step("Making practice material (made up)", "make_data.py", ["--dry-run", "--skills", skills]) == 0
        ok &= step("Practice training on a tiny model", "train.py", ["--dry-run", "--skill", "all" if skills == "ledger,hotel,id,reply" else skills.split(",")[0]] + (["--max-steps", str(a.max_steps)] if a.max_steps else [])) == 0
        ok &= step("Practice exam", "evaluate.py", ["--dry-run", "--skills", skills]) == 0
    else:
        os.environ["AITRAIN_KEEP_LOCK"] = "1"
        common.set_training_lock("start")
        if not a.skip_export:
            step("Fetching the anonymous questions and guest replies from the website", "export_data.py", [])
        else:
            say("--- Skipping the question list fetch.")
        rc = step("Making practice material", "make_data.py", ["--skills", skills])
        if rc != 0:
            say("Making the practice material failed. Details are in train.log.")
            return 1
        rc = 0
        fresh = set(common.SKILLS) if a.fresh.strip() == "all" else {x.strip() for x in a.fresh.split(",") if x.strip()}
        for s in skills.split(","):
            rc |= step(f"Training: {common.SKILL_INFO[s]['name']}", "train.py", train_args(s, a.max_steps, s in fresh, a.keep_merged))
        common.set_training_lock("exam")
        if a.no_switch:
            say("Report only this time: the models in use stay as they are, whatever the exam says.")
        step("Exam: old model against new model", "evaluate.py", ["--skills", skills] + (["--no-switch"] if a.no_switch else []))
        common.clear_training_lock()
    rep = os.path.join(common.OUT, "dry-run" if a.dry_run else "", "report.txt")
    print()
    print("=" * 60)
    if os.path.exists(rep):
        common.safe_print(open(rep, encoding="utf-8").read())
    else:
        print("No report was made. Open train.log (next to this program) to see why.")
    print("=" * 60)
    say("AI training finished " + time.strftime("%Y-%m-%d %H:%M"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
