"""Second line of defence for the hotel question list.

The website already masks names, numbers and e-mails and only lists questions made of everyday words (cloud/src/hotel-learn.js, hotel-train.js).
This file does the same checks AGAIN on this PC before any question is used, so a slip on the website can not get into the training data:
  - e-mail addresses, phone-like numbers and any run of 4 or more digits are replaced again;
  - every word must be an everyday hotel word (the list in hotel_prompt.json, made from the website's own list); one unknown word and the question is not used;
  - the lookup details may hold only dates, a room number, a report id and the fixed words; a typed name or company means the row is not used.
"""
import re

SAFE_KEYS = ("room", "from", "to", "date", "kind", "scope", "status", "days", "report")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")
PHONEY = re.compile(r"\(?\d[\d \t().-]{5,}\d")
WORD = re.compile(r"[A-Za-z][A-Za-z'’-]*")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def remask(text):
    s = str(text or "")
    s = EMAIL.sub("[email]", s)
    s = PHONEY.sub(lambda m: "[#]" if len(re.sub(r"\D", "", m.group(0))) >= 6 else m.group(0), s)
    return re.sub(r"\d{4,}", "[#]", s)


def everyday(text, vocab):
    t = re.sub(r"\[(?:#|name|email)\]", " ", str(text or ""))
    t = re.sub(r"\d+", " ", t)
    vs = vocab if isinstance(vocab, (set, frozenset)) else set(vocab)
    for w in WORD.findall(t):
        lw = w.lower()
        if lw not in vs and not all((not p) or p in vs for p in re.split(r"['’-]+", lw)):
            return False
    return True


def clean_rows(rows, vocab, tools):
    """-> (kept rows, how many were dropped). A row is {q, tool, params, today, ...}."""
    vs = set(vocab)
    kept, dropped = [], 0
    for r in rows if isinstance(rows, list) else []:
        try:
            q = remask(r["q"]).strip()
            params = r.get("params") or {}
            ok = isinstance(r.get("tool"), str) and r["tool"] in tools and isinstance(params, dict) and len(q) >= 3 and everyday(q, vs)
            for k, v in params.items():
                ok = ok and k in SAFE_KEYS and isinstance(v, (str, int)) and "[" not in str(v) and len(str(v)) <= 24
            if ok:
                kept.append({"q": q, "tool": r["tool"], "params": {k: str(v) if k != "days" else v for k, v in params.items()}, "today": r.get("today") if DATE.match(str(r.get("today") or "")) else "", "n": int(r.get("n") or 1), "up": int(r.get("up") or 0)})
            else:
                dropped += 1
        except (KeyError, TypeError, ValueError):
            dropped += 1
    return kept, dropped
