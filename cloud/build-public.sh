#!/usr/bin/env bash
# Builds the website that ships with the Cloud Sync server (used by Cloudflare's Git build, root directory: cloud).
#   /       home page (cloud/site)
#   /pos/   Store POS back office (the POS screens + web-shim.js)
#   /v1/... Cloud Sync (the Worker itself)
set -e
cd "$(dirname "$0")"
rm -rf public && mkdir -p public/pos/lib
cp -r site/. public/
cp ../source/app/index.html ../source/app/web-shim.js ../source/app/android-shim.js ../source/app/package.json ../source/app/icon.png ../source/app/askpos.js public/pos/
cp ../source/app/lib/pdf.js ../source/app/lib/pdf.worker.js public/pos/lib/
cp site/pweye.js public/pos/pweye.js   # the eye on password boxes (one source of truth: cloud/site/pweye.js)
cp ../source/app/icon.png public/icon.png
# Ledger Desk (trivedipos.com/books)
mkdir -p public/books && cp -r ../ledger/app/. public/books/
# Ledger Desk AI: the AI PC program and its version file, so the AI PC can update itself (trivedipos.com/ai-pc/version.json)
# (left out when the file is not there, as in the trimmed copy TrivediAI Code's picture test builds)
if [ -f ../ledger/ai-pc/ledger-desk-ai.js ] && command -v node >/dev/null; then
mkdir -p public/ai-pc && cp ../ledger/ai-pc/ledger-desk-ai.js public/ai-pc/
node -e 'const fs=require("fs"),b=fs.readFileSync("public/ai-pc/ledger-desk-ai.js"),v=Number(/^const PROGRAM_VERSION = (\d+);/m.exec(b)[1]);fs.writeFileSync("public/ai-pc/version.json",JSON.stringify({version:v,file:"ledger-desk-ai.js",size:b.length,sha256:require("crypto").createHash("sha256").update(b).digest("hex")}))'
fi
# Hotel Desk (trivedipos.com/hotel)
mkdir -p public/hotel && cp -r ../hotel/app/. public/hotel/
# Shop Schedule & Bonus, web version (trivedipos.com/shop): the same pages as the Android app; numbers stay in the visitor's browser
mkdir -p public/shop && cp -r ../shopbonus/app/. public/shop/
# Apps button (the nine-dots app switcher) was REMOVED on the owner's request (Dec 15 2026) — no longer injected into any app page.
# Trivedi account button (same piece, top-right, on every page). The home page, /download and /account already include it.
# Not on /math (Kid Quest): the kids' game needs no sign-in and makes no server calls.
for f in public/pos/index.html public/books/index.html public/office/index.html public/ai/index.html; do
  [ -f "$f" ] && sed -i.bak 's#</body>#<script src="/account-bar.js" defer></script></body>#' "$f" && rm -f "$f.bak"   # .bak form works on Linux and on the Mac (TrivediAI Code pictures)
done
# The same back office under a plainer address (owner, Dec 26 2026): trivedipos.com/backoffice. /pos stays for the phone apps and old bookmarks.
rm -rf public/backoffice && cp -r public/pos public/backoffice
printf 'User-agent: *\nAllow: /$\nDisallow: /pos/\nDisallow: /backoffice/\nDisallow: /books/\nDisallow: /math/\nDisallow: /shop/\nDisallow: /office/\nDisallow: /restaurant/office/\nDisallow: /restaurant/link\nDisallow: /restaurant/dl/\nAllow: /hotel/book/\nDisallow: /hotel/\nDisallow: /api/\nDisallow: /v1/\nDisallow: /account\n' > public/robots.txt
echo "website ready: $(find public -type f | wc -l) files"
