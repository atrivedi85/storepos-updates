"""Made-up bookkeeping for the practice run (--dry-run) and the tests ONLY.

The real "Bookkeeping" skill learns from the owner's own categorized transactions (sent to this PC by the Ledger Desk button "Teach my AI PC from these books").
This file invents a small imaginary motel business so the whole pipeline can be tried without anyone's real books. It is never used for the real training.

Widened Dec 20 2026: many more kinds of bank wording ("On-Us Check 1043", "POS PURCHASE", "ACH DEBIT", "PREAUTHORIZED DEBIT", "ONLINE TRANSFER TO CHK ...1234", Zelle,
card and loan payments, NSF / returned item fees, truncated and misspelled store names, UPPER / lower / Title case) and the owner's house rules:
  - a deposit into a bank account (bankDeposit true) is NEVER income: it goes to "Bank Deposits (not income)" (the app's own waiting-for-income account);
  - a payment to a credit card or a loan goes to that card or loan, never to an expense;
  - money moved to / from the owner's other businesses goes to "Transfers with My Other Businesses";
  - money moved to an account the books do not track (personal), or cash taken out, goes to "Owner's Draw";
  - bank and card fees go to "Bank & Card Fees"; payroll services go to "Payroll".
Every company, lender and person below is invented. Names of the owner's real companies or people must never be put here (a test checks a small deny list).
"""
from common import rng

# (name, type). The names Business Checking, Bank Deposits (not income), Owner's Draw, Bank & Card Fees, Interest Paid, Refunds & Credits, Contractors,
# Shipping & Postage and Office Supplies are the app's own default chart of accounts (ledger/app/app.js DEFAULT_ACCOUNTS); the rest are what a made-up motel adds.
CATEGORIES = [("Hotel Supplies", "expense"), ("Utilities", "expense"), ("Payroll", "expense"), ("Rent", "expense"), ("Repairs & Maintenance", "expense"), ("Insurance", "expense"),
              ("Advertising", "expense"), ("Office Supplies", "expense"), ("Meals", "expense"), ("Fuel", "expense"), ("Software & Subscriptions", "expense"), ("Bank & Card Fees", "expense"),
              ("Taxes & Licenses", "expense"), ("Laundry & Linen", "expense"), ("Internet & Phone", "expense"), ("Contractors", "expense"), ("Shipping & Postage", "expense"),
              ("Interest Paid", "expense"), ("Room Revenue", "income"), ("Other Income", "income"), ("Refunds & Credits", "income"), ("Owner's Draw", "equity"),
              ("Bank Deposits (not income)", "liability"), ("Transfers with My Other Businesses", "other"), ("Business Checking", "bank account"), ("Savings", "bank account"),
              ("Visa Card", "credit card"), ("Amex Card", "credit card"), ("Chase Card", "credit card"), ("Citi Card", "credit card"), ("Capital One Card", "credit card"),
              ("Equipment Loan", "loan"), ("Building Loan", "loan")]

DEPOSITS = "Bank Deposits (not income)"
OTHER_BIZ = "Transfers with My Other Businesses"

MERCHANTS = {
    "Hotel Supplies": ["SAMS CLUB", "COSTCO WHSE", "WALMART SUPERCENTER", "ULINE", "AMAZON MKTPLACE", "RESTAURANT DEPOT", "SYSCO GUEST SUPPLY"],
    "Utilities": ["DUKE ENERGY", "CITY WATER DEPT", "ATMOS GAS", "WASTE MGMT", "COUNTY SEWER DISTRICT", "RIVERBEND ELECTRIC COOP"],
    "Payroll": ["GUSTO PAYROLL", "ADP PAYROLL FEES", "PAYCHEX EIB INVOICE", "INTUIT PAYROLL SERVICE", "ADP TAX", "ADP TOTALSOURCE PAYROLL", "GUSTO NET PAY", "PAYCHEX TPS TAXES"],
    "Rent": ["RIVERBEND PROPERTIES RENT", "LAKESHORE REALTY LEASE", "OAKMONT PROPERTY MGMT"],
    "Repairs & Maintenance": ["HOME DEPOT", "LOWES", "ACE HARDWARE", "ABC PLUMBING", "HALE PLUMBING", "COOL AIR HVAC SERVICE", "BROOKSIDE LAWN CARE", "SHERWIN WILLIAMS"],
    "Insurance": ["STATE FARM INS", "HARTFORD PREMIUM", "MERIDIAN INSURANCE AGENCY", "LIBERTY MUTUAL PREM"],
    "Advertising": ["GOOGLE ADS", "FACEBK ADS", "YELP ADVERTISING", "TRIPADVISOR MEDIA"],
    "Office Supplies": ["STAPLES", "OFFICE DEPOT", "VISTAPRINT"],
    "Meals": ["PANERA BREAD", "CHICK-FIL-A", "SUBWAY", "WAFFLE HOUSE", "DOMINOS PIZZA", "MCDONALDS"],
    "Fuel": ["SHELL OIL", "SPEEDWAY", "KROGER FUEL", "BP PRODUCTS", "MARATHON PETRO", "LOVES TRAVEL STOP"],
    "Software & Subscriptions": ["QUICKBOOKS ONLINE", "ZOOM.US", "MICROSOFT 365", "DROPBOX", "ADOBE SYSTEMS", "GOOGLE WORKSPACE"],
    "Taxes & Licenses": ["STATE DEPT OF REVENUE", "COUNTY CLERK LICENSE", "CITY BUSINESS LICENSE", "COUNTY TREASURER PROPERTY TAX", "STATE LODGING TAX"],
    "Laundry & Linen": ["CINTAS LINEN", "ALSCO UNIFORM", "DELTA LINEN SUPPLY", "SUNRISE LAUNDRY SVC"],
    "Internet & Phone": ["SPECTRUM", "AT&T WIRELESS", "VERIZON WIRELESS", "COMCAST BUSINESS", "T-MOBILE"],
    "Shipping & Postage": ["USPS", "UPS STORE", "FEDEX"],
}
# a few cheap-or-dear ranges so amounts look like the category (rent and insurance are round and large, fuel is small)
RANGE = {"Hotel Supplies": (40, 1400), "Utilities": (90, 1800), "Payroll": (350, 9500), "Rent": (1500, 6500), "Repairs & Maintenance": (25, 2200), "Insurance": (180, 2600),
         "Advertising": (30, 900), "Office Supplies": (8, 260), "Meals": (6, 120), "Fuel": (18, 140), "Software & Subscriptions": (9, 330), "Taxes & Licenses": (25, 4800),
         "Laundry & Linen": (120, 1600), "Internet & Phone": (45, 420), "Shipping & Postage": (6, 240), "Contractors": (150, 3200)}
CHECK_MEMO = {   # a paper check: the memo (the payee's name) tells the category
    "Brookside Lawn Care": "Repairs & Maintenance", "Hale Plumbing": "Repairs & Maintenance", "Cool Air HVAC": "Repairs & Maintenance", "Riverbend Properties": "Rent",
    "Delta Linen Supply": "Laundry & Linen", "Meridian Insurance Agency": "Insurance", "County Treasurer": "Taxes & Licenses", "Sunrise Laundry": "Laundry & Linen",
    "Pinecrest Paint and Drywall": "Contractors", "Tri-State Roofing": "Contractors", "Granite Electric": "Contractors", "Lakeside Cleaning Crew": "Contractors",
    "Ridgeway Office Supply": "Office Supplies", "Valley Waste Service": "Utilities"}
FIRST = "Alex Amara Andre Beatrix Carmen Cyrus Dara Elena Farah Felix Gianna Hiro Ingrid Isaac Kavya Lena Marta Mateo Nadia Omar Priya Samir Talia Uma Viktor Wanda Yara".split()
LAST = ["Abernathy", "Alvarado", "Baptiste", "Castellano", "Dunmore", "Eastwood", "Ferreira", "Galloway", "Lindqvist", "Nakamura", "Pemberton", "Quintero", "Sandoval", "Thackeray",
        "Vasquez", "Zielinski", "Tester", "Sampleton", "Fakerson", "Mockridge"]
SISTER_BIZ = ["Sunset Inn LLC", "Maple Court Suites LLC", "Harborview Lodging LLC", "Cedar Ridge Holdings LLC", "Bluebird Laundromat LLC", "Northgate Fuel & Food LLC", "Willow Creek Storage LLC"]
CARDS = {"Amex Card": ["AMEX EPAYMENT ACH PMT", "AMERICAN EXPRESS ACH PMT", "AMEX EPAYMENT"], "Chase Card": ["CHASE CREDIT CRD AUTOPAY", "CHASE CREDIT CRD EPAY", "JPMORGAN CHASE CARD PMT"],
         "Citi Card": ["CITI CARD ONLINE PAYMENT", "CITIBANK CARD PMT", "CITI AUTOPAY PAYMENT"], "Capital One Card": ["CAPITAL ONE CRCARDPMT", "CAPITAL ONE ONLINE PMT", "CAPITAL ONE MOBILE PMT"],
         "Visa Card": ["PAYMENT TO VISA CARD", "ONLINE PAYMENT TO VISA", "VISA CARD AUTOPAY"]}
LOANS = {"Equipment Loan": ["HARBOR EQUIPMENT FINANCE", "HARBOR EQUIP FIN LOAN PMT", "LOAN PAYMENT HARBOR EQUIPMENT"], "Building Loan": ["PINECREST BANK LOAN PMT", "LAKEVIEW CREDIT UNION LOAN", "SBA LOAN PAYMENT LAKEVIEW CU"]}
LOAN_AMT = {"Equipment Loan": 1180.55, "Building Loan": 4262.18}
PROCESSORS = ["CARD SETTLEMENT", "MERCH BNKCD SETTLEMENT", "STRIPE TRANSFER", "BOOKING.COM PAYOUT", "EXPEDIA PAYOUT", "HOTELS.COM PAYMENT", "SQUARE INC DEPOSIT", "ELAVON SETTLEMENT", "VALOR PAYTECH BATCH"]
CITIES = ["SPRINGFIELD", "KY", "OH", "TN", "FRANKFORT", "MADISON IN", "DAYTON OH"]
BANK_WORDS = ["POS PURCHASE", "POS PURCHASE", "DEBIT CARD PURCHASE", "PURCHASE AUTHORIZED ON {md}", "CHECKCARD {md}", "ACH DEBIT", "PREAUTHORIZED DEBIT", "RECURRING PAYMENT", "ONLINE PAYMENT", ""]

# how often each kind of line comes up (percent-ish weights)
KINDS = {"expense": 34, "card_payment": 8, "loan_payment": 3, "other_biz": 6, "savings": 3, "draw": 5, "fee": 8, "check": 8, "deposit": 15, "card_charge": 6, "card_credit": 2, "card_fee": 2, "card_pay_in": 2,
         "loan_side": 1, "reversal": 1}


def _fuzz(name, r):
    """What a bank really prints for a store name: cut short, a missing letter, other capital letters."""
    k = r.random()
    if k < 0.12 and len(name) > 14:
        name = name[: r.randrange(11, min(len(name), 24))].rstrip()
    elif k < 0.22 and len(name) > 5:
        i = r.randrange(2, len(name) - 1)
        if name[i].isalpha():
            name = name[:i] + name[i + 1:]
    c = r.random()
    if c < 0.18:
        name = name.lower()
    elif c < 0.34:
        name = name.title()
    return name


def _amount(cat, r):
    a, b = RANGE[cat]
    v = round(r.uniform(a, b), 2)
    if cat in ("Rent", "Insurance") and r.random() < 0.6:
        v = float(round(v / 50) * 50)
    return v


def _person(r):
    return r.choice(FIRST) + " " + r.choice(LAST)


def _store(m, r):
    return m + (" #" + str(r.randrange(100, 9999)) if r.random() < 0.4 else "") + (" " + r.choice(CITIES) if r.random() < 0.3 else "")


def _bank_expense(r):
    cat = r.choice(list(MERCHANTS))
    m = _fuzz(r.choice(MERCHANTS[cat]), r)
    word = r.choice(BANK_WORDS).format(md="%02d/%02d" % (r.randrange(1, 13), r.randrange(1, 29)))
    payee = (word + " " if word and cat not in ("Payroll", "Rent", "Taxes & Licenses") else ("ACH DEBIT " if r.random() < 0.5 else "")) + _store(m, r)
    memo = r.choice(["", "", "", "invoice " + str(r.randrange(1000, 99999)), "autopay", "WEB PMTS"]) if r.random() < 0.4 else ""
    if cat == "Payroll":
        memo = r.choice(["", "PAYROLL", "CO ID " + str(r.randrange(10**9, 10**10)), "TAX IMPOUND"])
    return payee, memo, -_amount(cat, r), cat


def _card_payment(r):
    card = r.choice(list(CARDS))
    w = r.choice(CARDS[card])
    payee = w + (" " + str(r.randrange(100000, 999999)) if r.random() < 0.4 else "")
    return payee, r.choice(["", "", "autopay", "web pmt"]), -round(r.uniform(180, 6200), 2), card


def _loan_payment(r):
    loan = r.choice(list(LOANS))
    return r.choice(LOANS[loan]), r.choice(["", "", "AUTO PMT", "loan " + str(r.randrange(1000, 9999))]), -round(LOAN_AMT[loan] + (0 if r.random() < 0.85 else r.choice([-0.01, 25.0, 100.0])), 2), loan


def _other_biz(r):
    biz = r.choice(SISTER_BIZ)
    out = r.random() < 0.55
    last = "%04d" % r.randrange(10000)
    k = r.randrange(5)
    if k == 0:
        payee = "ONLINE TRANSFER " + ("TO" if out else "FROM") + " CHK ..." + last
    elif k == 1:
        payee = "Zelle payment " + ("to " if out else "from ") + biz
    elif k == 2:
        payee = "TRANSFER " + ("TO" if out else "FROM") + " CHK ..." + last + " " + biz.upper()
    elif k == 3:
        payee = "ONLINE BANKING TRANSFER " + ("TO" if out else "FROM") + " " + biz.upper()
    else:
        payee = "INTERNAL TRANSFER " + ("DR" if out else "CR") + " " + biz
    memo = r.choice(["", "to " + biz if out else "from " + biz, "cover payroll " + biz, "move cash " + biz, biz])
    amt = float(r.choice([200, 250, 300, 500, 750, 1000, 1500, 2000, 2500, 3000, 5000]))
    if r.random() < 0.3:
        amt += round(r.uniform(1, 99), 2)
    return payee, memo, (-1 if out else 1) * round(amt, 2), OTHER_BIZ


def _savings(r):
    out = r.random() < 0.6
    last = "%04d" % r.randrange(10000)
    payee = r.choice(["ONLINE TRANSFER " + ("TO" if out else "FROM") + " SAV ..." + last, "TRANSFER " + ("TO" if out else "FROM") + " SAVINGS", "Online Transfer " + ("to" if out else "from") + " Savings ..." + last])
    return payee, r.choice(["", "", "reserve"]), (-1 if out else 1) * float(r.choice([100, 250, 500, 1000, 1500, 2000, 3000])), "Savings"


def _draw(r):
    k = r.randrange(6)
    last = "%04d" % r.randrange(10000)
    if k == 0:
        return "ONLINE TRANSFER TO CHK ..." + last, r.choice(["personal", "personal acct", "my personal", "owner"]), -float(r.choice([300, 500, 800, 1000, 1500, 2500, 4000])), "Owner's Draw"
    if k == 1:
        return "Zelle payment to " + _person(r), r.choice(["owner draw", "personal", "owner"]), -float(r.choice([200, 400, 600, 1000, 1200])), "Owner's Draw"
    if k == 2:
        return r.choice(["ATM WITHDRAWAL", "CASH WITHDRAWAL", "ATM CASH WITHDRAWAL " + r.choice(CITIES)]), "", -float(r.choice([40, 60, 100, 200, 300, 400, 500])), "Owner's Draw"
    if k == 3:
        return "On-Us Check %d" % r.randrange(1001, 1999), r.choice(["owner", "owner draw", "cash to owner", "personal"]), -float(r.choice([500, 1000, 1500, 2000, 3000])), "Owner's Draw"
    if k == 4:
        return "TRANSFER TO PERSONAL ACCT ..." + last, "", -float(r.choice([250, 500, 1000, 2000])), "Owner's Draw"
    return "ACH DEBIT PERSONAL " + r.choice(["MORTGAGE", "AUTO LOAN", "CREDIT CARD"]) + " " + r.choice(["PMT", "AUTOPAY"]), "personal " + r.choice(["home", "car", "card"]), -round(r.uniform(250, 3200), 2), "Owner's Draw"


def _fee(r):
    k = r.randrange(9)
    if k == 0:
        return r.choice(["MONTHLY SERVICE FEE", "MONTHLY MAINTENANCE FEE", "Monthly Account Fee"]), "", -float(r.choice([12, 15, 25, 30, 35, 45])), "Bank & Card Fees"
    if k == 1:
        return r.choice(["NSF RETURNED ITEM FEE", "RETURNED ITEM FEE", "NSF FEE", "Returned Item Chargeback Fee"]), r.choice(["", "check " + str(r.randrange(1001, 1999)), "item returned"]), -float(r.choice([30, 34, 35, 36, 38])), "Bank & Card Fees"
    if k == 2:
        return r.choice(["OVERDRAFT FEE", "OVERDRAFT ITEM FEE", "OD FEE EXTENDED"]), "", -float(r.choice([30, 34, 35, 36])), "Bank & Card Fees"
    if k == 3:
        return r.choice(["WIRE FEE", "WIRE TRANSFER FEE", "INCOMING WIRE FEE"]), "", -float(r.choice([10, 15, 20, 25, 30])), "Bank & Card Fees"
    if k == 4:
        return "Miscellaneous Charge", r.choice(["ANALYSIS SERVICE CHARGE", "SERVICE CHARGE", "ACCT ANALYSIS FEE", "STOP PAYMENT FEE"]), -round(r.uniform(5, 45), 2), "Bank & Card Fees"
    if k == 5:
        return r.choice(["MERCHANT SERVICES FEE", "MERCH BNKCD DISCOUNT FEE", "CARD PROCESSING FEES", "VALOR PAYTECH FEES"]), r.choice(["", "monthly"]), -round(r.uniform(40, 650), 2), "Bank & Card Fees"
    if k == 6:
        return r.choice(["ATM FEE", "FOREIGN ATM FEE", "NON-NETWORK ATM FEE"]), "", -float(r.choice([2.5, 3, 3.5, 4, 5])), "Bank & Card Fees"
    if k == 7:
        return r.choice(["Check Order Fee", "ORDER CHECKS FEE", "DEPOSITED ITEM RETURNED FEE"]), "", -float(r.choice([14, 18, 22, 30])), "Bank & Card Fees"
    return r.choice(["Paper Statement Fee", "ACCOUNT ANALYSIS FEE"]), "", -float(r.choice([3, 5, 8, 12])), "Bank & Card Fees"


def _check(r):
    who = r.choice(list(CHECK_MEMO))
    cat = CHECK_MEMO[who]
    if r.random() < 0.15:   # a person paid for labor
        who, cat = _person(r), "Contractors"
    no = r.randrange(1001, 4999)
    payee = r.choice(["On-Us Check %d" % no, "CHECK #%d" % no, "Check %d" % no, "CHECK PAID %d" % no])
    lo, hi = RANGE.get(cat, (100, 2000))
    amt = round(r.uniform(lo, hi), 2)
    if cat in ("Rent", "Insurance"):
        amt = float(round(amt / 50) * 50)
    return payee, r.choice([who, "to " + who, "for " + who + " inv " + str(r.randrange(100, 999)), who.upper()]), -amt, cat


def _deposit(r):
    k = r.randrange(6)
    if k <= 1:
        payee = r.choice(PROCESSORS) + (" " + str(r.randrange(100000, 999999)) if r.random() < 0.5 else "")
        return payee, r.choice(["", "", "batch " + str(r.randrange(100, 999)), "ID " + str(r.randrange(10**8, 10**9))]), round(r.uniform(150, 6800), 2), DEPOSITS
    if k == 2:
        return r.choice(["DEPOSIT", "Deposit", "BRANCH DEPOSIT", "MOBILE DEPOSIT", "ATM DEPOSIT", "REMOTE ONLINE DEPOSIT #" + str(r.randrange(1, 9))]), r.choice(["", "", "cash", "checks"]), round(r.uniform(60, 4200), 2), DEPOSITS
    if k == 3:
        return "Zelle payment from " + _person(r), r.choice(["", "room", "stay", "deposit"]), round(r.uniform(40, 800), 2), DEPOSITS
    if k == 4:
        return r.choice(["INCOMING WIRE", "WIRE TRANSFER IN"]) + " " + r.choice(["COMPANY PAYMENT", "ACME ROOF CREW", "CEDAR ELECTRIC INC", "PIONEER DRILLING CO"]), "", round(r.uniform(900, 9000), 2), DEPOSITS
    return r.choice(["ACH CREDIT", "ACH CREDIT CORP PAYMENT", "PREAUTHORIZED CREDIT"]) + " " + r.choice(["EASTWOOD STAFFING", "NORTHLINE TRUCKING", "REDWOOD BUILDERS", "SUMMIT CRANE CO"]), r.choice(["", "room block", "weekly rooms"]), round(r.uniform(500, 6000), 2), DEPOSITS


def _reversal(r):   # owner's rule: a reversal cancels the payment it reverses, so it goes to THAT payment's category (a returned payroll ACH -> Payroll)
    k = r.randrange(3)
    if k == 0:   # a payroll or vendor ACH that came back
        p0, m0, a0, c = _bank_expense(r)
    elif k == 1:   # a card payment that came back
        p0, m0, a0, c = _card_payment(r)
    else:
        p0, m0, a0, c = _loan_payment(r)
    word = r.choice(["EFT Debit Reversal", "EFT DEBIT REVERSAL", "ACH RETURN CREDIT", "RETURNED ITEM CREDIT"])
    return word, (p0 + (" " + m0 if m0 else "")).strip()[:60], round(abs(a0), 2), c


def _card_charge(r):
    cat = r.choice(list(MERCHANTS))
    if cat in ("Payroll", "Rent", "Taxes & Licenses", "Insurance"):
        cat = "Hotel Supplies"
    m = _fuzz(r.choice(MERCHANTS[cat]), r)
    word = r.choice(["", "", "", "SQ *", "TST* ", "PAYPAL *", "AMZN MKTP "]) if cat in ("Meals", "Hotel Supplies", "Office Supplies") else ""
    return word + _store(m, r), "", -_amount(cat, r), cat


def _card_credit(r):
    cat = r.choice(["Hotel Supplies", "Repairs & Maintenance", "Office Supplies"])
    m = r.choice(MERCHANTS[cat])
    return r.choice(["REFUND ", "RETURN ", "CREDIT "]) + m, "", round(r.uniform(8, 300), 2), "Refunds & Credits"


def _card_fee(r):
    k = r.randrange(3)
    if k == 0:
        return r.choice(["PURCHASE INTEREST CHARGE", "INTEREST CHARGED ON PURCHASES", "INTEREST CHARGE ON PURCHASES"]), "", -round(r.uniform(8, 420), 2), "Interest Paid"
    if k == 1:
        return r.choice(["ANNUAL MEMBERSHIP FEE", "ANNUAL FEE", "LATE FEE", "LATE PAYMENT FEE", "FOREIGN TRANSACTION FEE"]), "", -float(r.choice([25, 39, 95, 99, 139, 250, 1.5, 4.2, 12.75])), "Bank & Card Fees"
    return r.choice(["CASH ADVANCE FEE", "RETURNED PAYMENT FEE"]), "", -float(r.choice([10, 25, 29, 39])), "Bank & Card Fees"


def _loan_side(r):
    loan = r.choice(list(LOANS))
    if r.random() < 0.6:
        return "PAYMENT RECEIVED THANK YOU", r.choice(["", "from checking"]), LOAN_AMT[loan], "Business Checking", loan
    return "INTEREST CHARGE", "", -round(r.uniform(150, 900), 2), "Interest Paid", loan


def _row(kind, r):
    """-> (payee, memo, amount, category, account, accountKind, bankDeposit)"""
    bank = "Business Checking"
    if kind == "expense":
        p, m, a, c = _bank_expense(r)
    elif kind == "card_payment":
        p, m, a, c = _card_payment(r)
    elif kind == "loan_payment":
        p, m, a, c = _loan_payment(r)
    elif kind == "other_biz":
        p, m, a, c = _other_biz(r)
    elif kind == "savings":
        p, m, a, c = _savings(r)
    elif kind == "draw":
        p, m, a, c = _draw(r)
    elif kind == "fee":
        p, m, a, c = _fee(r)
    elif kind == "check":
        p, m, a, c = _check(r)
    elif kind == "deposit":
        p, m, a, c = _deposit(r)
    elif kind == "reversal":
        p, m, a, c = _reversal(r)
    elif kind == "card_charge":
        p, m, a, c = _card_charge(r)
        return p, m, a, c, r.choice(["Amex Card", "Chase Card", "Citi Card", "Capital One Card", "Visa Card"]), "credit card", False
    elif kind == "card_credit":
        p, m, a, c = _card_credit(r)
        return p, m, a, c, r.choice(["Amex Card", "Chase Card", "Visa Card"]), "credit card", False
    elif kind == "card_fee":
        p, m, a, c = _card_fee(r)
        return p, m, a, c, r.choice(["Amex Card", "Chase Card", "Citi Card", "Capital One Card"]), "credit card", False
    elif kind == "card_pay_in":   # the same card payment seen on the card: money in, from the checking account
        card = r.choice(list(CARDS))
        return r.choice(["PAYMENT THANK YOU", "ONLINE PAYMENT - THANK YOU", "AUTOPAY PAYMENT RECEIVED", "ELECTRONIC PAYMENT RECEIVED"]), r.choice(["", "from checking"]), round(r.uniform(180, 6200), 2), bank, card, "credit card", False
    else:  # loan_side
        p, m, a, c, loan = _loan_side(r)
        return p, m, a, c, loan, "loan", False
    if kind == "deposit":
        return p, m, round(a, 2), c, bank, "bank", True
    if kind == "reversal":   # money in, but not a deposit: it cancels the earlier payment
        return p, m, round(a, 2), c, bank, "bank", False
    if kind in ("other_biz", "savings") and a > 0:
        return p, m, round(a, 2), c, bank, "bank", True
    return p, m, round(a, 2), c, bank, "bank", False


def generate(n, salt="l"):
    """-> (pairs, categories). pairs look like what the Ledger Desk button sends to the AI PC."""
    r = rng("ledger:" + salt)
    cats = [{"name": a, "type": b} for a, b in CATEGORIES]
    pairs = []
    kinds = list(KINDS)
    weights = [KINDS[k] for k in kinds]
    for i in range(n):
        kind = r.choices(kinds, weights=weights)[0]
        payee, memo, amt, cat, account, akind, dep = _row(kind, r)
        pairs.append({"company": "Practice Motel LLC", "date": "2026-%02d-%02d" % (r.randrange(1, 13), r.randrange(1, 29)), "payee": payee, "memo": memo, "amount": round(amt, 2), "account": account,
                      "accountKind": akind, "bankDeposit": bool(dep), "category": cat})
    return pairs, cats
