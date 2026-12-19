"""Website skill pack for TrivediAI's builder (Dec 19 2026).
Starter templates live in site-kit/<name>/index.html next to this file (sections.md has extra pieces).
pick_template(task) chooses the closest one by keywords; first_step_text(b) gives the text added to the builder's FIRST step.
If the kit folder is missing, everything here quietly returns nothing and the builder works as before."""
import os, re

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.join(HERE, 'site-kit')
DEFAULT = 'landing'
# word stems, weight 3 each; a word starts with the stem (so "plumb" matches plumbing, plumber)
WORDS = {
    'hotel': 'hotel motel inn lodge lodging resort suites hostel bnb b&b guesthouse rooms stay accommodation',
    'restaurant': 'restaurant cafe café coffee pizza pizzeria diner bistro bakery bar grill menu food catering sushi burger taco deli kitchen eatery brunch',
    'shop': 'shop store vape smoke tobacco cigar convenience retail boutique market liquor mart gift grocery dispensary pharmacy',
    'service': 'plumb electric hvac roof clean salon barber spa gym range gun training repair contractor landscap lawn paint carpent mechanic auto lawyer dentist clinic school tutor photograph moving locksmith handyman service',
    'portfolio': 'portfolio resume cv personal freelanc designer artist developer writer photographer myself about-me',
    'landing': 'app product saas software startup launch download platform tool',
}
STEMS = {k: v.split() for k, v in WORDS.items()}
ORDER = ['hotel', 'restaurant', 'shop', 'service', 'portfolio', 'landing']
# extra sections: task word -> text that shows the template already has it
SECTION_WORDS = {'pricing': 'class="plans"', 'price table': 'class="plans"', 'faq': '<details', 'testimonial': 'review', 'review': 'review', 'gallery': 'gallery',
                 'hours': 'Opening hours', 'map': 'class="map"', 'booking': 'Check rates', 'form': '<form', 'contact form': '<form'}


def available():
    return [n for n in ORDER if os.path.isfile(os.path.join(KIT, n, 'index.html'))]


def pick_template(task):
    """Name of the closest template for the request ('landing' when nothing fits)."""
    t = ' ' + re.sub(r'[^a-z0-9&é\- ]+', ' ', str(task or '').lower()) + ' '
    best, score = DEFAULT, 0
    for n in ORDER:
        s = sum(3 for w in STEMS[n] if re.search(r'(?<![a-z0-9])' + re.escape(w), t))
        if s > score:
            best, score = n, s
    return best


def read_template(name):
    try:
        with open(os.path.join(KIT, name, 'index.html'), encoding='utf-8') as f:
            return f.read()
    except Exception:
        return ''


def sections_text(task, html):
    t = str(task or '').lower()
    want = [k for k, marker in SECTION_WORDS.items() if k in t and marker.lower() not in html.lower()]
    if not want:
        return ''
    try:
        with open(os.path.join(KIT, 'sections.md'), encoding='utf-8') as f:
            return f.read()
    except Exception:
        return ''


def is_new_site(b):
    """True for a website from nothing: empty folder and nothing written yet."""
    pr = b.get('project') or {}
    if pr.get('files') or pr.get('open'):
        return False
    return not any(isinstance(h, dict) and h.get('do') in ('write', 'edit') for h in (b.get('history') or []))


def first_step_text(b):
    """Text to add to the builder's prompt on the first step of a new website, or '' (no kit, not a website, not new)."""
    try:
        task = str(b.get('task') or '')
        if not is_new_site(b) or not available():
            return ''
        if not re.search(r'web ?site|web ?page|\bpage\b|\bsite\b|landing|portfolio|homepage|home page|online', task, re.I):
            return ''
        name = pick_template(task)
        if name not in available():
            name = DEFAULT if DEFAULT in available() else available()[0]
        html = read_template(name)
        if not html:
            return ''
        out = ('\n\nSTARTER TEMPLATE (%s). Start from this template: keep its structure and quality, change the business name, words, colors and sections to fit the request; '
               'write it as index.html (you may split the CSS into style.css). Keep text readable: light text on dark backgrounds, dark text on light ones. '
               'NEVER invent facts: prices and money amounts (no "$129"), phone numbers, e-mail, addresses, opening hours, reviews, ratings, awards and years appear ONLY as [placeholders] like [price], [phone number], [address], [review], unless the person wrote that exact fact in the request. If the template shows an example price or review, replace it with a placeholder.\n```html\n%s\n```' % (name, html))
        sec = sections_text(task, html)
        if sec:
            out += '\n\nEXTRA SECTIONS you may copy in (same style):\n' + sec
        return out
    except Exception:
        return ''
