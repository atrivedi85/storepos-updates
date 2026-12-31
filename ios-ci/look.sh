#!/bin/bash
# Pictures of an app's first screen on the iPhone Duo simulator (closed, open sideways, open upright) and a normal iPhone. Nothing is signed or uploaded.
#   bash ios-ci/look.sh <built .app> <bundle id> <output folder>
set -euo pipefail
APP="$1"; BID="$2"; OUT="$3"
. "$(dirname "$0")/duo.sh"
mkdir -p "$OUT"; duo_build
DUO=$(new_sim look-duo '^iPhone Duo$')
xcrun simctl boot "$DUO"; xcrun simctl bootstatus "$DUO" >/dev/null
xcrun simctl install "$DUO" "$APP"; xcrun simctl launch "$DUO" "$BID"; sleep 25
duo_pose "$DUO" closed upright; sleep 5; duo_shot "$DUO" "$OUT/duo-closed.png"
duo_pose "$DUO" open sideways; sleep 6; duo_shot "$DUO" "$OUT/duo-open-sideways.png"
duo_pose "$DUO" open upright; sleep 6; duo_shot "$DUO" "$OUT/duo-open-upright.png"
duo_pose "$DUO" closed; sleep 5; duo_shot "$DUO" "$OUT/duo-closed-again.png"
RUNS=$(xcrun simctl spawn "$DUO" launchctl list | grep -c "$BID" || true)
[ "$RUNS" -gt 0 ] && echo "$BID is still running after open and close" || { echo "$BID stopped"; exit 1; }
xcrun simctl shutdown "$DUO"
PH=$(new_sim look-phone '^iPhone 1[6-9] Pro Max$|^iPhone 2[0-9] Pro Max$')
xcrun simctl boot "$PH"; xcrun simctl bootstatus "$PH" >/dev/null
xcrun simctl install "$PH" "$APP"; xcrun simctl launch "$PH" "$BID"; sleep 25
xcrun simctl io "$PH" screenshot "$OUT/iphone.png" >/dev/null
sips -g pixelWidth -g pixelHeight "$OUT"/*.png
