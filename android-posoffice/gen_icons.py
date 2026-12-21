# Makes the Back Office icon from the Store POS icon (../source/app/icon.png): same blue tile and white screen, and the three keys become a small rising chart.
# Writes icon.png and the launcher icons. Needs Pillow. Run from android-posoffice/. Only needed if the icon changes.
import os
from PIL import Image, ImageDraw
res = 'app/src/main/res'
base = Image.open('../source/app/icon.png').convert('RGBA')
d = ImageDraw.Draw(base)
d.rectangle((40, 156, 216, 226), fill=(31, 95, 191, 255))          # wipe the three keys (same blue as the tile)
for x, h, c in [(52, 26, (30, 158, 90)), (100, 44, (217, 139, 18)), (148, 62, (255, 255, 255))]:   # three rising bars, base line at y=222
    d.rounded_rectangle((x, 222 - h, x + 40, 222), radius=6, fill=c + (255,))
base.save('icon.png')
os.makedirs('play', exist_ok=True); base.resize((512, 512), Image.LANCZOS).save('play/icon-512.png')
for dn, px in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
    os.makedirs(f'{res}/mipmap-{dn}', exist_ok=True)
    base.resize((px, px), Image.LANCZOS).save(f'{res}/mipmap-{dn}/ic_launcher.png')
    base.resize((px, px), Image.LANCZOS).save(f'{res}/mipmap-{dn}/ic_launcher_round.png')
os.makedirs(f'{res}/drawable-nodpi', exist_ok=True)
S = 432; inner = round(S * 66 / 108 * 1.12)
art = base.resize((inner, inner), Image.LANCZOS)
fg = Image.new('RGBA', (S, S), (0, 0, 0, 0)); fg.paste(art, ((S - inner) // 2, (S - inner) // 2), art)
fg.save(f'{res}/drawable-nodpi/ic_launcher_foreground.png')
