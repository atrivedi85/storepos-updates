"""How answers are scored (used by evaluate.py; unit-tested in tests/test_scoring.py).

A. Bookkeeping: for every transaction, did the AI pick exactly the category the owner picked?
B. Ask Hotel Desk: did the AI pick the right lookup AND the right details (room, dates, status ...)?  "exact" needs both.
C. Reading IDs: per box (name, date of birth, address, ID number, expiry, state) was it read right?
   The ID answer goes through map_id(), a copy of mapId() in cloud/src/hotel-ai.js, so we score what Hotel Desk would really fill in.
   tests/test_map_id_matches_js.py runs the real JavaScript on the same answers to prove the copy gives the same result.
"""
import datetime
import json
import re

# ---------------------------------------------------------------- A
def norm_cat(s):
    return re.sub(r"\s+", " ", str(s or "")).strip().lower()


def parse_json_loose(text):
    """Like the website: the whole text as JSON, else the first {...} in it. None when there is none."""
    text = str(text or "")
    try:
        return json.loads(text)
    except ValueError:
        m = re.search(r"\{[\s\S]*\}", text)
        if m:
            try:
                return json.loads(m.group(0))
            except ValueError:
                return None
    return None


def score_ledger(gold, got):
    """gold: [{id, category}], got: the model's parsed answer {"results": [...]} (or None). -> (right, total)"""
    by = {}
    if isinstance(got, dict) and isinstance(got.get("results"), list):
        for r in got["results"]:
            if isinstance(r, dict) and "id" in r:
                by[str(r["id"])] = norm_cat(r.get("category"))
    right = sum(1 for g in gold if by.get(str(g["id"])) == norm_cat(g["category"]))
    return right, len(gold)


# ---------------------------------------------------------------- B
DEFAULTS = {"find_stays": {"status": "stayed"}, "balances": {"scope": "in_house"}, "weekly_due": {"days": "7"}}


def norm_params(tool, params):
    """Parameters in one comparable form: no empty values, lower case, 'to' = 'from' when only one day was given, the lookup's own defaults dropped."""
    out = {}
    if isinstance(params, dict):
        for k, v in params.items():
            if v is None or v == "" or isinstance(v, dict) or (v is False and k != "move"):
                continue
            if k == "move":   # recheck: only "false" matters (true is the default)
                if v is False or str(v).lower() in ("false", "no"):
                    out["move"] = "false"
                continue
            if isinstance(v, list):   # do_action rooms: same rooms in any order
                v = ",".join(sorted(re.sub(r"\s+", "", str(x)).lower().lstrip("#") for x in v if str(x).strip()))
                if not v:
                    continue
            elif isinstance(v, bool):
                v = "true"
            else:
                v = re.sub(r"\s+", " ", str(v)).strip().lower()
                if k in ("amount", "nights", "days") and re.match(r"^\$?\d+(\.\d+)?$", v):   # 10, "10", "$10.00" are the same
                    v = "%g" % float(v.lstrip("$"))
                if k in ("room", "to"):
                    v = v.lstrip("#")
            out[str(k)] = v
    if "from" in out and "to" not in out:
        out["to"] = out["from"]
    if "to" in out and "from" not in out:
        out["from"] = out["to"]
    for k, v in DEFAULTS.get(tool, {}).items():
        if out.get(k) == v:
            del out[k]
    return out


def parse_ask(content):
    """The model's chat answer -> (tool, params). The chat answer is {"answer": "<json text>"}; the inner JSON is {"tool":..., "params":{...}}."""
    outer = parse_json_loose(content)
    inner = parse_json_loose(outer.get("answer")) if isinstance(outer, dict) else None
    if not isinstance(inner, dict):
        return "", {}
    tool = inner.get("tool") if isinstance(inner.get("tool"), str) else ""
    params = inner.get("params") if isinstance(inner.get("params"), dict) else {}
    return tool, params


def score_hotel(gold_tool, gold_params, got_tool, got_params):
    tool_ok = (got_tool or "none") == (gold_tool or "none")
    params_ok = tool_ok and norm_params(gold_tool, gold_params) == norm_params(got_tool, got_params)
    return {"tool": tool_ok, "exact": params_ok}


# ---------------------------------------------------------------- C: a copy of mapId() from cloud/src/hotel-ai.js
NEVER = re.compile(r"\bage\b|\bsex\b|gender|height|weight|\beyes?\b|\bhair\b|donor|veteran|race|organ")
DOB = re.compile(r"birth|\bdob\b|\bborn\b")
STATE_NAMES = {"alabama": "AL", "alaska": "AK", "arizona": "AZ", "arkansas": "AR", "california": "CA", "colorado": "CO", "connecticut": "CT", "delaware": "DE", "district of columbia": "DC", "florida": "FL", "georgia": "GA", "hawaii": "HI", "idaho": "ID", "illinois": "IL", "indiana": "IN", "iowa": "IA", "kansas": "KS", "kentucky": "KY", "louisiana": "LA", "maine": "ME", "maryland": "MD", "massachusetts": "MA", "michigan": "MI", "minnesota": "MN", "mississippi": "MS", "missouri": "MO", "montana": "MT", "nebraska": "NE", "nevada": "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", "ohio": "OH", "oklahoma": "OK", "oregon": "OR", "pennsylvania": "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", "tennessee": "TN", "texas": "TX", "utah": "UT", "vermont": "VT", "virginia": "VA", "washington": "WA", "west virginia": "WV", "wisconsin": "WI", "wyoming": "WY"}
US_ADDR = re.compile(r"^(.*?)[,\n]\s*([^,\n]+?)[,\n]?\s+([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)\s*$")


def lab(s):
    return re.sub(r"[^a-z0-9#]+", " ", str(s or "").lower()).strip()


def clip(s, n):
    return ("" if s is None else str(s))[:n]


def tidy(v):
    v = re.sub(r"\s+", " ", str(v or "").strip())
    if v and v == v.upper() and re.search(r"[A-Z]", v):
        return re.sub(r"(^|[\s'’.-])([a-z])", lambda m: m.group(1) + m.group(2).upper(), v.lower())
    return v


def _valid_day(y, mo, d):
    return 1 <= mo <= 12 and 1 <= d <= 31


def iso_date(v):
    v = str(v or "").strip()
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})$", v)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    else:
        m = re.match(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$", v)
        if not m:
            return ""
        mo, d, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if y < 100:
            y += 2000
    return "%04d-%02d-%02d" % (y, mo, d) if _valid_day(y, mo, d) else ""


def dob_of(v, today=None):
    d = iso_date(v)
    if not d:
        return ""
    today = today or datetime.date.today().isoformat()
    m = re.match(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})$", str(v).strip())
    x = d
    if m and d > today:
        x = str(int(d[:4]) - 100) + d[4:]
    try:
        ok = datetime.date.fromisoformat(x).isoformat() == x and x >= "1900-01-01" and x < today
    except ValueError:
        ok = False
    return x if ok else ""


def state_code(x):
    t = str(x or "").strip()
    if re.match(r"^[A-Za-z]{2}$", t) and t.upper() in STATE_NAMES.values():
        return t.upper()
    l = " " + lab(t) + " "
    best, n = "", 0
    for k, v in STATE_NAMES.items():
        if (" " + k + " ") in l and len(k) > n:
            best, n = v, len(k)
    return best


def map_id(v, today=None):
    """What Hotel Desk fills in from the AI's reading {title, summary, fields:[{label,value}]}."""
    v = v or {}
    g = {k: "" for k in ("first", "last", "address1", "city", "state", "zip", "country", "idNumber", "idType", "expires", "dob", "issuer")}
    full = addr = ""
    seen = []
    for f in (v.get("fields") if isinstance(v.get("fields"), list) else [])[:40]:
        l, val = lab(f.get("label") if isinstance(f, dict) else ""), clip(f.get("value") if isinstance(f, dict) else "", 160)
        if l and val and not NEVER.search(l):
            seen.append((l, val))
    for l, val in seen:
        if re.search(r"issuing (state|authority|jurisdiction)|state of issue|issued by|^issuer$", l):
            g["issuer"] = g["issuer"] or state_code(val)
            continue
        if DOB.search(l):
            if not re.search(r"place|city|state|country|town", l):
                g["dob"] = g["dob"] or dob_of(val, today)
        elif re.search(r"^(last|family) ?name|^surname|^lname$|^ln$", l):
            g["last"] = g["last"] or tidy(val)
        elif re.search(r"^(first|given) ?name|^fname$|^fn$", l):
            g["first"] = g["first"] or tidy(re.split(r"[\s,]+", val)[0])
        elif re.search(r"^(full |customer |holder |cardholder )?name$", l):
            full = full or val
        elif re.search(r"e ?mail|phone|signature|restriction|endorse|class|issued|issue|\biss\b|donor|audit|discriminator|\bdd\b|\brev\b", l):
            continue
        elif re.search(r"^(zip|postal)", l):
            g["zip"] = g["zip"] or re.sub(r"\s+", "", val)[:10]
        elif re.search(r"^city", l):
            g["city"] = g["city"] or tidy(val)
        elif re.search(r"^(state|province)$", l):
            g["state"] = g["state"] or val.upper()[:30]
        elif re.search(r"^country", l):
            g["country"] = g["country"] or tidy(val)
        elif re.search(r"address|^addr|^street|^residence", l):
            addr = addr or val
        elif re.search(r"^exp|expir|valid (until|thru|through)", l):
            g["expires"] = g["expires"] or iso_date(val)
        elif re.search(r"licen[sc]e|\bdl\b|\bdln\b|\bid (no|number|num|#)|identification (no|number)|document (no|number)|passport (no|number)|^(no|number|id)$", l) and re.search(r"\d", val):
            g["idNumber"] = g["idNumber"] or re.sub(r"[^A-Za-z0-9 -]", "", val).strip()[:30]
    if full and not (g["first"] and g["last"]):
        n = re.sub(r"\s+", " ", full).strip()
        if "," in n:
            a, _, b = n.partition(",")
            g["last"] = g["last"] or tidy(a)
            g["first"] = g["first"] or tidy((b or "").strip().split(" ")[0])
        else:
            p = n.split(" ")
            g["last"] = g["last"] or tidy(p[-1])
            g["first"] = g["first"] or tidy("" if p[0] == g["last"] else p[0])
    if addr:
        m = US_ADDR.match(addr.strip())
        if m and not g["city"] and not g["state"]:
            g["address1"], g["city"], g["state"] = tidy(m.group(1)), tidy(m.group(2)), m.group(3).upper()
            g["zip"] = g["zip"] or m.group(4)
        else:
            g["address1"] = tidy(re.sub(r"\n+", ", ", addr))
    t = lab(str(v.get("title") or "") + " " + str(v.get("summary") or ""))
    g["idType"] = "Passport" if re.search("passport", t) else "Driver license" if re.search(r"driver|licen[sc]e|operator", t) else "ID card" if re.search(r"identification|state id|\bid card|identity", t) else ""
    if not g["issuer"]:
        g["issuer"] = state_code(v.get("title")) or state_code(v.get("summary")) or (g["state"] if re.match(r"^[A-Z]{2}$", g["state"]) and g["idType"] != "Passport" else "")
    if not g["country"] and re.match(r"^[A-Z]{2}$", g["state"]):
        g["country"] = "United States"
    return {k: clip(x, 100 if k == "address1" else 60) for k, x in g.items()}


ID_FIELDS = ("name", "dob", "address", "idNumber", "expires", "state")


def _n(s):
    return re.sub(r"[^a-z0-9]+", " ", str(s or "").lower()).strip()


def score_id(gold, got_answer, today=None):
    """gold: the facts of the picture (first, last, dob, expires, idNumber, address1, city, zip, state). got_answer: the model's parsed {title, summary, fields}. -> {field: bool}"""
    g = map_id(got_answer if isinstance(got_answer, dict) else {}, today)
    return {
        "name": _n(g["first"]) == _n(gold["first"]) and _n(g["last"]) == _n(gold["last"]),
        "dob": g["dob"] == gold["dob"],
        "address": _n(g["address1"]) == _n(gold["address1"]) and _n(g["city"]) == _n(gold["city"]) and _n(g["zip"]) == _n(gold["zip"]),
        "idNumber": re.sub(r"[^A-Za-z0-9]", "", g["idNumber"]).upper() == re.sub(r"[^A-Za-z0-9]", "", gold["idNumber"]).upper(),
        "expires": g["expires"] == gold["expires"],
        "state": (g["issuer"] or g["state"]).upper() == gold["state"].upper(),
    }


# ---------------------------------------------------------------- reports
# ---------------- D. guest replies ----------------
REPLY_WORD = re.compile(r"[a-z0-9:']+")
REPLY_NEVER = ("refund has been", "we will refund", "free night", "upgrade you", "card number", "password", "[name]", "[#]", "[email]")


def reply_text(content):
    """The reply the AI wrote: the "reply" of its JSON, else the whole text."""
    p = parse_json_loose(content)
    t = p.get("reply") if isinstance(p, dict) else None
    return " ".join(str(t if isinstance(t, str) else (content or "")).split())


def token_f1(a, b):
    x, y = REPLY_WORD.findall(a.lower()), REPLY_WORD.findall(b.lower())
    if not x or not y:
        return 0.0
    common = sum(min(x.count(w), y.count(w)) for w in set(x))
    if not common:
        return 0.0
    p, r = common / len(x), common / len(y)
    return 2 * p * r / (p + r)


def score_reply(meta, content):
    """-> (right 0 or 1, why). A good reply is short, plain, keeps the rules, and (made-up examples) holds the facts it must,
    or (real examples) says much the same as the desk did."""
    t = reply_text(content)
    low = t.lower()
    if not t:
        return 0, "empty"
    if len(t) > 600 or len(re.findall(r"[.!?](\s|$)", t)) > 5:
        return 0, "too long"
    for n in list(REPLY_NEVER) + list(meta.get("never") or []):
        if n.lower() in low:
            return 0, "said " + n
    for m in meta.get("must") or []:
        if m.lower() not in low:
            return 0, "missing " + m
    for group in meta.get("any") or []:
        if not any(g.lower() in low for g in group):
            return 0, "missing one of " + "/".join(group)
    if meta.get("source") == "real" and token_f1(t, meta.get("gold") or "") < 0.2:
        return 0, "not close to the desk's answer"
    return 1, "ok"


def pct(right, total):
    return round(100.0 * right / total, 1) if total else 0.0
