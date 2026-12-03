"""Made-up bookkeeping for the practice run (--dry-run) and the tests ONLY.

The real "Bookkeeping" skill learns from the owner's own categorized transactions (sent to this PC by the Ledger Desk button "Teach my AI PC from these books").
This file invents a small imaginary motel business so the whole pipeline can be tried without anyone's real books. It is never used for the real training.
"""
from common import rng

CATEGORIES = [("Hotel Supplies", "expense"), ("Utilities", "expense"), ("Payroll", "expense"), ("Rent", "expense"), ("Repairs & Maintenance", "expense"), ("Insurance", "expense"),
              ("Advertising", "expense"), ("Office Supplies", "expense"), ("Meals", "expense"), ("Fuel", "expense"), ("Software & Subscriptions", "expense"), ("Bank Fees", "expense"),
              ("Taxes & Licenses", "expense"), ("Laundry & Linen", "expense"), ("Internet & Phone", "expense"), ("Room Revenue", "income"), ("Other Income", "income"), ("Owner Draw", "equity"),
              ("Visa Card", "credit card"), ("Savings", "bank account")]
MERCHANTS = {
    "Hotel Supplies": ["SAMS CLUB", "COSTCO WHSE", "WALMART SUPERCENTER", "ULINE", "AMAZON MKTPLACE"], "Utilities": ["DUKE ENERGY", "CITY WATER DEPT", "ATMOS GAS", "WASTE MGMT"],
    "Payroll": ["GUSTO PAYROLL", "ADP PAYROLL FEES"], "Rent": ["RIVERBEND PROPERTIES RENT"], "Repairs & Maintenance": ["HOME DEPOT", "LOWES", "ACE HARDWARE", "ABC PLUMBING"],
    "Insurance": ["STATE FARM INS", "HARTFORD PREMIUM"], "Advertising": ["GOOGLE ADS", "FACEBK ADS", "YELP ADVERTISING"], "Office Supplies": ["STAPLES", "OFFICE DEPOT"],
    "Meals": ["PANERA BREAD", "CHICK-FIL-A", "SUBWAY"], "Fuel": ["SHELL OIL", "SPEEDWAY", "KROGER FUEL"], "Software & Subscriptions": ["QUICKBOOKS ONLINE", "ZOOM.US", "MICROSOFT 365"],
    "Bank Fees": ["MONTHLY SERVICE FEE", "WIRE FEE", "OVERDRAFT FEE"], "Taxes & Licenses": ["STATE DEPT OF REVENUE", "COUNTY CLERK LICENSE"], "Laundry & Linen": ["CINTAS LINEN", "ALSCO UNIFORM"],
    "Internet & Phone": ["SPECTRUM", "AT&T WIRELESS", "VERIZON WIRELESS"], "Room Revenue": ["BOOKING.COM PAYOUT", "EXPEDIA PAYOUT", "DEPOSIT CARD SETTLEMENT"], "Other Income": ["VENDING COMMISSION"],
    "Owner Draw": ["OWNER TRANSFER"], "Visa Card": ["PAYMENT TO VISA CARD"], "Savings": ["TRANSFER TO SAVINGS"],
}


def generate(n, salt="l"):
    """-> (pairs, categories). pairs look like what the Ledger Desk button sends to the AI PC."""
    r = rng("ledger:" + salt)
    cats = [{"name": a, "type": b} for a, b in CATEGORIES]
    pairs = []
    names = list(MERCHANTS)
    for i in range(n):
        cat = r.choice(names)
        m = r.choice(MERCHANTS[cat])
        payee = m + (" #" + str(r.randrange(100, 9999)) if r.random() < 0.4 else "") + (" " + r.choice(["SPRINGFIELD", "KY", "OH", "TN"]) if r.random() < 0.3 else "")
        income = [c for c in CATEGORIES if c[0] == cat][0][1] == "income"
        amt = round(r.uniform(15, 900), 2) * (1 if income else -1)
        pairs.append({"company": "Practice Motel LLC", "date": "2026-%02d-%02d" % (r.randrange(1, 12), r.randrange(1, 28)), "payee": payee, "memo": "", "amount": amt, "account": "Checking",
                      "accountKind": "bank", "bankDeposit": bool(income), "category": cat})
    return pairs, cats
