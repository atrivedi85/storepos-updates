"""Tests that need no AI library: scoring, the second privacy check, prompts vs the website's code, the data maker.
Run:  python3 -m unittest discover -s ai-train/tests -v      (from the repo root)
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
AI = os.path.dirname(HERE)
REPO = os.path.dirname(AI)
sys.path.insert(0, AI)
TMP = tempfile.mkdtemp(prefix="aitrain-test-")
os.environ["AITRAIN_DATA"] = os.path.join(TMP, "data")
os.environ["AITRAIN_OUT"] = os.path.join(TMP, "out")
import common, prompts, privacy, scoring, make_data, synth_id, synth_hotel, evaluate  # noqa: E402

SNAP = common.read_json(os.path.join(AI, "hotel_prompt.json"))
JS = open(os.path.join(REPO, "ledger", "ai-pc", "ledger-desk-ai.js"), encoding="utf-8").read()
HAVE_NODE = shutil.which("node") is not None


class Scoring(unittest.TestCase):
    def test_ledger_exact_category(self):
        gold = [{"id": "t1", "category": "Utilities"}, {"id": "t2", "category": "Rent"}, {"id": "t3", "category": "Fuel"}]
        got = {"results": [{"id": "t1", "category": "utilities"}, {"id": "t2", "category": "Meals"}]}
        self.assertEqual(scoring.score_ledger(gold, got), (1, 3))       # case does not matter; a missing answer is wrong
        self.assertEqual(scoring.score_ledger(gold, None), (0, 3))

    def test_hotel_tool_and_params(self):
        t, p = scoring.parse_ask(json.dumps({"answer": json.dumps({"tool": "find_stays", "params": {"room": "155", "from": "2026-12-01", "to": "2026-12-31"}})}))
        self.assertEqual(t, "find_stays")
        self.assertTrue(scoring.score_hotel("find_stays", {"room": "155", "from": "2026-12-01", "to": "2026-12-31"}, t, p)["exact"])
        self.assertFalse(scoring.score_hotel("find_stays", {"room": "156", "from": "2026-12-01", "to": "2026-12-31"}, t, p)["exact"])
        self.assertTrue(scoring.score_hotel("find_stays", {"room": "156", "from": "2026-12-01", "to": "2026-12-31"}, t, p)["tool"])
        # defaults and 'to = from' do not count as differences; a wrong tool fails both
        self.assertTrue(scoring.score_hotel("day_list", {"kind": "arrivals", "date": "2026-12-02"}, "day_list", {"kind": "Arrivals", "date": "2026-12-02"})["exact"])
        self.assertTrue(scoring.score_hotel("balances", {}, "balances", {"scope": "in_house"})["exact"])
        self.assertTrue(scoring.score_hotel("find_stays", {"from": "2026-12-02", "room": "1"}, "find_stays", {"from": "2026-12-02", "to": "2026-12-02", "room": "1"})["exact"])
        self.assertEqual(scoring.score_hotel("none", {}, "find_stays", {}), {"tool": False, "exact": False})
        self.assertEqual(scoring.parse_ask("garbage"), ("", {}))
        self.assertEqual(scoring.parse_ask('{"answer":"Sure! {\\"tool\\":\\"none\\"} ok"}')[0], "none")

    def test_id_fields_scored_separately(self):
        gold = {"first": "Ada", "last": "Tester", "dob": "1990-01-02", "expires": "2030-05-06", "idNumber": "K12-345-678", "address1": "12 Maple St", "city": "Springfield", "zip": "40000", "state": "KY"}
        good = {"title": "Kentucky Driver License", "summary": "x", "fields": [{"label": "Last Name", "value": "TESTER"}, {"label": "First Name", "value": "ADA B"}, {"label": "Address", "value": "12 MAPLE ST, SPRINGFIELD, KY 40000"},
                {"label": "Date of Birth", "value": "01/02/1990"}, {"label": "Issue Date", "value": "05/06/2024"}, {"label": "Expiration Date", "value": "05/06/2030"}, {"label": "License Number", "value": "K12-345-678"}]}
        self.assertEqual(scoring.score_id(gold, good), {k: True for k in scoring.ID_FIELDS})
        bad = json.loads(json.dumps(good))
        bad["fields"][5]["label"] = "Issue Date"          # the issue date taken as expiry would leave the expiry empty
        bad["fields"][6]["value"] = "K12-345-679"
        r = scoring.score_id(gold, bad)
        self.assertFalse(r["expires"] and r["idNumber"])
        self.assertTrue(r["name"] and r["dob"] and r["address"] and r["state"])
        self.assertEqual(scoring.score_id(gold, None), {"name": False, "dob": False, "address": False, "idNumber": False, "expires": False, "state": False})

    def test_switch_rule(self):
        self.assertEqual(evaluate.decide(81, 90, 100, "ledger"), (True, "using the new one"))
        self.assertFalse(evaluate.decide(81, 82.9, 100, "ledger")[0])          # not 2 points better
        self.assertTrue(evaluate.decide(81, 83.0, 100, "ledger")[0])           # exactly 2 points is enough
        self.assertFalse(evaluate.decide(90, 80, 100, "ledger")[0])
        self.assertFalse(evaluate.decide(50, 99, 12, "ledger")[0])              # too few exam questions
        self.assertFalse(evaluate.decide(50, 99, 100, "ledger", same_model=True)[0])
        line = evaluate.plain_line("Bookkeeping", {"old": {"score": 81}, "new": {"score": 90}, "reason": "using the new one"})
        self.assertEqual(line, "Bookkeeping: old 81% right, new 90% right → using the new one")


class Privacy(unittest.TestCase):
    def test_remask_and_vocab(self):
        self.assertEqual(privacy.remask("call 502-555-0142 or a.b@x.com about 10234"), "call [#] or [email] about [#]")
        self.assertEqual(privacy.remask("room 155"), "room 155")
        v = set(SNAP["vocab"])
        self.assertTrue(privacy.everyday("Who was in room 155 in December?", v))
        self.assertFalse(privacy.everyday("is Zorblatt on the list", v))
        self.assertFalse(privacy.everyday("stays for Thornberry", v))

    def test_clean_rows_drops_anything_with_a_name(self):
        rows = [{"q": "ready rooms", "tool": "housekeeping", "params": {"kind": "ready"}, "today": "2026-12-02"},
                {"q": "stays for Gwendolyn Thornberry", "tool": "find_stays", "params": {}},
                {"q": "stays for the guest", "tool": "find_stays", "params": {"guest": "Gwen"}},
                {"q": "balances 5025550142", "tool": "balances", "params": {}},
                {"q": "run it", "tool": "not_a_tool", "params": {}},
                {"q": "dirty rooms", "tool": "housekeeping", "params": {"kind": "[given]"}}]
        kept, dropped = privacy.clean_rows(rows, SNAP["vocab"], set(SNAP["tools"]))
        self.assertEqual([k["q"] for k in kept], ["ready rooms", "balances [#]"])
        self.assertEqual(dropped, 4)
        self.assertNotIn("5025550142", json.dumps(kept))


class PromptsMatchWebsite(unittest.TestCase):
    def test_fixed_text_is_in_ledger_desk_ai_js(self):
        pieces = [prompts.CAT_SYS_1, prompts.CAT_SYS_2, prompts.CAT_USER_CATS, prompts.CAT_USER_EX, prompts.CAT_USER_NOTES, prompts.CAT_USER_TXNS, prompts.CAT_USER_END,
                  prompts.ASK_SYS_1, prompts.ASK_SYS_2, prompts.ASK_DATA, prompts.SCAN_RULES, prompts.SCAN_EXTRACT, prompts.SCAN_HINT]
        for p in pieces:
            for seg in [x for x in p.split("\n") if len(x) > 3]:
                self.assertIn(seg.replace("\n", ""), JS, "prompt text changed in ledger-desk-ai.js, copy it to ai-train/prompts.py: " + seg[:60])
        self.assertIn("THE OWNER'S BANK RULES (payee text → category):", JS)

    def test_hotel_snapshot_is_current(self):
        if not HAVE_NODE:
            self.skipTest("node not installed")
        r = subprocess.run(["node", "--no-warnings", "--import", "./cloud/test/hooks.mjs", "ai-train/tools/dump_hotel_prompt.mjs", "--check"], cwd=REPO, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_hotel_question_length_fits_the_ai_pc_limit(self):
        q, ctx = prompts.hotel_question(SNAP, "boss", "x" * 300, "2026-12-03")
        self.assertLess(len(q), 1000)       # aiAsk cuts a question at 1000 characters
        self.assertLess(len(ctx), 12000)    # and the website cuts the context at 12000 (cloud/src/pos.js hotel-ai, was 6000 until Dec 9)

    def test_map_id_matches_the_websites_mapId(self):
        if not HAVE_NODE:
            self.skipTest("node not installed")
        import random
        r = random.Random(5)
        readings = []
        for i in range(40):
            _jpg, lab = synth_id.make_id(random.Random(i))
            fields = [{"label": l, "value": v} for l, v in lab["fields"]]
            readings.append({"title": lab["title"], "summary": lab["summary"], "fields": fields})
        readings += [{"title": "ID", "summary": "", "fields": [{"label": "Name", "value": "SMITH, JOHN Q"}, {"label": "DOB", "value": "1/2/85"}, {"label": "Exp", "value": "12/31/2029"}, {"label": "DLN", "value": "A123-456"}, {"label": "Address", "value": "5 OAK RD\nBOISE, ID 83702"}, {"label": "Sex", "value": "M"}]},
                     {"title": "Passport", "summary": "passport", "fields": [{"label": "Surname", "value": "DOE"}, {"label": "Given Names", "value": "JANE"}, {"label": "Date of birth", "value": "1980-02-03"}, {"label": "Passport No", "value": "X1234567"}]}, {}, {"fields": "x"}]
        p = subprocess.run(["node", "--no-warnings", "--import", "./cloud/test/hooks.mjs", "ai-train/tools/map_id_js.mjs"], cwd=REPO, input=json.dumps(readings), capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        js = json.loads(p.stdout)
        for i, (rd, want) in enumerate(zip(readings, js)):
            self.assertEqual(scoring.map_id(rd), want, f"reading {i}")


class MakeData(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = os.path.join(TMP, "dry")
        make_data.main(["--dry-run", "--out", cls.root])

    def rows(self, skill, name):
        return common.read_jsonl(os.path.join(self.root, skill, name + ".jsonl"))

    def test_all_three_skills_with_an_exam_share(self):
        for s in common.SKILLS:
            tr, ev = self.rows(s, "train"), self.rows(s, "eval")
            self.assertTrue(tr and ev, s)
            for r in tr + ev:
                self.assertEqual(r["messages"][-1]["role"], "assistant")
                json.loads(r["messages"][-1]["content"])       # every right answer is valid JSON
        tr, ev = self.rows("hotel", "train"), self.rows("hotel", "eval")
        self.assertAlmostEqual(len(ev) / (len(tr) + len(ev)), 0.15, delta=0.05)

    def test_hotel_questions_use_the_websites_words_and_answers_parse(self):
        for r in self.rows("hotel", "train")[:20]:
            self.assertIn("A hotel employee asked:", r["messages"][1]["content"])
            self.assertIn("TOOLS:", r["messages"][0]["content"])
            tool, params = scoring.parse_ask(r["messages"][-1]["content"])
            self.assertEqual(tool, r["meta"]["tool"])
            self.assertTrue(scoring.score_hotel(r["meta"]["tool"], r["meta"]["params"], tool, params)["exact"])

    def test_id_answers_score_perfectly_through_the_website_mapping_and_pictures_are_jpegs(self):
        for r in self.rows("id", "train") + self.rows("id", "eval"):
            ans = json.loads(r["messages"][-1]["content"])
            self.assertEqual(set(ans), {"title", "summary", "review", "fields"})
            self.assertTrue(all(v for v in scoring.score_id(r["meta"]["gold"], ans).values()), r["meta"])
            data = open(os.path.join(self.root, "id", r["messages"][0]["images"][0]), "rb").read()
            self.assertTrue(data.startswith(b"\xff\xd8"))
            import base64
            self.assertTrue(base64.b64encode(data).decode().startswith("/9j/"))     # what the website requires
            self.assertLess(len(data) * 4 // 3, 1_500_000)

    def test_ledger_examples_never_contain_the_transactions_being_asked(self):
        for r in self.rows("ledger", "train"):
            user = r["messages"][1]["content"]
            ex = user.split("HOW THIS BUSINESS CATEGORIZED PAST PAYEES:\n")[1].split("\n\n")[0]
            txns = json.loads(user.split("TRANSACTIONS TO CATEGORIZE (JSON):\n")[1].split("\n\nAnswer with")[0])
            ids = {t["payee"] for t in txns}
            lines = {l.rsplit(" (money", 1)[0] for l in ex.split("\n")}
            self.assertFalse(ids & lines or False and ids)

    def test_real_data_is_never_read_in_a_dry_run(self):
        os.makedirs(common.PRIVATE, exist_ok=True)
        with open(os.path.join(common.PRIVATE, "ledger-pairs.jsonl"), "w") as f:
            f.write(json.dumps({"payee": "SECRET-REAL-PAYEE", "category": "X", "amount": -1}) + "\n")
        out = os.path.join(TMP, "dry2")
        make_data.main(["--dry-run", "--out", out, "--skills", "ledger"])
        blob = open(os.path.join(out, "ledger", "train.jsonl"), encoding="utf-8").read()
        self.assertNotIn("SECRET-REAL-PAYEE", blob)

    def test_real_ledger_data_builds_and_too_little_is_skipped(self):
        pairs = [{"company": "Co", "payee": f"VENDOR {i % 20} #{i}", "memo": "", "amount": -10.0 - i, "accountKind": "bank", "category": ["Rent", "Fuel", "Meals"][i % 3]} for i in range(300)]
        tr, ev = make_data.build_ledger(pairs, {"Co": [{"name": "Rent", "type": "expense"}, {"name": "Fuel", "type": "expense"}, {"name": "Meals", "type": "expense"}]}, common.rng("t"), 20)
        self.assertEqual(len(tr), 20)
        self.assertTrue(ev)
        self.assertEqual(make_data.build_ledger([], {}, common.rng("t"), 5), ([], []))

    def test_synthetic_hotel_dates_follow_the_websites_rules(self):
        import datetime
        today = datetime.date(2026, 12, 3)
        import random
        r = random.Random(1)
        for _ in range(200):
            w, a, b = synth_hotel.range_phrase(today, r)
            self.assertLessEqual(a, b)
        self.assertEqual(synth_hotel.nearest(today, 12, 15), datetime.date(2026, 12, 15))
        self.assertEqual(synth_hotel.nearest(datetime.date(2027, 2, 1), 12, 15), datetime.date(2026, 12, 15))


class RepoSafety(unittest.TestCase):
    def test_private_folders_are_git_ignored(self):
        if not shutil.which("git"):
            self.skipTest("git not installed")
        for p in ("ai-train/data/private/ledger-pairs.jsonl", "ai-train/out/report.json", "ai-train/.venv/x", "ai-train/data/id/images/a.jpg", "ai-train/train.log"):
            r = subprocess.run(["git", "check-ignore", "-q", p], cwd=REPO)
            self.assertEqual(r.returncode, 0, p + " is not ignored")

    def test_no_key_or_secret_in_the_folder(self):
        for root, _d, files in os.walk(AI):
            if any(x in root for x in ("__pycache__", ".venv", os.sep + "data", os.sep + "out")):
                continue
            for f in files:
                if f.endswith((".py", ".cmd", ".md", ".json", ".mjs")):
                    with open(os.path.join(root, f), encoding="utf-8", errors="replace") as fh:
                        t = fh.read()
                    self.assertIsNone(re.search(r"[a-f0-9]{64}", t), f)
                    self.assertNotIn("BEGIN " + "PRIVATE KEY", t)


if __name__ == "__main__":
    unittest.main()


class GuestReplies(unittest.TestCase):
    """D. Guest replies (Dec 9): the prompt matches the AI PC program, the second privacy check, the exam rules."""

    def test_prompt_matches_ledger_desk_ai_js(self):
        for seg in [x for x in prompts.REPLY_SYS.split("\n") if len(x) > 3]:
            self.assertIn(seg, JS, "reply prompt changed in ledger-desk-ai.js, copy it to ai-train/prompts.py: " + seg[:60])
        self.assertIn("'HOTEL FACTS:\\n'", JS)
        self.assertIn("'\\n\\nCONVERSATION (oldest first):\\n'", JS)
        self.assertIn("\"\\n\\nWrite the front desk's next reply.\"", JS)
        site = open(os.path.join(REPO, "cloud", "src", "hotel-reply.js"), encoding="utf-8").read()
        self.assertIn("'Front desk: ' : 'Guest: '", site)

    def test_clean_replies_drops_names_links_and_placeholders(self):
        vocab = SNAP["vocab"]
        rows = [
            {"facts": "Check-in from: 3:00 PM\nHotel phone: 502-555-0142", "convo": [{"who": "guest", "text": "What time is checkout?"}], "reply": "Checkout is at 11:00 AM."},
            {"facts": "", "convo": [{"who": "guest", "text": "Hi, this is from Maria Gonzalez in room 12"}], "reply": "Thank you!"},
            {"facts": "", "convo": [{"who": "guest", "text": "Can I get towels?"}], "reply": "Sure [name], we will bring them."},
            {"facts": "", "convo": [{"who": "guest", "text": "see www.example.com"}], "reply": "Ok."},
            {"facts": "", "convo": [{"who": "guest", "text": "call me 5025550142"}], "reply": "We will call you."},
            {"facts": "", "convo": [{"who": "guest", "text": "Thanks"}], "reply": "Thank you for staying at Birchwood Lodge."},
            {"facts": "", "convo": [{"who": "desk", "text": "Welcome!"}], "reply": "Hi"},
            "junk",
        ]
        kept, dropped = privacy.clean_replies(rows, vocab)
        self.assertEqual(len(kept), 2)
        self.assertEqual(dropped, 6)
        self.assertEqual(kept[0]["facts"], "Check-in from: 3:00 PM", "the line with a phone number is left out")
        self.assertEqual(kept[1]["convo"][0]["text"], "call me [#]")
        self.assertNotIn("Maria", json.dumps(kept))

    def test_exam_rules(self):
        meta = {"must": ["11:00 AM"], "any": [["thank", "welcome"]], "never": [], "source": "synthetic"}
        self.assertEqual(scoring.score_reply(meta, json.dumps({"reply": "Checkout is at 11:00 AM. Thank you!"}))[0], 1)
        self.assertEqual(scoring.score_reply(meta, json.dumps({"reply": "Checkout is at noon. Thank you!"}))[0], 0)
        self.assertEqual(scoring.score_reply(meta, json.dumps({"reply": "Checkout is at 11:00 AM, and we will refund you a free night. Thank you"}))[0], 0)
        self.assertEqual(scoring.score_reply(meta, ""), (0, "empty"))
        real = {"source": "real", "gold": "Yes, dogs are welcome for a small fee."}
        self.assertEqual(scoring.score_reply(real, json.dumps({"reply": "Dogs are welcome, there is a small fee."}))[0], 1)
        self.assertEqual(scoring.score_reply(real, json.dumps({"reply": "Our pool opens at 9."}))[0], 0)

    def test_made_up_answers_pass_their_own_exam(self):
        import synth_reply
        for it in synth_reply.generate(200, "t"):
            ex = make_data.reply_example(it)
            self.assertEqual(scoring.score_reply(ex["meta"], ex["messages"][-1]["content"])[0], 1, it)
            self.assertEqual(ex["messages"][0]["content"], prompts.REPLY_SYS)


class TalkPractice(unittest.TestCase):
    """Dec 20 2026: the jobs said the way people talk ("101 just handed me sixty bucks", "housekeeping finished 105 and 106")."""
    def test_talk_answers_match_the_sentence(self):
        rows = synth_hotel.generate(3000, SNAP)
        acts = [x for x in rows if x["tool"] == "do_action"]
        self.assertGreater(len(acts), 900)
        self.assertTrue(any("bucks" in x["q"].lower() or "handed me" in x["q"].lower() for x in acts))
        words = {"cash": "cash", "visa": "visa", "mastercard": "mastercard", "amex": "amex", "discover": "discover"}
        for x in acts:
            p = x["params"]
            if p["action"] == "take_payment" and p.get("method"):
                self.assertIn(words[p["method"]], x["q"].lower(), x)
            if p["action"] == "move":
                self.assertTrue(p.get("room") and p.get("to") and p["room"] != p["to"], x)
            if p["action"] == "room_status":
                self.assertIn(p["cond"], ("clean", "dirty", "ready"), x)
                for no in p["rooms"][1:]:
                    self.assertIn(no, x["q"], x)


class WiderPractice(unittest.TestCase):
    """Dec 20 2026: the made-up bank lines and hotel questions were widened. These checks keep them honest."""
    DENY = ["ASHIRVAD", "JAGS", "RAJU", "TRIVEDI", "EVANSVILLE", "ONE LIFE"]

    def test_ledger_categories_exist_and_house_rules_hold(self):
        import synth_ledger
        pairs, cats = synth_ledger.generate(4000)
        names = {c["name"] for c in cats}
        self.assertEqual({p["category"] for p in pairs} - names, set())
        rev = [p for p in pairs if re.search(r"REVERSAL|RETURN CREDIT|RETURNED ITEM CREDIT", p["payee"], re.I)]
        self.assertTrue(rev)
        for p in rev:   # owner's rule: a reversal cancels the payment it reverses -> same category, money in, not a deposit
            self.assertGreater(p["amount"], 0); self.assertFalse(p["bankDeposit"]); self.assertNotIn(p["category"], ("Bank Deposits (not income)", "Refunds & Credits"))
        for p in [p for p in pairs if p not in rev]:
            if p["bankDeposit"]:
                self.assertIn(p["category"], ("Bank Deposits (not income)", "Savings", "Transfers with My Other Businesses"), p)
            if "Card" in p["category"] and p["accountKind"] == "bank":
                self.assertLess(p["amount"], 0)
            if p["category"] in ("Owner's Draw", "Bank & Card Fees", "Payroll"):
                self.assertLess(p["amount"], 0)
        seen = {p["category"] for p in pairs}
        for need in ("Bank Deposits (not income)", "Transfers with My Other Businesses", "Owner's Draw", "Bank & Card Fees", "Payroll", "Amex Card", "Equipment Loan"):
            self.assertIn(need, seen)
        self.assertGreater(len({p["payee"] for p in pairs}), 400)

    def test_ledger_is_deterministic_and_has_no_real_names(self):
        import synth_ledger
        a, _ = synth_ledger.generate(500)
        b, _ = synth_ledger.generate(500)
        self.assertEqual(a, b)
        blob = json.dumps(synth_ledger.generate(3000)[0]).upper() + open(os.path.join(AI, "synth_ledger.py"), encoding="utf-8").read().upper() + open(os.path.join(AI, "synth_hotel.py"), encoding="utf-8").read().upper()
        for w in self.DENY:
            self.assertNotIn(w, blob)

    def test_hotel_examples_use_only_real_tools_and_do_not_cross_train_and_exam(self):
        import synth_hotel
        snap = make_data.load_snapshot()
        real = set(snap["tools"]) | {"do_action", "how_to", "none"}
        items = synth_hotel.generate(3000, snap)
        self.assertLessEqual({i["tool"] for i in items}, real)
        for i in items:
            if i["tool"] == "do_action":
                self.assertIn(i["params"]["action"], ["check_in", "check_out", "extend", "move", "post_charge", "take_payment", "refund", "room_status", "out_of_order", "cancel_res", "no_show", "recheck"])
        tr, ev = make_data.build_hotel(snap, 1500, [], common.rng("split"))
        key = lambda r: (r["messages"][0]["content"], r["messages"][1]["content"])
        self.assertFalse({key(r) for r in tr} & {key(r) for r in ev})
