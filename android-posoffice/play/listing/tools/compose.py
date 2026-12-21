# Puts a plain-words caption band on each raw picture, and draws the feature graphic and the 512 icon (same look as Hotel Desk's compose.py).
#   python3 android-posoffice/play/listing/tools/compose.py /tmp/po-raw android-posoffice/play/listing
import sys, os
from PIL import Image, ImageDraw, ImageFont
raw, out = sys.argv[1], sys.argv[2]
FB = '/usr/share/fonts/opentype/inter/Inter-Bold.otf'; FR = '/usr/share/fonts/opentype/inter/Inter-Regular.otf'; POP = '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf'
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
def shot(rawname, outpath, title, sub, W=1080, H=1920, band=300):
    im = Image.open(os.path.join(raw, rawname + '.png')).convert('RGB'); assert im.size == (W, H - band), (rawname, im.size)
    c = Image.new('RGB', (W, H)); c.paste(grad(W, band), (0, 0)); c.paste(im, (0, band)); d = ImageDraw.Draw(c)
    m = int(W * 0.075); fs = 70
    while True:
        f = ImageFont.truetype(FB, fs); L = wrap(d, title, f, W - 2 * m)
        if len(L) <= 2: break
        fs -= 2
    lh = int(fs * 1.12); y = (band - lh * len(L) - 54) // 2 + 8
    d.rectangle([m, y - 26, m + 90, y - 18], fill=BLUE)
    for ln in L: d.text((m, y), ln, font=f, fill='white'); y += lh
    d.text((m, y + 8), sub, font=ImageFont.truetype(FR, 34), fill=SOFT)
    assert d.textlength(sub, font=ImageFont.truetype(FR, 34)) <= W - 2 * m, sub
    c.save(outpath, optimize=True); print(outpath, c.size)
os.makedirs(out + '/screenshots/phone', exist_ok=True)
for r, n, t, s in [('today', '01-today', "Today's sales at a glance", 'Totals, cash and card, best sellers'),
                   ('sales', '02-sales-history', 'Look through past sales', 'Search by receipt number or item'),
                   ('sale-detail', '03-sale-detail', 'Open any sale', 'Every item, tax and total'),
                   ('low-stock', '04-low-stock', 'Know what is running low', 'Items at or below their alert level'),
                   ('price', '05-price-change', 'Change prices and stock', 'Your registers get it like any other edit'),
                   ('ask', '06-ask-store-pos', 'Ask Store POS', 'Type a change, check it, then tap Yes'),
                   ('reports', '07-reports', 'Reports in your pocket', 'Today, yesterday, this week or this month'),
                   ('widget', '08-widget-settings', 'A home screen widget, your way', 'You choose which numbers it shows')]:
    shot(r, f'{out}/screenshots/phone/{n}.png', t, s)
# icon 512: the app icon (../../../gen_icons.py) redrawn at 4x and scaled down so the edges are sharp; full square, Play rounds it itself
K = 8; blue = (31, 95, 191)
ic = Image.new('RGB', (256 * K, 256 * K), blue); d = ImageDraw.Draw(ic)
box = lambda b, r, c: d.rounded_rectangle([v * K for v in b], radius=r * K, fill=c)
box((40, 60, 216, 150), 16, 'white')
for x, h, c in [(52, 26, (30, 158, 90)), (100, 44, (217, 139, 18)), (148, 62, (255, 255, 255))]: box((x, 222 - h, x + 40, 222), 6, c)
size = 100
while ImageDraw.Draw(ic).textbbox((0, 0), 'POS', font=ImageFont.truetype(POP, size * K))[2] - ImageDraw.Draw(ic).textbbox((0, 0), 'POS', font=ImageFont.truetype(POP, size * K))[0] > 120 * K: size -= 1
d.text((128 * K, 108 * K), 'POS', font=ImageFont.truetype(POP, size * K), fill=blue, anchor='mm')
ic = ic.resize((512, 512), Image.LANCZOS).convert('RGBA'); ic.save(out + '/icon-512.png', optimize=True)
# feature graphic 1024 x 500
W, H = 1024, 500; g = grad(W, H); d = ImageDraw.Draw(g)
small = ic.resize((112, 112), Image.LANCZOS); m = Image.new('L', small.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, 111, 111], 24, fill=255); g.paste(small, (64, 64), m)
d.text((200, 70), 'Store POS', font=ImageFont.truetype(FB, 58), fill='white'); d.text((202, 138), 'Back Office', font=ImageFont.truetype(FR, 32), fill=SOFT)
f1 = ImageFont.truetype(FB, 36); d.text((64, 236), 'Check your store', font=f1, fill='white'); d.text((64, 282), 'from your phone', font=f1, fill='white')
d.text((64, 362), 'Sales, stock, prices and reports.', font=ImageFont.truetype(FR, 22), fill=SOFT)
d.text((64, 428), 'For retail stores that use Store POS.', font=ImageFont.truetype(FR, 20), fill=(120, 138, 168))
def dev(name, x, y, w, h, rad):
    im = Image.open(os.path.join(raw, name + '.png')).convert('RGB'); im = im.crop((0, 0, im.width, min(im.height, int(im.width * h / w)))).resize((w, h), Image.LANCZOS)
    m = Image.new('L', (w, h), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], rad, fill=255)
    fr = Image.new('RGB', (w + 14, h + 14), (5, 9, 18)); fm = Image.new('L', fr.size, 0); ImageDraw.Draw(fm).rounded_rectangle([0, 0, w + 13, h + 13], rad + 7, fill=255)
    g.paste(fr, (x - 7, y - 7), fm); g.paste(im, (x, y), m)
dev('low-stock', 772, 46, 220, 330, 18)
dev('today', 540, 100, 240, 360, 20)
g.save(out + '/feature-graphic.png', optimize=True); print('feature', g.size)
