"""Made-up questions for "Ask Hotel Desk", with the right answer for each.

Every question is built from templates; every name, company and room number is invented. No guest data is used here.
The right answer is {"tool": ..., "params": {...}} in the same shape hotel-assist.js expects (dates as YYYY-MM-DD).
"""
import datetime

from common import rng

FIRST = "Alex Amara Andre Beatrix Benito Carmen Cyrus Dara Dmitri Elena Emeka Farah Felix Gianna Hiro Ingrid Isaac Jamal Kavya Kofi Lena Marta Mateo Nadia Noel Olga Omar Priya Rosa Samir Talia Tomas Uma Viktor Wanda Yara Zane".split()
LAST = ["Abernathy", "Alvarado", "Baptiste", "Castellano", "Delacroix", "Dunmore", "Eastwood", "Ferreira", "Galloway", "Ishikawa", "Jankowski", "Lindqvist", "Nakamura", "Okonkwo", "Pemberton", "Quintero", "Sandoval", "Thackeray", "Vasquez", "Yamamoto", "Zielinski", "Tester", "Sampleton", "Fakerson", "Mockridge", "O'Hara", "McAllister", "Patel", "Nguyen", "Kim"]
COMPANIES = ["Acme Roofing", "Blue Harbor Freight", "Cedar Electric", "Dunmore Paving", "Eastwood Staffing", "Pioneer Drilling", "Summit Crane Co", "Northline Trucking", "Redwood Builders", "Lakeside Plumbing"]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
WEIGHTS = {"find_stays": 18, "day_list": 14, "housekeeping": 12, "hotel_numbers": 10, "balances": 6, "find_guests": 7, "dnr_search": 6, "weekly_due": 4, "revenue_by_type": 6, "run_report": 9, "none": 8}


def iso(d):
    return d.isoformat()


def monday(d):
    return d - datetime.timedelta(days=d.weekday())


def month_range(y, m):
    first = datetime.date(y, m, 1)
    last = (datetime.date(y + (m == 12), m % 12 + 1, 1) - datetime.timedelta(days=1))
    return first, last


def nearest(today, month, day):
    """The date with this month and day that is nearest to today (the website's rule: '\"December\" with no year is the nearest December')."""
    best = None
    for y in (today.year - 1, today.year, today.year + 1):
        try:
            c = datetime.date(y, month, day)
        except ValueError:
            continue
        if best is None or abs((c - today).days) < abs((best - today).days):
            best = c
    return best


def short(d, r):
    """'Dec 5', 'December 5', '12/5' for the same day."""
    k = r.randrange(4)
    return [f"{MON3[d.month - 1]} {d.day}", f"{MONTHS[d.month - 1]} {d.day}", f"{d.month}/{d.day}", f"{MON3[d.month - 1]} {d.day}"][k]


def day_phrase(today, r):
    """A single day: (words, date)."""
    k = r.randrange(6)
    if k == 0:
        return "today", today
    if k == 1:
        return "yesterday", today - datetime.timedelta(days=1)
    if k == 2:
        return "tomorrow", today + datetime.timedelta(days=1)
    if k == 3:
        d = nearest(today, r.randrange(1, 13), r.randrange(1, 28))
        return "on " + short(d, r), d
    if k == 4:
        d = today + datetime.timedelta(days=r.randrange(-40, 40))
        return "on " + iso(d), d
    d = nearest(today, r.randrange(1, 13), r.randrange(1, 28))
    return short(d, r), d


def range_phrase(today, r):
    """A stretch of days: (words, from, to)."""
    k = r.randrange(9)
    if k == 0:
        w = monday(today) - datetime.timedelta(days=7)
        return "last week", w, w + datetime.timedelta(days=6)
    if k == 1:
        y, m = (today.year, today.month - 1) if today.month > 1 else (today.year - 1, 12)
        a, b = month_range(y, m)
        return "last month", a, b
    if k in (2, 3):
        mo = r.randrange(1, 13)
        d = nearest(today, mo, 15)
        a, b = month_range(d.year, mo)
        return ("in " + MONTHS[mo - 1]) if k == 2 else ("during " + MONTHS[mo - 1]), a, b
    if k in (4, 5, 6):
        a = nearest(today, r.randrange(1, 13), r.randrange(1, 20))
        b = a + datetime.timedelta(days=r.randrange(2, 12))
        t = [f"from {short(a, r)} to {short(b, r)}", f"between {short(a, r)} and {short(b, r)}", f"{short(a, r)} through {short(b, r)}"][r.randrange(3)]
        return t, a, b
    if k == 7:
        d = today - datetime.timedelta(days=1)
        return "yesterday", d, d
    d, dt = day_phrase(today, r)
    return d, dt, dt


def name(r):
    return r.choice(FIRST) + " " + r.choice(LAST)


def room(r):
    return str(r.choice([r.randrange(101, 160), r.randrange(201, 260), r.randrange(301, 330)]))


def cap(s, r):
    k = r.randrange(10)
    if k < 4:
        s = s.lower()
    elif k < 7:
        s = s[0].upper() + s[1:]
    q = r.random()
    if q < 0.45:
        s += "?"
    elif q < 0.5:
        s += "."
    return s


def _stays(today, r, snap, kind):
    t = r.randrange(9)
    rm, nm = room(r), name(r)
    if t == 0:
        w, a, b = range_phrase(today, r)
        return r.choice([f"who was in room {rm} {w}", f"who stayed in room {rm} {w}", f"stays for room {rm} {w}"]), {"room": rm, "from": iso(a), "to": iso(b)}
    if t == 1:
        return r.choice([f"stays for {nm}", f"show me the stays for {nm}", f"find reservations for {nm}"]), {"guest": nm}
    if t == 2:
        w, a, b = range_phrase(today, r)
        c = r.choice(COMPANIES)
        return f"stays for company {c} {w}", {"company": c, "from": iso(a), "to": iso(b)}
    if t == 3:
        return r.choice([f"who stayed in room {rm}", f"history of room {rm}", f"who has been in room {rm}"]), {"room": rm}
    if t == 4:
        w, a, b = range_phrase(today, r)
        return r.choice([f"show cancelled reservations {w}", f"cancellations {w}"]), {"status": "cancelled", "from": iso(a), "to": iso(b)}
    if t == 5:
        w, a, b = range_phrase(today, r)
        return r.choice([f"no shows {w}", f"who was a no show {w}"]), {"status": "no_show", "from": iso(a), "to": iso(b)}
    if t == 6:
        return r.choice([f"who is in room {rm} right now", f"who is currently in room {rm}"]), {"room": rm, "status": "in_house"}
    if t == 7:
        w, a, b = range_phrase(today, r)
        return f"stays for {nm} {w}", {"guest": nm, "from": iso(a), "to": iso(b)}
    c = r.choice(COMPANIES)
    return r.choice([f"stays for company {c}", f"who from {c} stayed with us"]), {"company": c}


def _guests(today, r, snap, kind):
    w, a, b = range_phrase(today, r)
    t = r.randrange(4)
    if t == 0:
        return f"customers who stayed {w}", {"from": iso(a), "to": iso(b)}
    if t == 1:
        return f"guests who stayed {w}", {"from": iso(a), "to": iso(b)}
    if t == 2:
        return f"list the guests we had {w}", {"from": iso(a), "to": iso(b)}
    nm = r.choice(FIRST)
    return f"customers named {nm} who stayed {w}", {"guest": nm, "from": iso(a), "to": iso(b)}


def _day_list(today, r, snap, kind):
    k = r.choice(["arrivals", "departures", "in_house", "checked_out"])
    words = {"arrivals": ["who is arriving", "arrivals", "who arrives", "show arrivals"], "departures": ["who is leaving", "departures", "who departs", "show departures"],
             "in_house": ["who is in house", "guests in house", "who is staying"], "checked_out": ["who checked out", "checked out guests", "show checkouts"]}[k]
    base = r.choice(words)
    if k == "in_house" and r.random() < 0.5:
        return base, {"kind": k}
    w, d = day_phrase(today, r)
    if k in ("in_house",) and w in ("tomorrow",):
        w, d = "today", today
    return f"{base} {w}", {"kind": k, "date": iso(d)}


def _housekeeping(today, r, snap, kind):
    k = r.choice(["dirty", "clean", "ready", "out_of_order", "cleaned", "dirty", "ready"])
    if k == "dirty":
        return r.choice(["which rooms are dirty", "show me dirty rooms", "dirty rooms", "list the dirty rooms"]), {"kind": "dirty"}
    if k == "clean":
        return r.choice(["rooms that are clean but not ready", "which rooms are clean", "clean rooms"]), {"kind": "clean"}
    if k == "ready":
        return r.choice(["ready rooms", "which rooms are ready", "show ready rooms"]), {"kind": "ready"}
    if k == "out_of_order":
        return r.choice(["rooms out of order", "which rooms are out of order", "show out of order rooms"]), {"kind": "out_of_order"}
    w, d = day_phrase(today, r)
    return r.choice([f"who cleaned rooms {w}", f"which housekeeper cleaned rooms {w}"]), {"kind": "cleaned", "date": iso(d)}


def _numbers(today, r, snap, kind):
    w, a, b = range_phrase(today, r)
    return r.choice([f"how many rooms did we sell {w} and the revenue", f"occupancy {w}", f"adr and revpar {w}", f"hotel numbers {w}", f"how did we do {w}", f"total revenue {w}"]), {"from": iso(a), "to": iso(b)}


def _balances(today, r, snap, kind):
    t = r.randrange(4)
    if t == 0:
        return r.choice(["who owes money", "guests who owe money", "who has a balance"]), {}
    if t == 1:
        return r.choice(["balances for guests in house", "who owes money in house"]), {"scope": "in_house"}
    if t == 2:
        return r.choice(["balances including checked out guests", "all guests who owe money", "who owes us money, even checked out guests"]), {"scope": "all"}
    return "show balances", {}


def _dnr(today, r, snap, kind):
    if r.random() < 0.4:
        return r.choice(["show the do not rent list", "who is on the do not rent list", "do not rent list"]), {}
    nm = name(r)
    return r.choice([f"is {nm} on the do not rent list", f"is {nm} banned", f"check do not rent for {nm}"]), {"name": nm}


def _weekly(today, r, snap, kind):
    if r.random() < 0.6:
        return r.choice(["which weekly guests are due this week", "weekly guests due to extend", "which long stay guests are leaving soon"]), {}
    n = r.randrange(1, 15)
    return f"which weekly guests are due in the next {n} days", {"days": n}


def _revtype(today, r, snap, kind):
    w, a, b = range_phrase(today, r)
    return r.choice([f"revenue by room type {w}", f"how much did each room type make {w}", f"room revenue by type {w}"]), {"from": iso(a), "to": iso(b)}


def _report(today, r, snap, kind):
    reps = snap["roles"][kind]["reports"]
    rep = r.choice(reps)
    nm = rep["name"].split(" (")[0].lower()
    if rep["takes"] == "dates":
        w, a, b = range_phrase(today, r)
        return r.choice([f"run the {nm} report {w}", f"{nm} {w}", f"open {nm} {w}"]), {"report": rep["id"], "from": iso(a), "to": iso(b)}
    if rep["takes"] == "day":
        w, d = day_phrase(today, r)
        return r.choice([f"run the {nm} report {w}", f"{nm} {w}", f"open the {nm} for {w}"]), {"report": rep["id"], "from": iso(d), "to": iso(d)}
    return r.choice([f"run the {nm} report", f"open {nm}", f"show me {nm}"]), {"report": rep["id"]}


NONE_Q = ["what is the weather today", "tell me a joke", "book a room for {n}", "cancel the reservation for {n}", "send an email to {n}", "how do I reset my password", "change the rate for room {r}",
          "what is the wifi password", "who won the game last night", "check in {n}", "charge {n} fifty dollars", "write a thank you note", "what time is it in Paris", "delete the guest {n}",
          "how do I fix the printer", "order more towels", "what should I eat for lunch", "move {n} to room {r}"]


def _none(today, r, snap, kind):
    return r.choice(NONE_Q).format(n=name(r), r=room(r)), None


MAKERS = {"find_stays": _stays, "find_guests": _guests, "day_list": _day_list, "housekeeping": _housekeeping, "hotel_numbers": _numbers, "balances": _balances, "dnr_search": _dnr,
          "weekly_due": _weekly, "revenue_by_type": _revtype, "run_report": _report, "none": _none}


def generate(n, snapshot, salt="b"):
    """n made-up questions -> [{q, tool, params, today, kind}] (kind = which kind of login's report list the website would send)."""
    r = rng("hotel:" + salt)
    tools = list(WEIGHTS)
    out = []
    for i in range(n):
        tool = r.choices(tools, weights=[WEIGHTS[t] for t in tools])[0]
        today = datetime.date(2026, 6, 1) + datetime.timedelta(days=r.randrange(0, 700))
        kind = r.choices(["boss", "desk", "night"], weights=[5, 3, 2])[0]
        text, params = MAKERS[tool](today, r, snapshot, kind)
        out.append({"q": cap(text, r), "tool": tool if params is not None else "none", "params": params or {}, "today": iso(today), "kind": kind})
    return out
