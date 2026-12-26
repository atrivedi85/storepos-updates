#!/bin/bash
# Puts the My House helper in ~/TrivediHome/house on this Mac and makes it start by itself. Safe to run again (keeps the key).
# It does not touch Trivedi Home, Ollama or anything else in ~/TrivediHome.
set -e
D="$HOME/TrivediHome/house"; mkdir -p "$D"; cd "$D"
B="${HOUSE_SRC:-https://raw.githubusercontent.com/atrivedi85/storepos-updates/house-tv/android-housetv/helper}"
curl -fsSL -o house_helper.py "$B/house_helper.py"
curl -fsSL -o com.trivedi.house.plist "$B/com.trivedi.house.plist"
if [ ! -s yolox_s.onnx ]; then echo "Getting the car and people finder (36 MB)..."; curl -fL --progress-bar -o yolox_s.onnx https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_s.onnx; fi
PY=/usr/bin/python3; for p in /opt/homebrew/bin/python3 /usr/local/bin/python3; do [ -x "$p" ] && PY="$p" && break; done
[ -x venv/bin/python ] || "$PY" -m venv venv
echo "Getting three small Python packages..."
./venv/bin/python -m pip install -q --upgrade pip
./venv/bin/python -m pip install -q onnxruntime numpy pillow
if [ ! -s config.json ] || [ "$1" = "--new-key" ]; then
  echo
  echo "The helper needs a key from your Home Assistant. In Home Assistant:"
  echo "  1. Click your name at the bottom left, then the Security tab."
  echo "  2. At the bottom, under Long-lived access tokens, press Create token. Name it: My House helper."
  echo "  3. Copy the long text it shows."
  echo
  read -r -p "Home Assistant address [http://homeassistant.local:8123]: " A; A="${A:-http://homeassistant.local:8123}"
  read -r -s -p "Paste the key here and press Return (it will not show on the screen): " T; echo
  A="$A" T="$T" ./venv/bin/python -c 'import json,os; json.dump({"ha":os.environ["A"].strip().rstrip("/"),"token":os.environ["T"].strip(),"every":15},open("config.json","w"),indent=1)'
  chmod 600 config.json
fi
if ! ./venv/bin/python house_helper.py --check; then
  echo; echo "That did not work. Run the same line again with  --new-key  at the end, or tell Claude what this window says (not the key)."; exit 1
fi
P="$HOME/Library/LaunchAgents/com.trivedi.house.plist"; mkdir -p "$HOME/Library/LaunchAgents"
sed "s|HOME_DIR|$D|g" com.trivedi.house.plist > "$P"
launchctl unload "$P" 2>/dev/null || true
launchctl load "$P"
echo
echo "Done. The helper is running. Open the My House app once; its menu should then say the Mac helper is watching the cameras."
echo "Log: $D/house.log"
