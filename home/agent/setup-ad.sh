#!/bin/bash
# TrivediAI Ad Maker set-up for the Mac (Dec 16 2026). Safe to run again. Run from the folder that holds the new Trivedi Home files.
#  1. copies the new Trivedi Home files into ~/TrivediHome (trivedi_home.py, tts.py, caption.swift)
#  2. builds the caption tool with Apple's own Swift (draws Gujarati / Hindi / English captions with macOS's text engine)
#  3. makes a private Python 3.12 in ~/TrivediHome/venv (with uv) and installs the voice program and ffmpeg into it:
#     torch, soundfile, imageio-ffmpeg (ffmpeg), parler-tts (github.com/huggingface/parler-tts)
#  4. Hugging Face: the voice model (ai4bharat/indic-parler-tts) needs your free Hugging Face account and its terms accepted
#     once. If this Mac is not signed in yet, the window ASKS YOU to paste your access key. Only you type it; it is kept by
#     Hugging Face's own tool on this Mac.
#  5. downloads the voice model, speaks one Gujarati test line, and restarts Trivedi Home.
# Nothing is deleted. Everything is written to the log file given as $1 (or setup-ad.txt).
S="$(cd "$(dirname "$0")" && pwd)"; D="$HOME/TrivediHome"; LOG="${1:-$S/setup-ad.txt}"; : > "$LOG"
say() { echo "$@" | tee -a "$LOG"; }
mkdir -p "$D/bin"
say "start: $(date)   free disk: $(df -h "$HOME" | tail -1 | awk '{print $4}')"

say "== 1. Trivedi Home files =="
for f in trivedi_home.py code_agent.py tts.py caption.swift; do cp "$S/$f" "$D/$f" && say "copied $f"; done
say "version: $(grep -m1 '^VERSION' "$D/trivedi_home.py")"

say "== 2. caption tool =="
if swiftc -O "$D/caption.swift" -o "$D/bin/caption" >>"$LOG" 2>&1; then
  "$D/bin/caption" --text "ઉના → જૂનાગઢ · Fast. Safe." --width 1080 --height 1920 --out "$(dirname "$LOG")/caption-test.png" >>"$LOG" 2>&1 && say "caption tool works (caption-test.png)" || say "caption tool built but the test failed (ads still work, without captions)"
else say "could not build the caption tool (ads still work, without captions)"; fi

say "== 3. private Python and the voice program (a few minutes) =="
UV="$(command -v uv || true)"
if [ -z "$UV" ]; then python3 -m pip install --user --quiet uv >>"$LOG" 2>&1; UV="$(python3 -c 'import site,os;print(os.path.join(site.USER_BASE,"bin","uv"))')"; fi
[ -x "$UV" ] || { say "RESULT: could not install uv (Python installer)"; exit 1; }
[ -x "$D/venv/bin/python" ] || "$UV" venv --python 3.12 "$D/venv" >>"$LOG" 2>&1 || { say "RESULT: could not make the private Python"; exit 1; }
"$UV" pip install --python "$D/venv/bin/python" torch soundfile imageio-ffmpeg "huggingface_hub[cli]" "git+https://github.com/huggingface/parler-tts.git" >>"$LOG" 2>&1 || { say "RESULT: could not install the voice program"; exit 1; }
# sentencepiece's newest release needs a newer protobuf than parler-tts pulls in ("cannot import name 'runtime_version'")
"$UV" pip install --python "$D/venv/bin/python" --upgrade "protobuf>=5.28" >>"$LOG" 2>&1 \
  || "$UV" pip install --python "$D/venv/bin/python" "sentencepiece==0.2.0" >>"$LOG" 2>&1
"$D/venv/bin/python" -c 'from sentencepiece import sentencepiece_model_pb2' >>"$LOG" 2>&1 && say "sentencepiece and protobuf fit together" || say "warning: sentencepiece / protobuf still do not fit"
FF="$("$D/venv/bin/python" -c 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())' 2>>"$LOG")"
[ -x "$FF" ] && ln -sf "$FF" "$D/bin/ffmpeg" && say "ffmpeg: $("$D/bin/ffmpeg" -version 2>&1 | head -1)" || { say "RESULT: ffmpeg is missing"; exit 1; }

say "== 4. Hugging Face sign-in =="
HF="$D/venv/bin/hf"; [ -x "$HF" ] || HF="$D/venv/bin/huggingface-cli"
if "$D/venv/bin/python" -c 'from huggingface_hub import whoami; whoami()' >/dev/null 2>&1; then say "already signed in to Hugging Face"
else
  echo; echo ">>> Paste your Hugging Face access key below (huggingface.co > Settings > Access Tokens, a 'Read' key), then press Return."
  echo ">>> First accept the terms on https://huggingface.co/ai4bharat/indic-parler-tts while signed in."
  "$HF" auth login 2>/dev/null || "$HF" login
  "$D/venv/bin/python" -c 'from huggingface_hub import whoami; print("signed in as", whoami()["name"])' >>"$LOG" 2>&1 && say "signed in to Hugging Face" || { say "RESULT: not signed in to Hugging Face; run this file again"; exit 1; }
fi

say "== 5. voice model and a test line =="
"$D/venv/bin/python" -c 'from huggingface_hub import snapshot_download; print(snapshot_download("ai4bharat/indic-parler-tts"))' >>"$LOG" 2>&1 || { say "RESULT: could not download the voice model. Did you accept its terms on huggingface.co?"; exit 1; }
T="$(mktemp -d)"; printf '{"voice": "Neha", "lines": ["ફ્લાયફાસ્ટ સાથે તમારું પાર્સલ ઝડપથી અને સલામત રીતે મોકલો."]}' > "$T/lines.json"
T0=$(date +%s); "$D/venv/bin/python" "$D/tts.py" "$T/lines.json" "$T" >>"$LOG" 2>&1
if [ -f "$T/line1.wav" ]; then cp "$T/line1.wav" "$(dirname "$LOG")/voice-test.wav"; say "voice works: test line in $(( $(date +%s) - T0 )) s (voice-test.wav)"; else say "RESULT: the voice test did not work (see above)"; exit 1; fi

launchctl kickstart -k "gui/$(id -u)/com.trivedi.home" >>"$LOG" 2>&1 && say "Trivedi Home restarted"
say "RESULT: finished $(date)"
