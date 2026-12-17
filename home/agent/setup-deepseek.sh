#!/bin/bash
# TrivediAI DeepSeek set-up for the Mac (Dec 16 2026). Safe to run again. Run from the folder that holds the new Trivedi Home files.
#  1. copies the new Trivedi Home files into ~/TrivediHome (trivedi_home.py, code_agent.py)
#  2. keeps the graphics memory setting DeepSeek needs (iogpu.wired_limit_mb=88000) after every restart: a small macOS start-up
#     item, /Library/LaunchDaemons/com.trivedi.gpumem.plist. Putting it there needs YOUR Mac password (asked in the window).
#  3. restarts Trivedi Home. DeepSeek itself starts only when someone picks it in TrivediAI chat.
# Nothing is deleted. Log: the file given as $1 (or setup-deepseek.txt).
S="$(cd "$(dirname "$0")" && pwd)"; D="$HOME/TrivediHome"; LOG="${1:-$S/setup-deepseek.txt}"; : > "$LOG"
say() { echo "$@" | tee -a "$LOG"; }
say "start: $(date)"
say "== 1. Trivedi Home files =="
for f in trivedi_home.py code_agent.py; do cp "$S/$f" "$D/$f" && say "copied $f"; done
say "version: $(grep -m1 '^VERSION' "$D/trivedi_home.py" | cut -c1-60)"
say "== 2. memory setting after restarts =="
P=/Library/LaunchDaemons/com.trivedi.gpumem.plist
if [ -f "$P" ] && grep -q 88000 "$P"; then say "already set up"
else
  echo; echo "Type your Mac password to keep DeepSeek's memory setting after restarts:"
  sudo tee "$P" >/dev/null <<'PL'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.trivedi.gpumem</string>
  <key>ProgramArguments</key><array><string>/usr/sbin/sysctl</string><string>iogpu.wired_limit_mb=88000</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
PL
  sudo chown root:wheel "$P" && sudo chmod 644 "$P" && sudo launchctl bootstrap system "$P" 2>>"$LOG"; say "start-up item added"
fi
say "memory setting now: $(sysctl -n iogpu.wired_limit_mb) MB"
say "== 3. restart =="
launchctl kickstart -k "gui/$(id -u)/com.trivedi.home" >>"$LOG" 2>&1 && say "Trivedi Home restarted"
sleep 4; say "$(tail -2 "$D/home.log" 2>/dev/null)"
say "RESULT: finished $(date)"
