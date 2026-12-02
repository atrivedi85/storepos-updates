# Re-creates the launcher icons from hotel/app/icon.png (needs Pillow). Run from android-hotel/. Only needed if the icon changes.
import os
from PIL import Image
res = 'app/src/main/res'
src = Image.open('../hotel/app/icon.png').convert('RGBA')
for d, px in [('mdpi',48),('hdpi',72),('xhdpi',96),('xxhdpi',144),('xxxhdpi',192)]:
    os.makedirs(f'{res}/mipmap-{d}', exist_ok=True)
    src.resize((px,px), Image.LANCZOS).save(f'{res}/mipmap-{d}/ic_launcher.png')
    src.resize((px,px), Image.LANCZOS).save(f'{res}/mipmap-{d}/ic_launcher_round.png')
# adaptive icon: blue background (ic_launcher_background.xml) + the icon's white screen and coloured keys, kept inside the 66dp safe zone of 108dp
os.makedirs(f'{res}/drawable-nodpi', exist_ok=True)
S = 432; inner = round(S * 66 / 108 * 1.12)   # the artwork has its own margin, so draw it a little larger
art = src.resize((inner, inner), Image.LANCZOS)
fg = Image.new('RGBA', (S, S), (0, 0, 0, 0))
fg.paste(art, ((S - inner)//2, (S - inner)//2), art)
fg.save(f'{res}/drawable-nodpi/ic_launcher_foreground.png')
