#!/bin/bash
# American English voice for TrivediAI ads (Dec 17 2026). Safe to run again. No password needed; only ~/TrivediHome changes.
#  1. installs Kokoro (hexgrad/Kokoro-82M, Apache 2.0, about 330 MB with its English helper) into the private Python ~/TrivediHome/venv
#  2. copies the new Trivedi Home files (tts.py, trivedi_home.py, code_agent.py) and restarts Trivedi Home
#  3. makes two short samples in the Trivedi AI folder: "American voice sample - man.wav" and "... - woman.wav"
S="$(cd "$(dirname "$0")" && pwd)"; D="$HOME/TrivediHome"; LOG="${1:-$S/setup-voice.txt}"; OUT="$(dirname "$S")"; : > "$LOG"
say() { echo "$@" | tee -a "$LOG"; }
say "start: $(date)"
[ -x "$D/venv/bin/python" ] || { say "RESULT: the Ad Maker is not set up on this Mac yet (run file 15 first)"; exit 1; }
UV="$(command -v uv || true)"; [ -n "$UV" ] || UV="$(python3 -c 'import site,os;print(os.path.join(site.USER_BASE,"bin","uv"))' 2>/dev/null)"
say "== 1. Kokoro (American English voice) =="
if [ -x "$UV" ]; then "$UV" pip install --python "$D/venv/bin/python" "kokoro>=0.9" "misaki[en]" soundfile >>"$LOG" 2>&1
else "$D/venv/bin/python" -m pip install --quiet "kokoro>=0.9" "misaki[en]" soundfile >>"$LOG" 2>&1; fi \
  && say "installed: $("$D/venv/bin/python" -c 'import kokoro;print("kokoro", getattr(kokoro,"__version__",""))' 2>>"$LOG")" || { say "RESULT: could not install Kokoro"; exit 1; }
# Kokoro reads English with spaCy's small English dictionary; spaCy fetches it with pip, which this private Python did not have
if [ -x "$UV" ]; then "$UV" pip install --python "$D/venv/bin/python" pip >>"$LOG" 2>&1; fi
"$D/venv/bin/python" -c 'import en_core_web_sm' >/dev/null 2>&1 || "$D/venv/bin/python" -m spacy download en_core_web_sm >>"$LOG" 2>&1
"$D/venv/bin/python" -c 'import en_core_web_sm' >/dev/null 2>&1 && say "English dictionary (spaCy en_core_web_sm) ready" || say "warning: the English dictionary could not be installed"
say "== 2. Trivedi Home =="
for f in tts.py trivedi_home.py code_agent.py; do cp "$S/$f" "$D/$f" && say "copied $f"; done
say "version: $(grep -m1 '^VERSION' "$D/trivedi_home.py" | cut -c1-40)"
say "== 3. samples (the first run downloads the voice from Hugging Face) =="
T="$(mktemp -d)"
for who in man woman; do
  printf '{"who":"%s","lang":"en","lines":["Welcome to Lawman Tactical, Evansville'"'"'s premier indoor shooting range. Call 812-602-5522 and book your free tour today."]}' "$who" > "$T/$who.json"
  if "$D/venv/bin/python" "$D/tts.py" "$T/$who.json" "$T/$who" >>"$LOG" 2>&1 && [ -f "$T/$who/line1.wav" ]; then cp "$T/$who/line1.wav" "$OUT/American voice sample - $who.wav" && say "sample made: American voice sample - $who.wav"
  else say "warning: the $who sample could not be made (see the log)"; fi
done
launchctl kickstart -k "gui/$(id -u)/com.trivedi.home" >>"$LOG" 2>&1 && say "Trivedi Home restarted"
sleep 4; say "$(tail -1 "$D/home.log" 2>/dev/null | grep -v -i 'key\|token')"
say "RESULT: finished $(date)"
