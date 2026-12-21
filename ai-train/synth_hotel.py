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
WEIGHTS = {"find_stays": 18, "day_list": 14, "housekeeping": 12, "hotel_numbers": 10, "balances": 6, "find_guests": 7, "dnr_search": 6, "weekly_due": 4, "revenue_by_type": 6, "run_report": 9,
           "do_action": 48, "how_to": 10, "none": 8}   # do_action / how_to added Dec 13 2026 (owner: "train it to do the jobs for the employees");
# do_action raised to 48 on Dec 19 2026 with many more everyday ways of saying a job (owner: "naturally understand the language ... collect the payment for 105")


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
    words = {"arrivals": ["who is arriving", "arrivals", "who arrives", "show arrivals", "who is due in", "who is coming in", "who checks in"], "departures": ["who is leaving", "departures", "who departs", "show departures", "who is due out", "who is due out today", "which rooms are due out", "due outs", "who has to check out", "who is checking out", "list of due outs", "who is supposed to leave"],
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
        return r.choice(["who owes money", "guests who owe money", "who has a balance", "balances owed", "which rooms still owe money", "who has not paid", "unpaid balances", "who still owes us"]), {}
    if t == 1:
        return r.choice(["balances for guests in house", "who owes money in house", "who in house has not paid", "in house balances owed"]), {"scope": "in_house"}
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


# Things Ask Hotel Desk can NOT do or answer. (Until Dec 13 this list also had "check in {n}", "cancel the reservation for {n}", "move {n} to room {r}" and
# "charge {n} fifty dollars", which taught the AI to refuse jobs it CAN do since Dec 4 (do_action). Those are now do_action practice below.)
NONE_Q = ["what is the weather today", "tell me a joke", "send an email to {n}", "change the rate for room {r} on the website", "who won the game last night", "write a thank you note",
          "what time is it in Paris", "delete the guest {n} for good", "order more towels", "what should I eat for lunch", "call {n}", "play some music", "what is the stock price of apple",
          "text my manager", "turn off the lights in room {r}"]


def _none(today, r, snap, kind):
    return r.choice(NONE_Q).format(n=name(r), r=room(r)), None


# ---------- do_action: the employee wants a job DONE (hotel-act.js fromAi reads these params) ----------
WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
NUMW = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven"}
CHARGES = [("pet fee", [10, 15, 20, 25]), ("damage", [50, 75, 100, 150]), ("smoking fee", [100, 150, 250]), ("late checkout", [20, 25, 30]), ("rollaway", [10, 15]), ("parking", [5, 10])]
CARDS = ["visa", "mastercard", "amex", "discover"]
OOO_WHY = ["leak", "ac broken", "no hot water", "carpet cleaning", "bed bugs", "broken window", "painting", "plumbing"]


def _nights(r):
    n = r.randrange(1, 8)
    return n, (NUMW[n] if r.random() < 0.4 else str(n))


# ---- everyday wording (Dec 19 2026): how the front desk really types - no $ sign, "rm 103", "pls", small typos, words for numbers ----
WORDNUM = {20: "twenty", 25: "twenty five", 30: "thirty", 40: "forty", 45: "forty five", 50: "fifty", 60: "sixty", 65: "sixty five", 75: "seventy five", 80: "eighty", 100: "a hundred", 150: "one fifty", 200: "two hundred", 300: "three hundred"}
PAY_AMTS = [35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 89, 95, 100, 110, 120, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500, 64.2, 72.5, 89.99, 131.1, 248.75]
STAFF_TYPOS = [("payment", "pymt"), ("payment", "paymnt"), ("payment", "payement"), ("collect", "colect"), ("received", "recieved"), ("check out", "chk out"), ("checkout", "chkout"), ("please", "pls"), ("room ", "rm "), ("room ", "#")]


def money(r, amt):
    """65 -> "$65" | "65" | "65 dollars" | "65 bucks" | "$65.00" | "sixty five" (the AI must still answer amount 65)."""
    if isinstance(amt, float):
        return r.choice([f"${amt:.2f}", f"{amt:.2f}", f"{amt:.2f} dollars"])
    k = r.randrange(10)
    if k < 3:
        return f"${amt}"
    if k < 5:
        return str(amt)
    if k == 5:
        return f"{amt} dollars"
    if k == 6:
        return f"{amt} bucks"
    if k == 7:
        return f"${amt}.00"
    return WORDNUM.get(amt, f"${amt}")


def where(r, rm):
    return r.choice([rm, rm, f"room {rm}", f"room {rm}", f"rm {rm}", f"#{rm}", f"the guest in {rm}", f"the guest in room {rm}"])


def messy(s, r):
    """Sometimes add a friendly lead-in/ending, drop the $ sign or make one small common typo - never touching the numbers."""
    if r.random() < 0.25:
        verb = s.split(" ", 1)[0].lower() in ("take", "collect", "post", "put", "charge", "add", "bill", "record", "apply", "check", "run", "extend", "move", "mark", "cancel", "refund", "chk")
        s = r.choice(["hey ", "pls ", "real quick ", "ok "] + (["can you ", "please ", "go ahead and ", "i need you to ", "could you "] if verb else [])) + s
    if r.random() < 0.15:
        s += r.choice([" pls", " please", " thanks", " thank you", " asap", " now"])
    if r.random() < 0.15:
        a, b = r.choice(STAFF_TYPOS)
        if a in s:
            s = s.replace(a, b, 1)
    return s


def _pay(r, rm, nm, P):
    """Taking a payment, said every way the desk says it. A missing amount or payment type is left out of the answer
    (hotel-act.js then asks "How much?" / "Cash or card?" and the next short answer fills it in)."""
    amt = r.choice(PAY_AMTS)
    m = money(r, amt)
    w = where(r, rm)
    how = r.choice(["cash"] * 4 + CARDS + ["card", "credit card", "card", ""])
    hw = {"credit card": "credit card", "card": "card"}.get(how, how)
    meth = how if how in (["cash"] + CARDS) else None          # "card" alone does not say which card: the desk is asked
    k = r.randrange(6)
    if k == 0:   # no amount, no type: "collect the payment for 105"
        t = r.choice([f"collect the payment for {rm}", f"collect payment from {w}", f"take a payment for {w}", f"post a payment on {w}", f"{rm} wants to pay",
                      f"{rm} is paying now", f"collect from {rm}", f"take payment {rm}", f"{w} is here to pay", f"payment for {rm}", f"{rm} came to pay their balance",
                      f"collect money from {w}", f"{rm} wants to pay for tonight", f"guest in {rm} wants to pay"])
        return messy(t, r), P(room=rm)
    if k == 1 or not meth:   # amount, no type: "post a payment for $65 in room 103"
        t = r.choice([f"post a payment for {m} in room {rm}", f"post a {m} payment on {w}", f"collect {m} from {w}", f"take {m} from {w}", f"{rm} paid {m}",
                      f"got {m} from {w}", f"received {m} from {w}", f"{w} gave me {m}", f"{m} for {rm}", f"{m} payment {rm}", f"put a {m} payment on {rm}",
                      f"{rm} is paying {m}", f"apply {m} to {w}", f"record a {m} payment for {rm}", f"collected {m} from {w}", f"{rm} dropped off {m}"])
        if hw in ("card", "credit card"):
            t = r.choice([f"{rm} paid {m} by {hw}", f"run the {hw} for {m} on {rm}", f"take {m} on {hw} from {rm}", f"{w} paid {m} with a {hw}"])
        return messy(t, r), P(room=rm, amount=amt)
    if k == 2:   # type, no amount: "103 is paying cash"
        t = r.choice([f"{rm} is paying {how}", f"take a {how} payment from {w}", f"collect {how} from {rm}", f"{rm} wants to pay with {how}", f"post a {how} payment on {w}"])
        return messy(t, r), P(room=rm, method=how)
    t = r.choice([f"take {m} {how} from {w}", f"{rm} paid {m} {how}", f"post a {m} {how} payment on {w}", f"{w} is paying {m} with {how}", f"collect {m} {how} from {rm}",
                  f"collected {m} {how} from {w}", f"got {m} {how} from {rm}", f"{m} {how} for {rm}", f"{how} payment {m} {rm}", f"{rm} {m} {how}", f"received {m} in {how} from {w}",
                  f"{w} gave me {m} {how}", f"post {m} {how} to {rm}", f"{rm} paid {m} on their {how}", f"put {m} {how} on {rm}"])
    if k == 5 and how in CARDS:   # with the card's last 4
        l4 = str(r.randrange(1000, 10000))
        t = r.choice([f"{rm} paid {m} on the {how} ending {l4}", f"take {m} on {how} {l4} from {rm}", f"charge the {how} ending in {l4} {m} for {rm}"])
        return messy(t, r), P(room=rm, amount=amt, method=how, last4=l4)
    return messy(t, r), P(room=rm, amount=amt, method=how)


def _charge(r, rm, P):
    """Posting a charge, said the everyday way."""
    code, amts = r.choice(CHARGES)
    amt = r.choice(amts)
    m, w = money(r, amt), where(r, rm)
    t = r.choice([f"charge {rm} {m} {code}", f"add {code} {m} to {w}", f"put {m} {code} on {rm}", f"{rm} owes {m} for {code}", f"bill {w} {m} for {code}",
                  f"add a {code} to {rm} for {m}", f"{code} {m} room {rm}", f"post {code} {m} to {w}", f"charge {w} for {code} {m}", f"{rm} needs a {m} {code}"] + ([f"{rm} wants a late check out, charge {m}", f"late check out for {rm} {m}", f"{w} stayed past 11, charge {m} late checkout"] if code == "late checkout" else []))
    if code == "pet fee" and r.random() < 0.4:
        t = r.choice([f"{rm} has a dog, add {m} pet fee", f"{w} has a pet, charge {m}"])
    return messy(t, r), P(room=rm, amount=amt, code=code)


def _action(today, r, snap, kind):
    rm, rm2, nm = room(r), room(r), name(r)
    while rm2 == rm:
        rm2 = room(r)
    a = r.choices(["check_out", "check_in", "extend", "move", "post_charge", "take_payment", "refund", "room_status", "out_of_order", "cancel_res", "no_show", "recheck"],
                  weights=[12, 9, 12, 9, 11, 9, 8, 10, 7, 7, 6, 9])[0]
    P = lambda **k: dict(action=a, **k)
    if a == "recheck":   # check out and straight back in on a new folio (Dec 13 2026)
        n, w = _nights(r)
        k = r.randrange(5)
        if k == 0:
            return r.choice([f"check out and check back in {rm}", f"re-check in room {rm}", f"recheck {rm}", f"check out {rm} and check them right back in on a new folio"]), P(room=rm)
        if k == 1:
            return r.choice([f"re-check in {rm} for {w} nights", f"check out and re-check in room {rm} for {w} nights", f"check {rm} out and back in for {w} nights"]), P(room=rm, nights=n)
        if k == 2:
            return r.choice([f"check out and check in room {rm} and transfer the deposit to the new folio", f"re-check in {rm} and move the deposit over", f"check in and check out room {rm} and transfer the deposit to the new room"]), P(room=rm)
        if k == 3:
            return r.choice([f"re-check in {rm} for {w} nights but leave the deposit on the old folio", f"check out and check back in {rm} for {w} nights, do not move the deposit"]), P(room=rm, nights=n, move=False)
        amt = r.choice([20, 30, 50, 75, 100])
        return r.choice([f"re-check in {rm} for {w} nights, ${amt} damage", f"check out and re-check in {rm} for {w} nights and charge ${amt} for damages first"]), P(room=rm, nights=n, amount=amt)
    if a == "check_out":
        return messy(r.choice([f"check out {rm}", f"checkout room {rm}", f"{rm} is leaving, check them out", f"please check out room {rm}", f"check out the guest in {rm}", f"{rm} checked out", f"{rm} left", f"{rm} is gone check them out", f"chk out {rm}", f"{rm} is leaving", f"{rm} is leaving now", f"she paid, check her out of {rm}", f"he paid, check him out of {rm}", f"they paid, check out {rm}", f"{rm} dropped the key, check out", f"{rm} is done, check out", f"guest in {rm} is checking out", f"c/o {rm}", f"departure {rm} check out", f"{rm} turned in the key", f"check out {where(r, rm)} please"]), r), P(room=rm)
    if a == "check_in":
        if r.random() < 0.6:
            return r.choice([f"check in {nm}", f"check {nm} in", f"{nm} is here, check them in", f"checkin {nm}"]), P(name=nm)
        return r.choice([f"check in the reservation in {rm}", f"check in room {rm}", f"the guest for {rm} is here, check in"]), P(room=rm)
    if a == "extend":
        if r.random() < 0.3:
            d = r.choice(WEEKDAYS)
            return r.choice([f"{rm} wants to stay till {d}", f"extend {rm} until {d}", f"keep room {rm} till {d}", f"extend {rm} through {d}", f"{rm} is staying until {d}", f"let {rm} stay until {d}"]), P(room=rm, until=d)
        n, w = _nights(r)
        return r.choice([f"extend {rm} {w} nights", f"add {w} nights to room {rm}", f"{rm} wants {w} more nights", f"extend room {rm} by {w} night" + ("s" if n > 1 else ""), f"add {w} more nights to {rm}", f"add {w} more nights to {rm}", f"{rm} is staying {w} more nights", f"{rm} wants to stay {w} more nights", f"keep {rm} for {w} more nights", f"{rm} needs {w} more nights", f"extend stay for {rm} {w} more nights", f"{rm} wants to extend {w} nights"]), P(room=rm, nights=n)
    if a == "move":
        return r.choice([f"move {rm} to {rm2}", f"move the guest in {rm} to room {rm2}", f"switch {rm} to {rm2}", f"room move {rm} to {rm2}", f"change room {rm} to {rm2}", f"change {rm} to room {rm2}", f"{rm} wants to change rooms, put them in {rm2}", f"{rm} needs a different room, give them {rm2}", f"transfer {rm} to {rm2}", f"put the guest in {rm} into {rm2}", f"room change {rm} to {rm2}"]), P(room=rm, to=rm2)
    if a == "post_charge" and r.random() < 0.5:
        return _charge(r, rm, P)
    if a == "post_charge":
        code, amts = r.choice(CHARGES)
        amt = r.choice(amts)
        if r.random() < 0.35:
            return r.choice([f"add a ${amt} {code} every night on {rm}", f"charge {rm} ${amt} {code} each night", f"put a nightly {code} of ${amt} on room {rm}"]), P(room=rm, amount=amt, code=code, recurring=True)
        return r.choice([f"add a ${amt} {code} to {rm}", f"charge room {rm} ${amt} for {code}", f"post ${amt} {code} on {rm}", f"put a {code} of ${amt} on room {rm}"]), P(room=rm, amount=amt, code=code)
    if a == "take_payment":
        return _pay(r, rm, nm, P)
    if a == "refund":
        amt = r.choice([10, 20, 25, 40, 50, 75, 100, 150])
        if r.random() < 0.5:
            c, l4 = r.choice(CARDS), str(r.randrange(1000, 10000))
            return r.choice([f"refund ${amt} to the {c} ending {l4} on {rm}", f"give {rm} a ${amt} refund on the {c} ending in {l4}"]), P(room=rm, amount=amt, method=c, last4=l4)
        if r.random() < 0.5:
            c = r.choice(CARDS)
            return r.choice([f"refund ${amt} to the {c} on {rm}", f"{rm} needs a ${amt} refund on their {c}"]), P(room=rm, amount=amt, method=c)
        return messy(r.choice([f"refund ${amt} cash to {rm}", f"give room {rm} ${amt} back in cash", f"refund {rm} {amt} in cash", f"give {rm} their ${amt} back", f"{rm} needs ${amt} back, cash", f"cash refund ${amt} for room {rm}"]), r), P(room=rm, amount=amt, method="cash")
    if a == "room_status":
        cond = r.choice(["clean", "dirty", "ready"])
        if r.random() < 0.5:
            return r.choice([f"{rm} and {rm2} {cond}", f"mark {rm} and {rm2} {cond}", f"rooms {rm}, {rm2} are {cond}"]), P(rooms=[rm, rm2], cond=cond)
        return r.choice([f"mark {rm} {cond}", f"{rm} is {cond}", f"set room {rm} to {cond}"]), P(rooms=[rm], cond=cond)
    if a == "out_of_order":
        why, d = r.choice(OOO_WHY), r.randrange(1, 8)
        dw = NUMW[d] if r.random() < 0.3 else str(d)
        return r.choice([f"put {rm} out of order {dw} days, {why}", f"take room {rm} out of order for {dw} days because of {why}", f"{rm} out of order {dw} days {why}"]), P(rooms=[rm], days=d, reason=why)
    if a == "cancel_res":
        if r.random() < 0.6:
            return r.choice([f"cancel the reservation for {nm}", f"cancel {nm}'s reservation", f"{nm} called to cancel"]), P(name=nm)
        return r.choice([f"cancel the reservation in {rm}", f"cancel room {rm}'s booking"]), P(room=rm)
    if r.random() < 0.6:
        return r.choice([f"{nm} is a no show", f"mark {nm} no show", f"no show {nm}"]), P(name=nm)
    return r.choice([f"mark {rm} as a no show", f"the reservation in {rm} is a no show"]), P(room=rm)


# ---------- how_to: the employee asks HOW to do something (topic ids from hotel-help.js TOPICS / the HELP list) ----------
HOWTO = {"refund": ["how do I give a refund", "how to refund a guest", "guest needs money back, how", "how do I refund a card payment"], "split": ["how do I split a payment between cash and card", "guest wants to pay half cash half card, how", "split payment cash and visa", "how do i do a split payment", "guest is paying part cash and part card", "how to take two payments for one guest", "how do I split the bill between two cards"],
         "payment": ["how do I take a payment", "where do I post a payment"], "walkin": ["how do I check in a walk in", "guest has no reservation, how do I check them in"],
         "aicheckin": ["how do I use ai check in", "how does the photo of the id check in work"], "checkout": ["how do I check out a guest", "where is check out"],
         "newres": ["how do I make a reservation", "how to book a room for next week"], "changestay": ["how do I extend a stay", "how to move a guest to another room", "how do I shorten a stay", "how do I make a guest leave earlier", "how to change the departure date", "guest wants to leave a day early, what do I do", "how do I change the number of nights"],
         "cancel": ["how do I cancel a reservation", "how to mark a no show"], "charge": ["how do I add a pet fee", "how to post a damage charge"],
         "shift": ["how do I close my shift", "where is the shift report"], "nightaudit": ["how do I run the night audit", "how to close the day"],
         "housekeeping": ["how do I mark rooms clean", "where do I set rooms dirty"], "ooo": ["how do I take a room out of order", "how to block a room for repairs"],
         "dnr": ["how do I add someone to do not rent", "how to ban a guest"], "emailfolio": ["how do I email a receipt", "how to print the folio for a guest"],
         "wifi": ["how do I give a guest the wifi", "where is the wifi code"], "tape": ["how do I see which rooms are free", "where is the tape chart"]}


def _howto(today, r, snap, kind):
    if r.random() < 0.12:   # shortening a stay is not a job the assistant can do (extend only adds nights): it points to the help topic
        rm, n = room(r), r.randrange(1, 4)
        return r.choice([f"make {rm} leave tomorrow", f"shorten the stay for {rm}", f"take {n} nights off {rm}", f"shorten room {rm} by {n} night" + ("s" if n > 1 else ""), f"make {rm} depart a day early"]), {"topic": "changestay"}
    t = r.choice(list(HOWTO))
    return r.choice(HOWTO[t]), {"topic": t}


MAKERS = {"find_stays": _stays, "find_guests": _guests, "day_list": _day_list, "housekeeping": _housekeeping, "hotel_numbers": _numbers, "balances": _balances, "dnr_search": _dnr,
          "weekly_due": _weekly, "revenue_by_type": _revtype, "run_report": _report, "do_action": _action, "how_to": _howto, "none": _none}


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
