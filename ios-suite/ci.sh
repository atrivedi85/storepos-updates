#!/bin/bash
# Run by ios.yml for the Trivedi app (after `xcodegen generate`): tests on an iPhone simulator, then screenshots of
# made-up screens (debug build, launch argument -demo ...) on a 6.9" iPhone and a 13" iPad (iPhone Duo: duo-ci.sh). Nothing is signed or uploaded.
#   bash ios-suite/ci.sh <derived data folder> <output folder>
set -euo pipefail
DD="$1"; OUT="$2"; BID=com.trivedipos.suite
mkdir -p "$OUT"
cd "$(dirname "$0")"
. ../ios-ci/duo.sh
PHONE=$(new_sim suite-phone '^iPhone 1[6-9] Pro Max$|^iPhone 2[0-9] Pro Max$')
PAD=$(new_sim suite-pad '^iPad Pro 13|^iPad Pro.*13')
xcrun simctl boot "$PHONE"; xcrun simctl bootstatus "$PHONE"

xcodebuild test -project Trivedi.xcodeproj -scheme Trivedi -destination "id=$PHONE" -derivedDataPath "$DD" \
  CODE_SIGNING_ALLOWED=NO 2>&1 | tee "$OUT/test.log" | grep -E "Test (Case|Suite)|Executed|error:|WEBVIEW-CAN|TEST " || { tail -80 "$OUT/test.log"; exit 1; }

APP="$DD/Build/Products/Debug-iphonesimulator/Trivedi.app"
shot() { # device name demo (the simulator cannot be turned from here, so there is no landscape picture)
  xcrun simctl launch --terminate-running-process "$1" $BID -demo "$3" >/dev/null
  sleep "${WAIT:-7}"
  xcrun simctl io "$1" screenshot "$OUT/$2.png" >/dev/null
}
ready() {
  xcrun simctl status_bar "$1" override --time "9:41" --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 || true
  xcrun simctl install "$1" "$APP"
  # the simulator's one-time "slide to type" tip would cover the keyboard picture
  xcrun simctl spawn "$1" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true || true
  xcrun simctl launch "$1" $BID -demo home >/dev/null; sleep 12; xcrun simctl terminate "$1" $BID || true   # first start is slow
}
ready "$PHONE"
for s in home off profile ledger pdf ai aitabs aitabs-apps aitabs-offline saved offline one quickask quickscan quickreceipt; do
  # these press something in the page after it has opened, which takes longer on GitHub's Mac
  case "$s" in aitabs-*|quick*|profile) WAIT=16 ;; *) WAIT=7 ;; esac
  shot "$PHONE" "phone-$s" "$s"
done
WAIT=18 shot "$PHONE" phone-signin signin
xcrun simctl ui "$PHONE" content_size extra-large; shot "$PHONE" phone-home-textXL home
xcrun simctl ui "$PHONE" content_size accessibility-large; shot "$PHONE" phone-home-textAX home
xcrun simctl ui "$PHONE" content_size large
xcrun simctl shutdown "$PHONE"
xcrun simctl boot "$PAD"; xcrun simctl bootstatus "$PAD"
ready "$PAD"
for s in home off ledger ai; do shot "$PAD" "pad-$s" "$s"; done
sips -g pixelWidth -g pixelHeight "$OUT"/*.png
# the launch screen colour and icon are in the built app
ls "$APP" | head -30
