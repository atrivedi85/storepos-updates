#!/bin/bash
# Puts Trivedi Home in ~/TrivediHome on this Mac and makes it start by itself. Safe to run again (keeps config.json and data).
# Run from this folder:  bash install.sh
set -e
D="$HOME/TrivediHome"
mkdir -p "$D/data"
cp "$(dirname "$0")/trivedi_home.py" "$D/"
if [ ! -f "$D/config.json" ]; then
  sed "s|~/TrivediHome|$D|" "$(dirname "$0")/config.example.json" > "$D/config.json"
  chmod 600 "$D/config.json"
  echo "Made $D/config.json. Put the key from trivedipos.com/studio in it, then run this again."
  exit 0
fi
chmod 600 "$D/config.json"
P="$HOME/Library/LaunchAgents/com.trivedi.home.plist"
mkdir -p "$HOME/Library/LaunchAgents"
sed "s|HOME_DIR|$D|g" "$(dirname "$0")/com.trivedi.home.plist" > "$P"
launchctl unload "$P" 2>/dev/null || true
launchctl load "$P"
echo "Trivedi Home is running. Look at trivedipos.com/studio: it should say 'Your Mac is connected'. Log: $D/home.log"
