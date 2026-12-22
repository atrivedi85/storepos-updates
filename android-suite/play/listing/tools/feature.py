# The 1024x500 feature graphic (no transparency), from the app icon and two of the framed phone screens' raw parts.
#   python3 android-suite/play/listing/tools/feature.py   (after make-shots.mjs)
import os
from PIL import Image, ImageDraw, ImageFont
OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FB = '/usr/share/fonts/opentype/inter/Inter-Bold.otf'; FR = '/usr/share/fonts/opentype/inter/Inter-Regular.otf'
W, H = 1024, 500
g = Image.new('RGB', (W, H), (16, 18, 23)); d = ImageDraw.Draw(g)
icon = Image.open(OUT + '/icon-512.png').convert('RGB').resize((104, 104), Image.LANCZOS)
def rounded(size, r):
    m = Image.new('L', size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], r, fill=255); return m
g.paste(icon, (64, 72), rounded(icon.size, 24))
d.text((192, 90), 'Trivedi', font=ImageFont.truetype(FB, 58), fill=(236, 238, 243))
d.rectangle([64, 224, 128, 230], fill=(242, 184, 75))
f = ImageFont.truetype(FB, 38)
d.text((64, 254), 'Your books, PDFs', font=f, fill=(236, 238, 243)); d.text((64, 302), 'and AI assistant', font=f, fill=(236, 238, 243))
d.text((64, 382), 'Ledger Desk, PdfStudio and TrivediAI', font=ImageFont.truetype(FR, 22), fill=(153, 161, 176))
def screen(name, x, y, w):
    # the screen part of a framed phone picture (below the caption)
    im = Image.open(OUT + '/screenshots/phone/' + name).convert('RGB').crop((42, 290, 1038, 1878))
    im = im.resize((w, int(im.height * w / im.width)), Image.LANCZOS)
    g.paste((51, 56, 69), (x - 2, y - 2, x + w + 2, y + im.height + 2), rounded((w + 4, im.height + 4), 20))
    g.paste(im, (x, y), rounded(im.size, 18))
screen('02-books.png', 560, 92, 196)
screen('05-pdfhome.png', 782, 48, 196)
g.save(OUT + '/feature-graphic-1024x500.png', optimize=True); print(g.size, g.mode)
