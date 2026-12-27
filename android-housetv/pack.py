"""Signs the app with the owner's own key (kept only on Claude's side): pack.py IN.apk OUT.apk KEYSTORE PASSWORD [WORDFILE [HOMEFILE]]
The app has no house in it (that comes from the owner's Home Assistant after sign-in). WORDFILE holds the word the app says to
trivedipos.com when it asks for an update; it goes into the app as assets/house/channel.txt and is never put in the repo."""
import os, subprocess, sys, zipfile
src, out, ks, pw = sys.argv[1:5]
word = open(sys.argv[5]).read().strip() if len(sys.argv) > 5 else ''
home = open(sys.argv[6]).read().strip() if len(sys.argv) > 6 else ''   # {"address":..., "away":...}: where this household's Home Assistant is
with zipfile.ZipFile(src) as i, zipfile.ZipFile(out, 'w') as o:
    for e in i.infolist():
        n = e.filename
        if n.startswith('META-INF/') and n.endswith(('.SF', '.RSA', '.MF', '.DSA')): continue
        if n in ('assets/house/channel.txt', 'assets/house/home.json'): continue
        o.writestr(e, i.read(n), compress_type=e.compress_type)
    if word: o.writestr('assets/house/channel.txt', word, zipfile.ZIP_DEFLATED)
    if home: o.writestr('assets/house/home.json', home, zipfile.ZIP_DEFLATED)
    private = [n for n in o.namelist() if n.startswith('assets/house/') and n.endswith(('.glb', '.webp', 'config.json'))]
    assert not private, 'the house must not be inside the app: ' + ', '.join(private)
subprocess.run(['jarsigner', '-keystore', ks, '-storepass:env', 'KSPW', '-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256', out, 'house'], check=True, env={**os.environ, 'KSPW': pw}, stdout=subprocess.DEVNULL)
print('signed', os.path.getsize(out))
