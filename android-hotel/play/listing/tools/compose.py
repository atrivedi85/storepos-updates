# Puts a big plain-words caption band on each raw app picture and writes the Google Play files.
#   python3 compose.py /tmp/hd-raw android-hotel/play/listing
import sys, os
from PIL import Image, ImageDraw, ImageFont
raw, out = sys.argv[1], sys.argv[2]
FB = '/usr/share/fonts/opentype/inter/Inter-Bold.otf'; FR = '/usr/share/fonts/opentype/inter/Inter-Regular.otf'
NAVY1, NAVY2, BLUE, SOFT = (11, 20, 36), (19, 35, 61), (37, 99, 235), (159, 176, 201)
def grad(w, h):
    g = Image.new('RGB', (w, h)); d = ImageDraw.Draw(g)
    for y in range(h): t = y / max(1, h - 1); d.line([(0, y), (w, y)], fill=tuple(int(NAVY1[i] + (NAVY2[i] - NAVY1[i]) * t) for i in range(3)))
    return g
def wrap(d, text, font, maxw):
    lines, cur = [], ''
    for w in text.split():
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=font) <= maxw: cur = t
        else: lines.append(cur); cur = w
    return lines + [cur]
def shot(rawname, outpath, title, sub, W, H, band):
    im = Image.open(os.path.join(raw, rawname + '.png')).convert('RGB'); assert im.size == (W, H - band), (rawname, im.size)
    c = Image.new('RGB', (W, H)); c.paste(grad(W, band), (0, 0)); c.paste(im, (0, band)); d = ImageDraw.Draw(c)
    m = int(W * 0.075); k = W / 1080
    fs = int(70 * k)
    while True:   # biggest title that fits in 2 lines inside the safe margins
        f = ImageFont.truetype(FB, fs); L = wrap(d, title, f, W - 2 * m)
        if len(L) <= 2: break
        fs -= 2
    fsub = ImageFont.truetype(FR, int(34 * k)); lh = int(fs * 1.12); total = lh * len(L) + int(54 * k)
    y = (band - total) // 2 + int(8 * k)
    d.rectangle([m, y - int(26 * k), m + int(90 * k), y - int(18 * k)], fill=BLUE)
    for ln in L: d.text((m, y), ln, font=f, fill='white'); y += lh
    d.text((m, y + int(8 * k)), sub, font=fsub, fill=SOFT)
    c.save(outpath, optimize=True); print(outpath, c.size)
os.makedirs(out + '/screenshots/phone', exist_ok=True); os.makedirs(out + '/screenshots/tablet-7in', exist_ok=True); os.makedirs(out + '/screenshots/tablet-10in', exist_ok=True)
P = [('phf-tape', '01-room-board', 'See every room at a glance', 'Clean, dirty and booked rooms on one board'),
     ('phone-checkin', '02-check-in-scan-id', 'Check guests in fast: scan the ID', 'The guest card fills in by itself'),
     ('phone-arrivals', '03-arrivals', 'Know who arrives today', 'One tap to check a guest in'),
     ('phf-folio', '04-reservation-folio', 'Charges and payments in one place', 'The guest folio, always up to date'),
     ('phf-hk', '05-housekeeping', 'Housekeeping always up to date', 'Mark rooms clean or dirty in one tap'),
     ('phf-flash', '06-night-audit-reports', 'Night audit and daily numbers', 'Rooms sold, ADR and revenue, ready each day'),
     ('phr-rates', '07-rates-by-date', 'Set your rates by date', 'Weekends, holidays and busy seasons'),
     ('phone-signin', '08-sign-in', 'Made for hotel front desks', 'Sign in with your hotel login')]
for r, n, t, s in P: shot(r, f'{out}/screenshots/phone/{n}.png', t, s, 1080, 1920, 300)
shot('t7-tape', f'{out}/screenshots/tablet-7in/01-room-board.png', 'See every room at a glance', 'Clean, dirty and booked rooms on one board', 1200, 1920, 240)
shot('t7-hk', f'{out}/screenshots/tablet-7in/02-housekeeping.png', 'Housekeeping always up to date', 'Mark rooms clean or dirty in one tap', 1200, 1920, 240)
shot('t10-folio', f'{out}/screenshots/tablet-10in/01-reservation-folio.png', 'Charges and payments in one place', 'The guest folio, always up to date', 1600, 2560, 320)
shot('t10-flash', f'{out}/screenshots/tablet-10in/02-night-audit-reports.png', 'Night audit and daily numbers', 'Rooms sold, ADR and revenue, ready each day', 1600, 2560, 320)
# feature graphic 1024 x 500
W, H = 1024, 500; g = grad(W, H); d = ImageDraw.Draw(g)
icon = Image.open(os.path.join(out, '..', 'icon-512.png')).convert('RGBA').resize((120, 120)); g.paste(icon, (64, 72), icon)
d.text((208, 80), 'Hotel Desk', font=ImageFont.truetype(FB, 64), fill='white'); d.text((210, 152), 'Front Desk PMS', font=ImageFont.truetype(FR, 30), fill=SOFT)
f1 = ImageFont.truetype(FB, 36); d.text((64, 252), 'Run your front desk', font=f1, fill='white'); d.text((64, 298), 'from your phone or tablet', font=f1, fill='white')
d.text((64, 372), 'Rooms, check-in, housekeeping, night audit.', font=ImageFont.truetype(FR, 21), fill=SOFT)
d.text((64, 430), 'For hotel staff. Hotel login required.', font=ImageFont.truetype(FR, 20), fill=(120, 138, 168))
def dev(path, x, y, w, h, rad):
    im = Image.open(path).convert('RGB'); im = im.crop((0, 0, im.width, int(im.width * h / w))).resize((w, h), Image.LANCZOS)
    m = Image.new('L', (w, h), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], rad, fill=255)
    fr = Image.new('RGB', (w + 16, h + 16), (5, 9, 18)); fm = Image.new('L', fr.size, 0); ImageDraw.Draw(fm).rounded_rectangle([0, 0, fr.size[0] - 1, fr.size[1] - 1], rad + 8, fill=255)
    g.paste(fr, (x - 8, y - 8), fm); g.paste(im, (x, y), m)
dev(os.path.join(raw, 't7-tape.png'), 730, 60, 260, 364, 22)
dev(os.path.join(raw, 'phone-home.png'), 610, 150, 190, 300, 22)
g.save(out + '/feature-graphic-1024x500.png', optimize=True); print('feature', g.size)
