# Makes the launcher icons from the Restaurant Desk mark (../restaurant/assets/logo.svg: navy tile, blue plate ring, white fork and knife).
# Needs rsvg-convert and Pillow. Run from android-restaurant/. Only needed if the logo changes.
import io, os, re, subprocess
from PIL import Image
res = 'app/src/main/res'
svg = open('../restaurant/assets/logo.svg', encoding='utf-8').read()
def draw(s, px):
    return Image.open(io.BytesIO(subprocess.run(['rsvg-convert', '-w', str(px), '-h', str(px)], input=s.encode(), stdout=subprocess.PIPE, check=True).stdout)).convert('RGBA')
for dn, px in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
    os.makedirs(f'{res}/mipmap-{dn}', exist_ok=True)
    draw(svg, px).save(f'{res}/mipmap-{dn}/ic_launcher.png')
    draw(svg.replace('rx="112"', 'rx="256"'), px).save(f'{res}/mipmap-{dn}/ic_launcher_round.png')
# newer Android: the mark without its tile, inside the safe middle circle
mark = re.sub(r'<rect width="512" height="512"[^>]*/>', '', svg)
S = 432; inner = round(S * 66 / 108 * 512 / 366)      # the ring (366 of 512 wide) just fills the safe circle
art = draw(mark, inner)
fg = Image.new('RGBA', (S, S), (0, 0, 0, 0)); fg.paste(art.resize((round(inner * .92),) * 2, Image.LANCZOS), ((S - round(inner * .92)) // 2,) * 2)
os.makedirs(f'{res}/drawable-nodpi', exist_ok=True); fg.save(f'{res}/drawable-nodpi/ic_launcher_foreground.png')
draw(mark, 256).crop((36, 36, 220, 220)).save(f'{res}/drawable-nodpi/mark.png')      # the mark on the app's own screens
