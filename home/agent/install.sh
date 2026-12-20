#!/bin/bash
# Puts Trivedi Home in ~/TrivediHome on this Mac and makes it start by itself. Safe to run again (keeps config.json and data).
# Run from this folder:  bash install.sh     (it asks for the key from trivedipos.com/studio the first time)
set -e
S="$(cd "$(dirname "$0")" && pwd)"
D="$HOME/TrivediHome"
mkdir -p "$D/data"
[ "$S" = "$D" ] || for f in trivedi_home.py code_agent.py tts.py caption.swift site_kit.py mem_tools.py load_stats.py; do if [ -f "$S/$f" ]; then cp "$S/$f" "$D/"; fi; done
[ "$S" = "$D" ] || { [ -d "$S/site-kit" ] && rm -rf "$D/site-kit" && cp -R "$S/site-kit" "$D/site-kit"; } || true   # website starter templates (site_kit.py finds them next to itself)   # tts.py, caption.swift: Ad Maker (setup-ad.sh sets those up)
[ -f "$D/config.json" ] || sed "s|~/TrivediHome|$D|" "$S/config.example.json" > "$D/config.json"
chmod 600 "$D/config.json"
haskey() { /usr/bin/python3 -c 'import json,re,sys; sys.exit(0 if re.fullmatch(r"[a-f0-9]{64}", json.load(open(sys.argv[1])).get("key") or "") else 1)' "$D/config.json"; }
PAIR=""
if ! haskey || [ "$1" = "--new-key" ]; then
  # This Mac makes its own key. It is saved only in config.json here (never shown). The website gets just the key's fingerprint,
  # and only after the owner presses Connect on the page that opens.
  PAIR="$(/usr/bin/python3 -c 'import hashlib,json,secrets,sys; p=sys.argv[1]; c=json.load(open(p)); k=secrets.token_hex(32); c["key"]=k; json.dump(c,open(p,"w"),indent=2); print(hashlib.sha256(k.encode()).hexdigest())' "$D/config.json")"
  if ! haskey; then echo "Could not make the key. Tell Claude what this window says."; exit 1; fi
fi
P="$HOME/Library/LaunchAgents/com.trivedi.home.plist"
mkdir -p "$HOME/Library/LaunchAgents"
sed "s|HOME_DIR|$D|g" "$S/com.trivedi.home.plist" > "$P"
launchctl unload "$P" 2>/dev/null || true
launchctl load "$P"
if [ -n "$PAIR" ]; then
  echo
  echo "One click left: a page on trivedipos.com is opening in your browser. Sign in if it asks, then press Connect."
  open "$(/usr/bin/python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("server","https://trivedipos.com").rstrip("/"))' "$D/config.json")/studio/#pair=$PAIR" 2>/dev/null || echo "Open trivedipos.com/studio/#pair=$PAIR in your browser."
fi
echo
echo "Done. Trivedi Home is running. Look at trivedipos.com/studio: it should say 'Your Mac is connected' within a minute."
echo "Log: $D/home.log"
