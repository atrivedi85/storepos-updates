# Makes the iPhone/iPad app icon (one 1024x1024 picture with no transparency) from a smaller icon.
# Usage (needs Python + Pillow):  python3 ios-shared/gen_icon.py <source.png> <AppIcon.appiconset folder>
# Hotel Desk:  python3 ios-shared/gen_icon.py hotel/app/icon.png ios-hotel/Sources/Assets.xcassets/AppIcon.appiconset
# PdfStudio:   python3 ios-shared/gen_icon.py pdfstudio/build/icon.png ios-pdfstudio/Sources/Assets.xcassets/AppIcon.appiconset
import json, os, sys
from PIL import Image

src_path, out_dir = sys.argv[1], sys.argv[2]
src = Image.open(src_path).convert("RGBA")
S = 1024
w = src.size[0]
# The source icon has rounded, transparent corners. iOS wants a full square (it rounds the corners itself),
# so paint a background first: a diagonal blend between two colours sampled just inside the top-left and bottom-right.
a = src.getpixel((int(w * 0.12), int(w * 0.12)))[:3]
b = src.getpixel((int(w * 0.88), int(w * 0.88)))[:3]
bg = Image.new("RGB", (S, S))
px = bg.load()
for y in range(S):
    for x in range(S):
        t = (x + y) / (2.0 * (S - 1))
        px[x, y] = tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))
art = src.resize((S, S), Image.LANCZOS)
bg.paste(art, (0, 0), art)
os.makedirs(out_dir, exist_ok=True)
bg.convert("RGB").save(os.path.join(out_dir, "icon-1024.png"))
json.dump({
    "images": [{"filename": "icon-1024.png", "idiom": "universal", "platform": "ios", "size": "1024x1024"}],
    "info": {"author": "xcode", "version": 1},
}, open(os.path.join(out_dir, "Contents.json"), "w"), indent=2)
json.dump({"info": {"author": "xcode", "version": 1}}, open(os.path.join(os.path.dirname(out_dir), "Contents.json"), "w"), indent=2)
print("wrote", out_dir)
