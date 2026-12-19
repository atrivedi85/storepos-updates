"""TrivediAI memory tools (Dec 19 2026): remember(fact) / forget(fact).

The chat AI calls these when the person asks it to remember (or forget) something lasting about themselves or their business.
The Mac does NOT store anything: each call is added to the answer's "mem" list, the website reads that list with the next piece of the
answer and keeps the facts in the person's own account (cloud/src/ai-memory.js). The website checks the same refusal rules again.
"""
import json, re

FACT_MAX = 200

# Things that are never remembered: card, bank and ID numbers, passwords and PINs, health details. Same rules as cloud/src/ai-memory.js.
_REFUSE = [
    (re.compile(r'(?<!\d)(?:\d[ -]?){13,19}(?!\d)'), 'a card or account number'),
    (re.compile(r'(?<!\d)\d{3}[- ]?\d{2}[- ]?\d{4}(?!\d)'), 'an ID number'),
    (re.compile(r'\b(password|passcode|passphrase|pin ?(?:code|number)?|cvv|cvc|security code|api ?key|secret key|private key|token|login code)\b', re.I), 'a password or secret code'),
    (re.compile(r'\b(social security|ssn|passport|driver.?s licen[cs]e|routing number|account number|card number|credit card|debit card|bank account|tax id|ein)\b', re.I), 'an ID, card or bank number'),
    (re.compile(r'\b(diagnos\w*|medication|medicine|prescri\w+|illness|disease|cancer|diabet\w*|surgery|pregnan\w*|therapy|therapist|depress\w*|anxiety|disorder|blood pressure|hiv|medical condition|health condition|my doctor|allerg\w+)\b', re.I), 'health details'),
]
REFUSED = 'I do not keep passwords, card or ID numbers, or health details. '


def check_fact(fact):
    """-> (clean_fact, '') when it may be kept, or ('', why) when it must be refused."""
    f = re.sub(r'\s+', ' ', str(fact or '')).strip()
    if not f:
        return '', 'There was nothing to remember.'
    for rx, what in _REFUSE:
        if rx.search(f):
            return '', 'I do not keep ' + what + ' in memory.'
    return f[:FACT_MAX], ''


def mem_tools(on):
    if not on:
        return []
    return [{'type': 'function', 'function': {'name': 'remember', 'description': 'Save ONE short fact about the person or their business in their private memory, so you know it in later chats. '
                                               'Call this ONLY when the person asks you to remember something ("remember that ...", "note that ...") or clearly states a lasting preference or fact about themselves or their business ("I like short answers", "our hotel has 55 rooms"). '
                                               'NEVER save passwords, PINs, card, bank or ID numbers, or health details. Never save things that are only for this one question. fact = one short plain sentence, e.g. "Their hotel has 55 rooms".',
                                               'parameters': {'type': 'object', 'properties': {'fact': {'type': 'string', 'description': 'One short sentence'}}, 'required': ['fact']}}},
            {'type': 'function', 'function': {'name': 'forget', 'description': 'Remove something from the person\'s memory. Call this when they ask you to forget something. fact = the words of what to forget (a few words are enough).',
                                               'parameters': {'type': 'object', 'properties': {'fact': {'type': 'string', 'description': 'What to forget'}}, 'required': ['fact']}}}]


MEM_NAMES = ('remember', 'forget')

MEM_SYSTEM = (' You have a private memory for this person: use the tool remember when they ask you to remember something or clearly state a lasting fact or preference about themselves or their business, '
              'and forget when they ask you to forget something. Never save passwords, card, bank or ID numbers, or health details: say in one short sentence that you do not keep those. '
              'After saving, call the tool ONCE, then answer in ONE short friendly line ("Okay, I will remember that.") and nothing else: do not repeat yourself and do not explain what you did.')


def mem_call(a, name, args, lock):
    """Run one remember / forget call: add it to a['mem'] (the website stores it) and return the words the AI sees."""
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except Exception:
            args = {}
    args = args if isinstance(args, dict) else {}
    if name == 'remember':
        fact, why = check_fact(args.get('fact'))
        if why:
            return 'Not saved. ' + why + ' Tell the person briefly that you do not keep that kind of thing.'
        with lock:
            have = a.setdefault('mem', [])
            if not any(o.get('op') == 'remember' and o.get('fact', '').strip().lower() == fact.lower() for o in have):   # the same fact twice in one turn is kept once
                have.append({'op': 'remember', 'fact': fact})
        return 'Saved: ' + fact
    if name == 'forget':
        fact = re.sub(r'\s+', ' ', str(args.get('fact') or '')).strip()[:FACT_MAX]
        if not fact:
            return 'Nothing to forget.'
        with lock:
            have = a.setdefault('mem', [])
            if not any(o.get('op') == 'forget' and o.get('fact', '').strip().lower() == fact.lower() for o in have):
                have.append({'op': 'forget', 'fact': fact})
        return 'Forgotten: ' + fact
    return 'Unknown tool ' + str(name)[:40]


def mem_since(a, frm):
    """The memory calls of an answer from number `frm` on, for ai_read."""
    items = a.get('mem') or []
    frm = max(0, int(frm or 0))
    return items[frm:frm + 20], min(len(items), frm + 20)


# ---- the words after a remember / forget turn (Dec 19 2026) ----
# What real models did: looped on remember (4 identical calls), leaked their own reasoning as the answer, or said the confirmation twice.
MEM_INTENT = re.compile(r"\b(remember|forget|note that|keep in mind|don.?t forget|from now on|always|never)\b|\bI (really )?(like|prefer|love|hate|want you|am|have|own|run|use)\b|\b(our|my) [\w&' ]{1,40}?\b(has|have|is|are|was|were)\b", re.I)
LEAK = re.compile(r"the system response would be|the assistant'?s final message|wait,? no\b|in the example|let me (think|check|re-?read)|the user (said|wants|is asking|asked)|okay, so the (user|assistant)|the tool (response|result)|\bSaved:", re.I)
_CONFIRM = re.compile(r"^\s*(okay|ok|sure|got it|alright|noted|done|will do)\b[^.!?\n]{0,60}\b(remember|keep|note|save|saved|forget|forgot|forgotten|that|it)\b[^.!?\n]*[.!]?\s*$", re.I)
_SHORT = re.compile(r"^\s*(okay|ok|sure|got it|alright|noted|done)[.!, ]*$", re.I)


def mem_confirm(ops):
    last = (ops or [{}])[-1].get('op')
    return "Done \u2014 I've forgotten that." if last == 'forget' else "Got it \u2014 I'll remember that."


def mem_text(text, ops):
    """The final words of a turn in which remember / forget was used: empty or leaked reasoning -> one short confirmation; doubled confirmation -> one."""
    t = (text or '').strip()
    if not ops:
        return text
    if not t or LEAK.search(t):
        return mem_confirm(ops)
    sents = [x for x in re.split(r'(?<=[.!?])\s+', t) if x.strip()]
    if len(sents) > 1:
        out, seen_c = [], False
        for x in sents:
            c = bool(_CONFIRM.match(x)) or bool(_SHORT.match(x))
            if c and seen_c:
                continue
            seen_c = seen_c or c
            out.append(x)
        t = ' '.join(out)
    return t
