"""Puts the private house pack into the app and signs it again: pack.py IN.apk PACKDIR OUT.apk KEYSTORE PASSWORD
The page (index.html, app.js, font) is taken from this folder. The pack is never put in the repo."""
import os, subprocess, sys, zipfile
src, pack, out, ks, pw = sys.argv[1:6]
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'app/src/main/assets/house')
new = {f: os.path.join(here, f) for f in ('index.html', 'app.js', 'detect.js', 'h3d.js')}
new.update({f: os.path.join(pack, f) for f in sorted(os.listdir(pack))})
A = 'assets/house/'
with zipfile.ZipFile(src) as i, zipfile.ZipFile(out, 'w') as o:
    for e in i.infolist():
        n = e.filename
        if n.startswith('META-INF/') and n.endswith(('.SF', '.RSA', '.MF', '.DSA')): continue
        if n.startswith(A) and n[len(A):] in new: continue
        o.writestr(e, i.read(n), compress_type=e.compress_type)
    for f, p in new.items():
        o.write(p, A + f, zipfile.ZIP_STORED if f.endswith(('.webp', '.woff2')) else zipfile.ZIP_DEFLATED)
subprocess.run(['jarsigner', '-keystore', ks, '-storepass:env', 'KSPW', '-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256', out, 'house'], check=True, env={**os.environ, 'KSPW': pw}, stdout=subprocess.DEVNULL)
print('packed', len(new), 'files', os.path.getsize(out))
