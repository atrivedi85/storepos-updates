# The "Trivedi" icon, in the family of the Store POS icon (blue tile, white panel, three coloured keys): a bold T on the panel,
# and the keys are the three apps: Ledger Desk (green), PdfStudio (purple), TrivediAI (gold). Needs Pillow. Run from android-suite/.
import os
from PIL import Image, ImageDraw

S = 1024
def mark(size, scale=1.0, tile=True):
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if tile: d.rounded_rectangle((32, 32, 992, 992), radius=200, fill=(31, 95, 191, 255))
    art = Image.new('RGBA', (S, S), (0, 0, 0, 0)); a = ImageDraw.Draw(art)
    a.rounded_rectangle((168, 176, 856, 640), radius=72, fill=(255, 255, 255, 255))
    a.rounded_rectangle((322, 262, 702, 354), radius=22, fill=(31, 95, 191, 255))      # T bar
    a.rounded_rectangle((461, 262, 563, 556), radius=22, fill=(31, 95, 191, 255))      # T stem
    for x, c in [(168, (30, 158, 90)), (428, (124, 92, 255)), (688, (255, 197, 49))]:
        a.rounded_rectangle((x, 704, x + 168, 862), radius=40, fill=c + (255,))
    if scale != 1.0:
        n = round(S * scale); small = art.resize((n, n), Image.LANCZOS)
        art = Image.new('RGBA', (S, S), (0, 0, 0, 0)); art.paste(small, ((S - n) // 2, (S - n) // 2), small)
    im.alpha_composite(art)
    return im.resize((size, size), Image.LANCZOS)

mark(512).save('icon.png')
os.makedirs('play/listing', exist_ok=True)
# Play wants a full square (it rounds the corners itself)
full = Image.new('RGBA', (512, 512), (31, 95, 191, 255)); full.alpha_composite(mark(512, tile=False)); full.save('play/listing/icon-512.png')
res = 'app/src/main/res'
os.makedirs(res + '/drawable-nodpi', exist_ok=True)
mark(432, scale=0.72, tile=False).save(res + '/drawable-nodpi/ic_launcher_foreground.png')   # inside the adaptive icon's safe area
