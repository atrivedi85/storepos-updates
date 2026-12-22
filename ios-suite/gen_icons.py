# Makes the pictures in Resources/Assets.xcassets (needs Pillow and rsvg-convert). Run from ios-suite/.
# The mark is the same as the Android app's (android-suite/gen_icons.py): blue tile, white panel with a T,
# three keys for Ledger Desk (green), PdfStudio (purple) and TrivediAI (gold). The app pictures on Home and the
# tab marks are copies of the Android app's too.
import json, os, subprocess, tempfile
from PIL import Image, ImageDraw

A = 'Resources/Assets.xcassets'
S = 1024
BLUE = (31, 95, 191, 255)
INFO = {"author": "xcode", "version": 1}

def put(folder, name, data):
    os.makedirs(os.path.join(A, folder), exist_ok=True)
    with open(os.path.join(A, folder, name), 'w') as f:
        json.dump(data, f, indent=2)

def art():
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); a = ImageDraw.Draw(im)
    a.rounded_rectangle((168, 176, 856, 640), radius=72, fill=(255, 255, 255, 255))
    a.rounded_rectangle((322, 262, 702, 354), radius=22, fill=BLUE)
    a.rounded_rectangle((461, 262, 563, 556), radius=22, fill=BLUE)
    for x, c in [(168, (30, 158, 90)), (428, (124, 92, 255)), (688, (255, 197, 49))]:
        a.rounded_rectangle((x, 704, x + 168, 862), radius=40, fill=c + (255,))
    return im

os.makedirs(A, exist_ok=True)
with open(A + '/Contents.json', 'w') as f: json.dump({"info": INFO}, f, indent=2)

# App icon: one full square, no transparency (the iPhone rounds the corners itself)
os.makedirs(A + '/AppIcon.appiconset', exist_ok=True)
full = Image.new('RGBA', (S, S), BLUE); full.alpha_composite(art())
full.convert('RGB').save(A + '/AppIcon.appiconset/icon-1024.png')
put('AppIcon.appiconset', 'Contents.json', {"images": [{"filename": "icon-1024.png", "idiom": "universal", "platform": "ios", "size": "1024x1024"}], "info": INFO})

# Launch screen and "Opening your apps": the tile, small, on the dark background
tile = Image.new('RGBA', (S, S), (0, 0, 0, 0))
ImageDraw.Draw(tile).rounded_rectangle((0, 0, S - 1, S - 1), radius=230, fill=BLUE)
tile.alpha_composite(art())
os.makedirs(A + '/LaunchMark.imageset', exist_ok=True)
for n in (1, 2, 3):
    tile.resize((112 * n, 112 * n), Image.LANCZOS).save(A + '/LaunchMark.imageset/mark@%dx.png' % n)
put('LaunchMark.imageset', 'Contents.json', {"images": [{"filename": "mark@%dx.png" % n, "idiom": "universal", "scale": "%dx" % n} for n in (1, 2, 3)], "info": INFO})

put('LaunchBackground.colorset', 'Contents.json', {"colors": [{"idiom": "universal", "color": {"color-space": "srgb",
    "components": {"red": "0x0F", "green": "0x15", "blue": "0x22", "alpha": "1.000"}}}], "info": INFO})

def app_picture(name, image):
    os.makedirs(A + '/%s.imageset' % name, exist_ok=True)
    image.resize((256, 256), Image.LANCZOS).save(A + '/%s.imageset/%s.png' % (name, name))
    put(name + '.imageset', 'Contents.json', {"images": [{"filename": name + ".png", "idiom": "universal"}], "info": INFO})

res = '../android-suite/app/src/main/res/drawable-nodpi'
def android_png(name):
    path = os.path.join(res, name)
    if os.path.exists(path): return Image.open(path).convert('RGBA')
    data = subprocess.check_output(['git', 'show', 'origin/trivedi-suite-app:android-suite/app/src/main/res/drawable-nodpi/' + name])
    with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as t: t.write(data)
    return Image.open(t.name).convert('RGBA')

app_picture('AppLedger', android_png('ic_ledger.png'))
app_picture('AppPdf', android_png('ic_pdf.png'))

def svg_png(svg):
    with tempfile.TemporaryDirectory() as d:
        open(d + '/a.svg', 'w').write(svg)
        subprocess.check_call(['rsvg-convert', '-w', '256', '-h', '256', d + '/a.svg', '-o', d + '/a.png'])
        return Image.open(d + '/a.png').convert('RGBA')

app_picture('AppAI', svg_png('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#0B1437"/>'
    '<path fill="#FFC531" d="M32,9l6.8,16.2L55,32l-16.2,6.8L32,55l-6.8,-16.2L9,32l16.2,-6.8z"/></svg>'))

# Tab marks: one colour (the app tints them), the Android app's shapes
TABS = {
    'TabHome': 'M12,3L2,12h3v8h5v-6h4v6h5v-8h3z',
    'TabLedger': 'M19,3H5c-1.1,0 -2,0.9 -2,2v14c0,1.1 0.9,2 2,2h14c1.1,0 2,-0.9 2,-2V5c0,-1.1 -0.9,-2 -2,-2zM17,17H7v-2h10zM14,13H7v-2h7zM17,9H7V7h10z',
    'TabPdf': 'M6,2c-1.1,0 -2,0.9 -2,2v16c0,1.1 0.9,2 2,2h12c1.1,0 2,-0.9 2,-2V8l-6,-6zM13,9V3.5L18.5,9z',
    'TabAI': 'M12,2l2.4,7.6L22,12l-7.6,2.4L12,22l-2.4,-7.6L2,12l7.6,-2.4z',
}
for name, d in TABS.items():
    os.makedirs(A + '/%s.imageset' % name, exist_ok=True)
    with open(A + '/%s.imageset/%s.svg' % (name, name), 'w') as f:
        f.write('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#000" d="%s"/></svg>\n' % d)
    put(name + '.imageset', 'Contents.json', {"images": [{"filename": name + ".svg", "idiom": "universal"}],
        "info": INFO, "properties": {"preserves-vector-representation": True, "template-rendering-intent": "template"}})
print('pictures written')
