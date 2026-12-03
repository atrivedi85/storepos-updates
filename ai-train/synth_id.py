"""Made-up ID pictures for training the "read an ID photo" skill (Hotel Desk AI Check-in).

EVERYTHING here is invented: names, addresses, numbers and dates come from random lists and patterns; the layouts only imitate the usual ARRANGEMENT of a US
license (photo on one side, name / address / dates in rows, a bar-code-like stripe). There is no real state's artwork, seal, logo, font design, colour scheme or
security feature, and no real person's picture (the "photo" is a plain grey head-and-shoulders shape). Every picture carries a faint repeated "SAMPLE" mark so it can
never be mistaken for a real card. The pictures are made when training starts, kept only in this PC's data folder, and are never put in the repo or sent anywhere.

make_id(rng) -> (jpeg_bytes, labels)   labels = the fields exactly as printed + the facts the scorer checks (see scoring.py).
"""
import datetime
import io
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

STATES = {"AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming"}
FIRST = "Ada Alex Amara Andre Beatrix Benito Carmen Cyrus Dara Dmitri Elena Emeka Farah Felix Gianna Hiro Ingrid Isaac Jamal Joan Kavya Kofi Lena Liam Marta Mateo Nadia Noel Olga Omar Priya Quentin Rosa Samir Talia Tomas Uma Viktor Wanda Xavier Yara Zane Mei Hana Luca Odette Paulo Ravi Selma Teo Ulises Vera Wen Yusuf".split()
MIDDLE = "A B C D E F G H J K L M N P R S T W".split()
LAST = ["Abernathy", "Alvarado", "Baptiste", "Bellweather", "Castellano", "Chaudhry", "Delacroix", "Dunmore", "Eastwood", "Ferreira", "Galloway", "Haverford", "Ishikawa", "Jankowski", "Kowalczyk", "Lindqvist", "Marchetti", "Nakamura", "Okonkwo", "Pemberton", "Quintero", "Rasmussen", "Sandoval", "Thackeray", "Underhill", "Vasquez", "Whitcombe", "Yamamoto", "Zielinski", "Tester", "Sampleton", "Examplar", "Fakerson", "Notreal", "Mockridge", "Dummerston", "O'Hara", "McAllister", "De La Cruz", "Van Buren", "St. Clair", "Nguyen", "Patel", "Kim", "Okafor", "Brzezinski", "Fitzgerald"]
STREETS = "Maple Oak Pine Cedar Elm Lakeview Hillcrest Sunset Meadow River Willow Birch Franklin Jefferson Park Church Mill Spring Ridge Highland Orchard Station Harbor Prairie Canyon Aspen Cypress".split()
SUFFIX = ["St", "Ave", "Rd", "Dr", "Ln", "Blvd", "Ct", "Way", "Pl", "Cir"]
CITIES = "Springfield Fairview Riverton Georgetown Clinton Madison Franklin Greenville Bristol Salem Ashland Oxford Arlington Burlington Centerville Dayton Jackson Kingston Lexington Milton Newport Plymouth Richmond Warren Winchester".split()
EYES = ["BRN", "BLU", "GRN", "HAZ", "GRY", "BLK"]
HAIR = ["BRN", "BLK", "BLN", "RED", "GRY", "BAL"]

FONT_NAMES = {
    "sans": ["arial.ttf", "segoeui.ttf", "tahoma.ttf", "verdana.ttf", "calibri.ttf", "trebuc.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf", "NotoSans-Regular.ttf"],
    "bold": ["arialbd.ttf", "segoeuib.ttf", "tahomabd.ttf", "verdanab.ttf", "calibrib.ttf", "trebucbd.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "NotoSans-Bold.ttf"],
    "mono": ["cour.ttf", "consola.ttf", "lucon.ttf", "DejaVuSansMono.ttf", "LiberationMono-Regular.ttf"],
    "serif": ["times.ttf", "georgia.ttf", "DejaVuSerif.ttf", "LiberationSerif-Regular.ttf"],
}
FONT_DIRS = [r"C:\Windows\Fonts", "/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/truetype/liberation", "/usr/share/fonts/truetype", "/usr/share/fonts", "/Library/Fonts", "/System/Library/Fonts/Supplemental"]
_font_cache = {}
_found = {}


def _find_files(group):
    if group in _found:
        return _found[group]
    names = {n.lower() for n in FONT_NAMES[group]}
    out = []
    for d in FONT_DIRS:
        if not os.path.isdir(d):
            continue
        for root, _dirs, files in os.walk(d):
            for f in files:
                if f.lower() in names:
                    out.append(os.path.join(root, f))
            if len(out) > 12:
                break
    _found[group] = sorted(set(out))
    return _found[group]


def font(rnd, group, size, prefer=None):
    """A font of this kind that exists on this PC (Arial, Segoe UI, Tahoma ... on Windows); the built-in one when none is found."""
    files = _find_files(group)
    key = (prefer or (rnd.choice(files) if files else ""), size)
    if key not in _font_cache:
        try:
            _font_cache[key] = ImageFont.truetype(key[0], size) if key[0] else ImageFont.load_default(size)
        except Exception:
            _font_cache[key] = ImageFont.load_default(size)
    return _font_cache[key]


def pick_font_file(rnd, group):
    files = _find_files(group)
    return rnd.choice(files) if files else None


# ---------- the made-up person ----------
NUMBER_PATTERNS = ["L##-###-###", "#########", "LL######", "L###-####-####", "##-###-###", "L##########", "###-##-####-#", "L########"]


def number_for(state, rnd):
    pat = NUMBER_PATTERNS[sum(map(ord, state)) % len(NUMBER_PATTERNS)] if rnd.random() < 0.7 else rnd.choice(NUMBER_PATTERNS)
    return "".join(rnd.choice("ABCDEFGHJKLMNPRSTVWXYZ") if c == "L" else str(rnd.randrange(10)) if c == "#" else c for c in pat)


def add_years(d, n):
    try:
        return d.replace(year=d.year + n)
    except ValueError:
        return d.replace(year=d.year + n, day=28)


def person(rnd, today=None):
    today = today or datetime.date(2026, 12, 3)
    state = rnd.choice(list(STATES))
    first, last = rnd.choice(FIRST), rnd.choice(LAST)
    middle = rnd.choice(MIDDLE) if rnd.random() < 0.45 else ""
    age = rnd.randrange(18, 88)
    dob = today - datetime.timedelta(days=age * 365 + rnd.randrange(365))
    issued = today - datetime.timedelta(days=rnd.randrange(30, 365 * 6))
    expires = add_years(issued, rnd.choice([4, 5, 6, 8]))
    expires = expires.replace(month=dob.month, day=min(dob.day, 28)) if rnd.random() < 0.6 else expires
    city = rnd.choice(CITIES)
    return {
        "state": state, "stateName": STATES[state], "first": first, "middle": middle, "last": last,
        "dob": dob, "issued": issued, "expires": expires, "number": number_for(state, rnd),
        "street": f"{rnd.randrange(1, 9999)} {rnd.choice(STREETS)} {rnd.choice(SUFFIX)}" + (f" Apt {rnd.randrange(1, 40)}" if rnd.random() < 0.12 else ""),
        "city": city, "zip": f"{rnd.randrange(10000, 99999)}", "sex": rnd.choice("MF"), "height": f"{rnd.randrange(5, 7)}-{rnd.randrange(0, 12):02d}", "eyes": rnd.choice(EYES), "hair": rnd.choice(HAIR),
        "klass": rnd.choice(["D", "C", "A", "M", "E"]) if rnd.random() < 0.9 else "", "kind": "ID card" if rnd.random() < 0.18 else "Driver license",
    }


def mdy(d, rnd=None, sep="/"):
    return f"{d.month:02d}{sep}{d.day:02d}{sep}{d.year}"


# ---------- the card ----------
W, H = 1012, 638


def hue_color(rnd, light=True):
    import colorsys
    h = rnd.random()
    r, g, b = colorsys.hls_to_rgb(h, rnd.uniform(0.80, 0.93) if light else rnd.uniform(0.25, 0.45), rnd.uniform(0.25, 0.6))
    return int(r * 255), int(g * 255), int(b * 255)


def background(rnd, c1, c2):
    img = Image.new("RGB", (W, H), c1)
    px = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        px.line([(0, y), (W, y)], fill=tuple(int(c1[i] * (1 - t) + c2[i] * t) for i in range(3)))
    d = ImageDraw.Draw(img, "RGBA")
    for _ in range(rnd.randrange(3, 7)):   # generic wave lines (not any state's design)
        amp, per, off, wid = rnd.uniform(8, 40), rnd.uniform(150, 420), rnd.uniform(0, 700), rnd.choice([1, 2, 3])
        y0 = rnd.randrange(H)
        pts = [(x, y0 + amp * math.sin((x + off) / per * 6.283)) for x in range(0, W + 8, 8)]
        d.line(pts, fill=(255, 255, 255, 70) if rnd.random() < 0.5 else (80, 80, 120, 40), width=wid)
    return img


def watermark(img, rnd):
    """A faint repeated SAMPLE mark: these pictures must never pass for real cards."""
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    f = font(rnd, "sans", 26)
    for y in range(-20, H, 70):
        for x in range(-40 + (y // 70 % 2) * 90, W, 190):
            d.text((x, y), "SAMPLE", font=f, fill=(90, 90, 90, 38))
    img.paste(layer, (0, 0), layer)


def silhouette(w, h, rnd):
    box = Image.new("RGB", (w, h), (rnd.randrange(150, 200),) * 3)
    d = ImageDraw.Draw(box)
    tone = rnd.randrange(95, 135)
    d.ellipse([w * 0.3, h * 0.14, w * 0.7, h * 0.52], fill=(tone,) * 3)
    d.ellipse([w * 0.1, h * 0.58, w * 0.9, h * 1.25], fill=(tone,) * 3)
    d.rectangle([0, 0, w - 1, h - 1], outline=(70, 70, 70), width=2)
    return box


def bars(d, x, y, w, h, rnd):
    cx = x
    while cx < x + w:
        bw = rnd.choice([2, 2, 3, 4, 6])
        if rnd.random() < 0.55:
            d.rectangle([cx, y, cx + bw - 1, y + h], fill=(15, 15, 15))
        cx += bw + rnd.choice([1, 2, 3])


def text_w(d, s, f):
    return d.textlength(s, font=f)


def draw_card(p, rnd):
    """-> (card image, layout name, the fields as printed, in the order the AI should list them)"""
    c1, c2 = hue_color(rnd), hue_color(rnd)
    img = background(rnd, c1, c2)
    d = ImageDraw.Draw(img)
    layout = rnd.choice(["classic", "numbered", "captions", "photo_right", "compact", "vertical"])
    ink = (rnd.randrange(10, 50),) * 3
    band = hue_color(rnd, light=False)
    sans_file, bold_file, mono_file = pick_font_file(rnd, "sans"), pick_font_file(rnd, "bold"), pick_font_file(rnd, "mono")
    F = lambda grp, sz, pref=None: font(rnd, grp, sz, pref)
    title = p["stateName"].upper() + ("  DRIVER LICENSE" if p["kind"] == "Driver license" else "  IDENTIFICATION CARD")
    d.rectangle([0, 0, W, 92], fill=band)
    head = title if layout != "compact" else p["stateName"].upper()
    size = rnd.choice([40, 44, 48])
    while size > 22 and text_w(d, head, F("bold", size, bold_file)) > (W - 330 if layout == "compact" else W - 60):   # long state names get a smaller title
        size -= 2
    d.text((28, 22), head, font=F("bold", size, bold_file), fill=(255, 255, 255))
    if layout == "compact":
        d.text((W - 330, 28), "DRIVER LICENSE" if p["kind"] == "Driver license" else "ID CARD", font=F("bold", 34, bold_file), fill=(255, 255, 255))
    photo_w, photo_h = rnd.choice([250, 270, 290]), rnd.choice([320, 340, 360])
    px_ = W - photo_w - 40 if layout == "photo_right" else 36
    img.paste(silhouette(photo_w, photo_h, rnd), (px_, 130))
    if rnd.random() < 0.7:   # small ghost photo
        ghost = silhouette(90, 115, rnd).convert("L").point(lambda v: 170 + v // 8).convert("RGB")
        img.paste(ghost, (px_ + photo_w - 100 if layout == "photo_right" else W - 130, H - 170))
    tx = 36 if layout == "photo_right" else px_ + photo_w + 34
    lab_f, val_f = F("sans", 20, sans_file), F("bold" if rnd.random() < 0.6 else "sans", rnd.choice([30, 32, 34]), bold_file)
    num_f = F("mono" if rnd.random() < 0.3 else "bold", 36, mono_file if rnd.random() < 0.3 else bold_file)
    first_line = (p["first"] + (" " + p["middle"] if p["middle"] else "")).upper()
    last = p["last"].upper()
    addr1, addr2 = p["street"].upper(), f"{p['city'].upper()}, {p['state']} {p['zip']}"
    fields = []   # (label as the AI should name it, value as printed)
    y = 118
    dob_s, iss_s, exp_s = mdy(p["dob"]), mdy(p["issued"]), mdy(p["expires"])
    if layout in ("classic", "photo_right", "compact"):
        short = {"num": "DLN", "ln": "LN", "fn": "FN", "dob": "DOB", "exp": "EXP", "iss": "ISS"}
        rows = [("DLN", p["number"], "License Number", num_f), ("LN", last, "Last Name", val_f), ("FN", first_line, "First Name", val_f)]
        for lab, val, _, f in rows:
            d.text((tx, y), lab, font=lab_f, fill=(70, 70, 70)); d.text((tx + 70, y - 8), val, font=f, fill=ink); y += 54
        d.text((tx, y), "ADDRESS", font=lab_f, fill=(70, 70, 70)); d.text((tx + 130, y - 6), addr1, font=val_f, fill=ink); d.text((tx + 130, y + 32), addr2, font=val_f, fill=ink); y += 84
        d.text((tx, y), "DOB", font=lab_f, fill=(70, 70, 70)); d.text((tx + 60, y - 6), dob_s, font=val_f, fill=ink)
        d.text((tx + 330, y), "EXP", font=lab_f, fill=(70, 70, 70)); d.text((tx + 390, y - 6), exp_s, font=val_f, fill=ink); y += 50
        d.text((tx, y), "ISS", font=lab_f, fill=(70, 70, 70)); d.text((tx + 60, y - 4), iss_s, font=F("sans", 26, sans_file), fill=ink)
        d.text((tx + 250, y), f"SEX {p['sex']}   HGT {p['height']}   EYES {p['eyes']}", font=F("sans", 24, sans_file), fill=ink)
        if p["klass"]:
            d.text((tx, y + 40), f"CLASS {p['klass']}", font=F("sans", 24, sans_file), fill=ink)
        fields = [("License Number", p["number"]), ("Last Name", last), ("First Name", first_line), ("Address", addr1 + ", " + addr2), ("Date of Birth", dob_s), ("Expiration Date", exp_s), ("Issue Date", iss_s), ("Sex", p["sex"]), ("Height", p["height"]), ("Eye Color", p["eyes"])] + ([("Class", p["klass"])] if p["klass"] else [])
    elif layout == "numbered":   # the standard small numbers many US licenses print beside each value
        rows = [("4d", p["number"], "License Number", num_f), ("1", last, "Last Name", val_f), ("2", first_line, "First Name", val_f)]
        for lab, val, _, f in rows:
            d.text((tx, y), lab, font=lab_f, fill=(70, 70, 70)); d.text((tx + 46, y - 8), val, font=f, fill=ink); y += 54
        d.text((tx, y), "8", font=lab_f, fill=(70, 70, 70)); d.text((tx + 46, y - 6), addr1, font=val_f, fill=ink); d.text((tx + 46, y + 32), addr2, font=val_f, fill=ink); y += 84
        d.text((tx, y), "3 DOB", font=lab_f, fill=(70, 70, 70)); d.text((tx + 90, y - 6), dob_s, font=val_f, fill=ink); y += 46
        d.text((tx, y), "4a ISS", font=lab_f, fill=(70, 70, 70)); d.text((tx + 90, y - 4), iss_s, font=F("sans", 26, sans_file), fill=ink)
        d.text((tx + 300, y), "4b EXP", font=lab_f, fill=(70, 70, 70)); d.text((tx + 400, y - 6), exp_s, font=val_f, fill=ink)
        d.text((tx, y + 46), f"15 SEX {p['sex']}   16 HGT {p['height']}   18 EYES {p['eyes']}", font=F("sans", 24, sans_file), fill=ink)
        fields = [("License Number", p["number"]), ("Last Name", last), ("First Name", first_line), ("Address", addr1 + ", " + addr2), ("Date of Birth", dob_s), ("Issue Date", iss_s), ("Expiration Date", exp_s), ("Sex", p["sex"]), ("Height", p["height"]), ("Eye Color", p["eyes"])]
    else:   # captions above the values (also used for the vertical card)
        cap_f = F("sans", 15, sans_file)
        def cap(label, value, x, yy, f=val_f):
            d.text((x, yy), label, font=cap_f, fill=(80, 80, 80)); d.text((x, yy + 18), value, font=f, fill=ink)
        cap("LICENSE NO.", p["number"], tx, 112, num_f); cap("LAST NAME", last, tx, 172); cap("FIRST NAME", first_line, tx, 232)
        cap("ADDRESS", addr1, tx, 292); d.text((tx, 330), addr2, font=val_f, fill=ink)
        cap("DATE OF BIRTH", dob_s, tx, 380); cap("EXPIRES", exp_s, tx + 330, 380); cap("ISSUED", iss_s, tx, 450, F("sans", 26, sans_file))
        d.text((tx + 330, 468), f"SEX {p['sex']}  HT {p['height']}  EYES {p['eyes']}", font=F("sans", 22, sans_file), fill=ink)
        fields = [("License Number", p["number"]), ("Last Name", last), ("First Name", first_line), ("Address", addr1 + ", " + addr2), ("Date of Birth", dob_s), ("Expiration Date", exp_s), ("Issue Date", iss_s), ("Sex", p["sex"]), ("Height", p["height"]), ("Eye Color", p["eyes"])]
    if rnd.random() < 0.75:
        bars(d, 36 if layout != "photo_right" else 300, H - 66, 560, 40, rnd)
    watermark(img, rnd)
    if layout == "vertical":
        img = img.rotate(90, expand=True)
    return img, layout, fields


# ---------- the "phone photo" ----------
def _solve(a, b):
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for c in range(n):
        piv = max(range(c, n), key=lambda r: abs(m[r][c]))
        m[c], m[piv] = m[piv], m[c]
        for r in range(n):
            if r != c:
                f = m[r][c] / m[c][c]
                m[r] = [x - f * y for x, y in zip(m[r], m[c])]
    return [m[i][n] / m[i][i] for i in range(n)]


def perspective_coeffs(dst, src):
    a, b = [], []
    for (x, y), (u, v) in zip(dst, src):
        a.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        a.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    return _solve(a, b)


def phone_photo(card, rnd, out_w=1100):
    cw, ch = card.size
    pw = out_w
    scale = rnd.uniform(0.62, 0.86) * pw / cw
    cw2, ch2 = int(cw * scale), int(ch * scale)
    ph = int(max(ch2 * rnd.uniform(1.25, 1.6), pw * rnd.uniform(0.55, 0.85)))
    bg = Image.new("RGB", (pw, ph), tuple(rnd.randrange(30, 200) for _ in range(3)))
    bd = ImageDraw.Draw(bg)
    for i in range(0, ph, 6):   # table grain
        shade = rnd.randrange(-14, 14)
        bd.line([(0, i), (pw, i + rnd.randrange(-3, 4))], fill=tuple(max(0, min(255, v + shade)) for v in bg.getpixel((0, 0))), width=3)
    card_small = card.resize((cw2, ch2), Image.LANCZOS).convert("RGBA")
    shadow = Image.new("RGBA", (cw2 + 60, ch2 + 60), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rectangle([30, 30, cw2 + 30, ch2 + 30], fill=(0, 0, 0, 110))
    shadow = shadow.filter(ImageFilter.GaussianBlur(14))
    ang = rnd.uniform(-6, 6)
    layer = Image.new("RGBA", (cw2 + 60, ch2 + 60), (0, 0, 0, 0))
    layer.alpha_composite(shadow)
    layer.alpha_composite(card_small, (22, 20))
    layer = layer.rotate(ang, resample=Image.BICUBIC, expand=True)
    ox, oy = (pw - layer.width) // 2 + rnd.randrange(-25, 25), (ph - layer.height) // 2 + rnd.randrange(-25, 25)
    bg = bg.convert("RGBA"); bg.alpha_composite(layer, (max(0, ox), max(0, oy))); img = bg.convert("RGB")
    j = rnd.uniform(0.0, 0.05)   # perspective: the camera is not straight above the card
    w, h = img.size
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    dst = [(rnd.uniform(0, j) * w, rnd.uniform(0, j) * h), (w - rnd.uniform(0, j) * w, rnd.uniform(0, j) * h), (w - rnd.uniform(0, j) * w, h - rnd.uniform(0, j) * h), (rnd.uniform(0, j) * w, h - rnd.uniform(0, j) * h)]
    img = img.transform((w, h), Image.PERSPECTIVE, perspective_coeffs(dst, src), Image.BICUBIC)
    if rnd.random() < 0.35:   # glare from a lamp or window
        gl = Image.new("L", img.size, 0)
        gx, gy, gr = rnd.randrange(w), rnd.randrange(h), rnd.randrange(int(w * 0.12), int(w * 0.3))
        ImageDraw.Draw(gl).ellipse([gx - gr, gy - gr // 2, gx + gr, gy + gr // 2], fill=rnd.randrange(70, 170))
        gl = gl.filter(ImageFilter.GaussianBlur(gr // 2))
        img = Image.composite(Image.new("RGB", img.size, (255, 255, 255)), img, gl)
    r = rnd.choice([0, 0, 0.4, 0.8, 1.2])
    if r:
        img = img.filter(ImageFilter.GaussianBlur(r))
    img = ImageChops.add(img, Image.effect_noise(img.size, rnd.uniform(3, 14)).convert("RGB"), 1.0, -128) if rnd.random() < 0.6 else img
    k, c = rnd.uniform(0.82, 1.15), rnd.uniform(0.9, 1.15)
    img = img.point(lambda v: max(0, min(255, int((v - 128) * c + 128 * k))))
    return img


def make_id(rnd, today=None):
    """-> (jpeg bytes, labels). labels: title, summary, fields [(label, value)], and gold (what the scorer compares)."""
    p = person(rnd, today)
    card, layout, fields = draw_card(p, rnd)
    photo = phone_photo(card, rnd)
    buf = io.BytesIO()
    photo.save(buf, "JPEG", quality=rnd.randrange(58, 90))
    title = f"{p['stateName']} {p['kind']}"
    gold = {
        "first": p["first"].title(), "last": p["last"], "dob": p["dob"].isoformat(), "expires": p["expires"].isoformat(), "idNumber": p["number"],
        "address1": p["street"], "city": p["city"], "zip": p["zip"], "state": p["state"], "idType": p["kind"],
    }
    summary = f"A {p['kind'].lower()} issued by {p['stateName']} for {p['first']} {p['last']}."
    return buf.getvalue(), {"title": title, "summary": summary, "fields": fields, "gold": gold, "layout": layout, "state": p["state"]}
