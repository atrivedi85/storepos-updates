#!/usr/bin/env python3
"""Fetches what the AI PC may learn from, into data/private/ on this PC only.

  hotel   the masked, everyday-words-only list of questions hotel staff asked "Ask Hotel Desk" (no names, no numbers, no answers, no hotel names).
          It comes through the AI PC program (Ledger Desk AI), which is already connected to the website with its key: this tool leaves it a request file
          and waits for the answer file. (A second connection with the same key would disconnect the running AI.)
  replies the masked guest message -> front desk reply pairs from Hotel Desk Guest Messages (no names, no numbers, no e-mails, no hotel names; checked again in privacy.py).
  ledger  nothing to fetch: the owner's books are locked on the website. He sends them from Ledger Desk (AI Assistant > "Teach my AI PC from these books"),
          and the AI PC program saves them in data/private/ledger-pairs.jsonl. This tool only counts what is there.
"""
import argparse
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
from common import say


def count_ledger():
    p = os.path.join(common.PRIVATE, "ledger-pairs.jsonl")
    if not os.path.exists(p):
        return 0
    with open(p, encoding="utf-8") as f:
        return sum(1 for line in f if line.strip())


def fetch_hotel(wait=150, poll=1.0, kind="hotel"):
    """-> (ok, rows or None, plain message)"""
    os.makedirs(common.PRIVATE, exist_ok=True)
    req = os.path.join(common.PRIVATE, "export-request.json")
    out = os.path.join(common.PRIVATE, f"export-{kind}.json")
    started = time.time()
    common.write_json(req, {"kind": kind, "at": int(started * 1000)})
    picked_up = False
    while time.time() - started < wait:
        if not os.path.exists(req):
            picked_up = True
        if os.path.exists(out) and os.path.getmtime(out) >= started - 1:
            res = common.read_json(out, {}) or {}
            if res.get("ok"):
                what = "anonymous guest conversations" if kind == "replies" else "anonymous questions"
                return True, res.get("rows") or [], f"got {len(res.get('rows') or [])} {what} from {res.get('hotels', '?')} hotels"
            return False, None, str(res.get("error") or "the website refused")
        if not picked_up and time.time() - started > 40:
            break
        time.sleep(poll)
    try:
        os.remove(req)
    except OSError:
        pass
    if not picked_up:
        return False, None, "Ledger Desk AI does not seem to be running on this PC (nobody picked up the request). Run 'Start Ledger Desk AI.cmd' and try again."
    return False, None, "the website did not answer in time"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--skip-hotel", action="store_true")
    ap.add_argument("--wait", type=int, default=150)
    a = ap.parse_args(argv)
    common.ensure_dirs()
    n = count_ledger()
    say(f"Bookkeeping: {n} categorized transactions are saved on this PC." + ("" if n else " (Open Ledger Desk > AI Assistant > 'Teach my AI PC from these books' to add them.)"))
    if not a.skip_hotel:
        ok, rows, msg = fetch_hotel(a.wait)
        say("Ask Hotel Desk: " + (msg[0].upper() + msg[1:] if ok else "could not get the question list: " + msg + " The made-up questions are still used."))
        ok, rows, msg = fetch_hotel(a.wait, kind="replies")
        say("Guest replies: " + (msg[0].upper() + msg[1:] if ok else "could not get the guest conversations: " + msg + " The made-up conversations are still used."))
    return 0


if __name__ == "__main__":
    sys.exit(main())
