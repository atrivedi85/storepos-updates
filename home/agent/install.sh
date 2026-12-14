#!/bin/bash
# Puts Trivedi Home in ~/TrivediHome on this Mac and makes it start by itself. Safe to run again (keeps config.json and data).
# Run from this folder:  bash install.sh     (it asks for the key from trivedipos.com/studio the first time)
set -e
S="$(cd "$(dirname "$0")" && pwd)"
D="$HOME/TrivediHome"
mkdir -p "$D/data"
[ "$S" = "$D" ] || cp "$S/trivedi_home.py" "$D/"
[ -f "$D/config.json" ] || sed "s|~/TrivediHome|$D|" "$S/config.example.json" > "$D/config.json"
chmod 600 "$D/config.json"
haskey() { /usr/bin/python3 -c 'import json,re,sys; sys.exit(0 if re.fullmatch(r"[a-f0-9]{64}", json.load(open(sys.argv[1])).get("key") or "") else 1)' "$D/config.json"; }
if ! haskey; then
  echo
  echo "Open trivedipos.com/studio, press 'Make the key', press 'Copy key'."
  printf "Then paste the key here and press Return: "
  read -r KEY < /dev/tty
  KEY="$(printf '%s' "$KEY" | tr -d '[:space:]')"
  KEY="$KEY" /usr/bin/python3 -c 'import json,os,sys; p=sys.argv[1]; c=json.load(open(p)); c["key"]=os.environ["KEY"]; json.dump(c,open(p,"w"),indent=2)' "$D/config.json"
  if ! haskey; then echo "That does not look like the key (it is 64 letters and numbers). Run this again and paste it once more."; exit 1; fi
fi
P="$HOME/Library/LaunchAgents/com.trivedi.home.plist"
mkdir -p "$HOME/Library/LaunchAgents"
sed "s|HOME_DIR|$D|g" "$S/com.trivedi.home.plist" > "$P"
launchctl unload "$P" 2>/dev/null || true
launchctl load "$P"
echo
echo "Done. Trivedi Home is running. Look at trivedipos.com/studio: it should say 'Your Mac is connected' within a minute."
echo "Log: $D/home.log"
