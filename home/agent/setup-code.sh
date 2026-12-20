#!/bin/bash
# TrivediAI Code mode set-up for the Mac (Dec 16 2026). Safe to run again. Run from the folder that holds the new Trivedi Home files.
#  1. copies the new Trivedi Home files into ~/TrivediHome (trivedi_home.py, code_agent.py)
#  2. puts the Mac's own copy of the code in ~/TrivediHome/code/repo (from github.com/atrivedi85/storepos-updates)
#  3. GitHub key: Code mode needs it only for "Make it live". If this Mac cannot send changes to GitHub yet, the window ASKS YOU
#     to paste your GitHub key. What you paste does not show and is never written to the log; it is kept in the Mac's Keychain.
#  4. checks the coding model in Ollama and whether Node is here (for running the safety tests on the Mac), then restarts.
# Nothing is deleted. Everything is written to the log file given as $1 (or setup-code.txt).
S="$(cd "$(dirname "$0")" && pwd)"; D="$HOME/TrivediHome"; C="$D/code"; R="$C/repo"; LOG="${1:-$S/setup-code.txt}"; : > "$LOG"
say() { echo "$@" | tee -a "$LOG"; }
export GIT_TERMINAL_PROMPT=0
say "start: $(date)"

say "== 1. Trivedi Home files =="
for f in trivedi_home.py code_agent.py site_kit.py mem_tools.py load_stats.py; do [ -f "$S/$f" ] && cp "$S/$f" "$D/$f" && say "copied $f"; done
[ -d "$S/site-kit" ] && rm -rf "$D/site-kit" && cp -R "$S/site-kit" "$D/site-kit" && say "copied site-kit (website templates)" 
say "version: $(grep -m1 '^VERSION' "$D/trivedi_home.py" | cut -c1-60)"

say "== 2. the Mac's copy of the code =="
mkdir -p "$C"
if [ -d "$R/.git" ]; then git -C "$R" fetch -q origin main >>"$LOG" 2>&1 && git -C "$R" checkout -q main >>"$LOG" 2>&1 && git -C "$R" reset -q --hard origin/main >>"$LOG" 2>&1 && say "updated"
else git clone -q https://github.com/atrivedi85/storepos-updates.git "$R" >>"$LOG" 2>&1 && say "copied from GitHub" || { say "RESULT: could not get the code from GitHub"; exit 1; }; fi
git -C "$R" config credential.helper osxkeychain
git -C "$R" config credential.https://github.com.username atrivedi85
say "newest change: $(git -C "$R" log -1 --format='%h %cd %s' --date=short | cut -c1-90)"

say "== 3. GitHub key (only for Make it live) =="
can_push() { git -C "$R" push --dry-run -q origin HEAD:main >/dev/null 2>&1; }
if can_push; then say "this Mac can already send changes to GitHub"
else
  for try in 1 2 3; do
    echo; echo "Paste your GitHub key here and press Return (it will not show on the screen):"
    read -rs T; echo
    [ -z "$T" ] && { say "no key pasted"; continue; }
    printf 'protocol=https\nhost=github.com\nusername=atrivedi85\npassword=%s\n\n' "$T" | git -C "$R" credential approve
    unset T
    if can_push; then say "GitHub key works (kept in the Keychain)"; break; fi
    printf 'protocol=https\nhost=github.com\nusername=atrivedi85\n\n' | git -C "$R" credential reject
    say "That key did not work. Check that it is for storepos-updates with Contents: Read and write."
  done
  can_push || say "NOTE: Make it live will not work until a GitHub key is added (run this file again)."
fi

say "== 4. checks =="
if curl -s http://127.0.0.1:11434/api/tags | grep -q 'qwen3-coder-next'; then say "coding model: qwen3-coder-next is installed"; else say "NOTE: qwen3-coder-next is not in Ollama"; fi
NODE=$(command -v node || ls /opt/homebrew/bin/node /usr/local/bin/node 2>/dev/null | head -1)
if [ -n "$NODE" ]; then
  say "Node: $("$NODE" --version) - the safety tests will run on the Mac"
  NPM="$(dirname "$NODE")/npm"; "$NPM" install --prefix "$C/npm-tools" --no-audit --no-fund ws@8 >>"$LOG" 2>&1 && say "test helper installed"
else say "Node is not on this Mac: tests are skipped here (GitHub still runs them before anything is published)"; fi

launchctl kickstart -k "gui/$(id -u)/com.trivedi.home" >>"$LOG" 2>&1 && say "Trivedi Home restarted"
sleep 4; say "$(tail -3 "$D/home.log" 2>/dev/null | grep -v -i 'key\|token')"
say "RESULT: finished $(date)"
