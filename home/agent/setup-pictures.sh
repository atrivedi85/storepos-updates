#!/bin/bash
# TrivediAI Code pictures set-up for the Mac (Dec 16 2026). Safe to run again. No password needed; nothing outside ~/TrivediHome is changed.
#  1. Node (the free program that runs the website on this Mac): the official Node.js for Apple chips from nodejs.org,
#     checked against nodejs.org's own list of checksums, unpacked into ~/TrivediHome/node
#  2. the picture helper (playwright-core, and ws that the website test needs) from npm into ~/TrivediHome/code/npm-tools
#     It uses the Mac's own Google Chrome to take the pictures, so no other browser is downloaded.
#  3. copies the new Trivedi Home files and restarts Trivedi Home
# Everything is written to the log file given as $1 (or setup-pictures.txt).
S="$(cd "$(dirname "$0")" && pwd)"; D="$HOME/TrivediHome"; N="$D/node"; T="$D/code/npm-tools"; LOG="${1:-$S/setup-pictures.txt}"; : > "$LOG"
say() { echo "$@" | tee -a "$LOG"; }
say "start: $(date)"

say "== 1. Node =="
if [ -x "$N/bin/node" ]; then say "already here: $("$N/bin/node" --version)"
else
  BASE="https://nodejs.org/dist/latest-v24.x"; TMP="$(mktemp -d)"
  curl -fsSL "$BASE/SHASUMS256.txt" -o "$TMP/SHASUMS256.txt" || { say "RESULT: could not reach nodejs.org"; exit 1; }
  F=$(grep -o 'node-v[0-9.]*-darwin-arm64.tar.gz' "$TMP/SHASUMS256.txt" | head -1)
  [ -n "$F" ] || { say "RESULT: nodejs.org did not list a Mac version"; exit 1; }
  say "downloading $F (about 50 MB) from nodejs.org"
  curl -fsSL "$BASE/$F" -o "$TMP/$F" || { say "RESULT: download failed"; exit 1; }
  WANT=$(grep " $F\$" "$TMP/SHASUMS256.txt" | cut -d' ' -f1); GOT=$(shasum -a 256 "$TMP/$F" | cut -d' ' -f1)
  [ "$WANT" = "$GOT" ] || { say "RESULT: the download did not match nodejs.org's checksum, so it was NOT installed"; exit 1; }
  say "checksum matches nodejs.org"
  mkdir -p "$N" && tar -xzf "$TMP/$F" -C "$N" --strip-components 1 && rm -rf "$TMP"
  say "installed: $("$N/bin/node" --version)"
fi

say "== 2. picture helper =="
mkdir -p "$T"
PATH="$N/bin:$PATH" "$N/bin/npm" install --prefix "$T" --no-audit --no-fund ws@8 playwright-core >>"$LOG" 2>&1 && say "installed: $(ls "$T/node_modules" | tr '\n' ' ')" || { say "RESULT: could not install the picture helper from npm"; exit 1; }
if [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ]; then say "Google Chrome found (used for the pictures)"
else say "NOTE: Google Chrome is not in Applications, so pictures cannot be taken until it is installed"; fi

say "== 3. Trivedi Home =="
for f in trivedi_home.py code_agent.py; do cp "$S/$f" "$D/$f" && say "copied $f"; done
say "version: $(grep -m1 '^VERSION' "$D/trivedi_home.py" | cut -c1-60)"
launchctl kickstart -k "gui/$(id -u)/com.trivedi.home" >>"$LOG" 2>&1 && say "Trivedi Home restarted"
sleep 4; say "$(tail -2 "$D/home.log" 2>/dev/null | grep -v -i 'key\|token')"
say "RESULT: finished $(date)"
