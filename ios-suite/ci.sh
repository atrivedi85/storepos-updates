#!/bin/bash
# Run by ios.yml for the Trivedi app: unit and web-view tests, pictures of made-up screens, then the screen tests (the app
# signed in to a copy of the website running on this Mac, made-up people), on a 6.9" iPhone and a 13" iPad.
# Builds the app WITH the Share Extension (project-share.yml). Nothing is signed with Apple or uploaded.
#   bash ios-suite/ci.sh <derived data folder> <output folder>
set -euo pipefail
DD="$1"; OUT="$2"; BID=com.trivedipos.suite
mkdir -p "$OUT"
cd "$(dirname "$0")"
ROOT=$(cd .. && pwd)

echo "== A Release build has no test address in it"
xcodegen generate --spec project.yml >/dev/null
xcodebuild build -project Trivedi.xcodeproj -scheme Trivedi -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$DD-release" CODE_SIGNING_ALLOWED=NO > "$OUT/release.log" 2>&1 || { tail -60 "$OUT/release.log"; exit 1; }
BIN="$DD-release/Build/Products/Release-iphonesimulator/Trivedi.app/Trivedi"
if strings "$BIN" | grep -E "TRIVEDI_TEST|__trivediHost"; then echo "error: test-only words in the Release app"; exit 1; fi
echo "RELEASE-CHECK ok"

echo "== The App Store build with the Share Extension keeps the App Group (same signing words as ios.yml's upload job; no Apple account)"
xcodegen generate --spec project-share.yml >/dev/null
if xcodebuild archive -project Trivedi.xcodeproj -scheme Trivedi -destination 'generic/platform=iOS' -archivePath "$DD-archive/app.xcarchive" \
     -derivedDataPath "$DD-archive" CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO AD_HOC_CODE_SIGNING_ALLOWED=YES > "$OUT/archive.log" 2>&1; then
  A="$DD-archive/app.xcarchive/Products/Applications/Trivedi.app"
  for t in "$A" "$A/PlugIns/TrivediShare.appex"; do
    if codesign -d --entitlements - --xml "$t" 2>/dev/null | grep -q group.com.trivedipos.suite; then echo "ARCHIVE-CHECK ok $(basename "$t")"
    else echo "::warning::ARCHIVE-CHECK the App Group is missing from $(basename "$t") - do not set IOS_SUITE_SHARE yet"; fi
  done
else
  grep -E "error:" "$OUT/archive.log" | head -10
  echo "::warning::ARCHIVE-CHECK the App Store build with the Share Extension does not archive - do not set IOS_SUITE_SHARE yet"
fi
xcodegen generate --spec project-share.yml

echo "== The test copy of the website"
(cd "$ROOT" && bash cloud/build-public.sh)
(cd "$ROOT/pdfstudio" && ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --ignore-scripts --no-audit --no-fund >/dev/null && node build.mjs)
sudo mkdir -p /opt/npm-tools && sudo chown "$(id -un)" /opt/npm-tools && npm install --prefix /opt/npm-tools --no-audit --no-fund ws@8 >/dev/null
C="$(mktemp -d)"
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -sha256 -keyout "$C/ca.key" -out "$C/ca.pem" -subj "/CN=Trivedi test CA" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -sha256 -keyout "$C/key.pem" -out "$C/leaf.csr" -subj "/CN=localhost" 2>/dev/null
printf 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > "$C/ext"
openssl x509 -req -in "$C/leaf.csr" -CA "$C/ca.pem" -CAkey "$C/ca.key" -CAcreateserial -days 30 -sha256 -extfile "$C/ext" -out "$C/cert.pem" 2>/dev/null
(cd "$ROOT" && sudo "$(command -v node)" --import ./cloud/test/hooks.mjs --import ./ios-suite/e2e/hooks.mjs ios-suite/e2e/server.mjs "$C/cert.pem" "$C/key.pem" 443 > "$OUT/server.log" 2>&1) &
SERVER=$!
trap 'sudo kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 30); do curl -sf --cacert "$C/ca.pem" "https://localhost/e2e/control" >/dev/null 2>&1 && break; sleep 1; done
curl -sf --cacert "$C/ca.pem" "https://localhost/e2e/control" || { cat "$OUT/server.log"; exit 1; }
echo

RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['platform']=='iOS' and x['isAvailable']]; print(sorted(r,key=lambda x:[int(v) for v in x['version'].split('.')])[-1]['identifier'])")
pick() { xcrun simctl list devicetypes -j | python3 -c "import json,sys,re; t=[d for d in json.load(sys.stdin)['devicetypes'] if re.search(sys.argv[1], d['name'])]; print(t[-1]['identifier'])" "$1"; }
PHONE=$(xcrun simctl create suite-phone "$(pick 'iPhone 1[6-9] Pro Max|iPhone 2[0-9] Pro Max')" "$RT")
PAD=$(xcrun simctl create suite-pad "$(pick 'iPad Pro.*13')" "$RT")
boot() {
  xcrun simctl boot "$1"; xcrun simctl bootstatus "$1"
  xcrun simctl keychain "$1" add-root-cert "$C/ca.pem"
  # the simulator's one-time "slide to type" tip and password offers would cover the screen
  xcrun simctl spawn "$1" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true || true
  xcrun simctl status_bar "$1" override --time "9:41" --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 || true
}
FAILED=0
run_tests() { # device log-name extra xcodebuild arguments...
  local dev="$1" log="$2"; shift 2
  TEST_RUNNER_TRIVEDI_SHOTS="$OUT" xcodebuild test -project Trivedi.xcodeproj -scheme Trivedi -destination "id=$dev" -derivedDataPath "$DD" \
    -parallel-testing-enabled NO "$@" > "$OUT/$log" 2>&1 || FAILED=1
  grep -E "Test (Case|Suite).*(passed|failed)|Executed|error:|WEBVIEW-CAN|E2E-[A-Z]|TEST (SUCCEEDED|FAILED)" "$OUT/$log" | grep -v '^E2E-DIAG' | head -200 || tail -60 "$OUT/$log"
  grep '^E2E-DIAG' "$OUT/$log" | head -900 || true
}

boot "$PHONE"
echo "== Unit and web-view tests (iPhone)"
run_tests "$PHONE" test.log -only-testing:TrivediTests
grep -q "TEST SUCCEEDED" "$OUT/test.log" || { tail -80 "$OUT/test.log"; exit 1; }
echo "== Screen tests (iPhone)"
run_tests "$PHONE" ui-phone.log -only-testing:TrivediUITests

APP="$DD/Build/Products/Debug-iphonesimulator/Trivedi.app"
shot() { # device name demo
  xcrun simctl launch --terminate-running-process "$1" $BID -demo "$3" >/dev/null
  sleep "${WAIT:-7}"
  xcrun simctl io "$1" screenshot "$OUT/$2.png" >/dev/null
}
ready() {
  xcrun simctl install "$1" "$APP"
  xcrun simctl launch "$1" $BID -demo home >/dev/null; sleep 12; xcrun simctl terminate "$1" $BID || true
}
echo "== Pictures of made-up screens"
ready "$PHONE"
for s in home off profile ledger pdf ai saved offline one; do shot "$PHONE" "phone-$s" "$s"; done
# the app is always dark: the same screens with the device set to the light look, then the dark one
for look in light dark; do
  xcrun simctl ui "$PHONE" appearance "$look"
  for s in home ledger pdf ai; do shot "$PHONE" "phone-$look-$s" "$s"; done
done
xcrun simctl shutdown "$PHONE"

echo "== Screen tests (iPad)"
boot "$PAD"
run_tests "$PAD" ui-pad.log -only-testing:TrivediUITests/ScreenTests/test01SignInHomeAndEachApp \
  -only-testing:TrivediUITests/ScreenTests/test02BackAtEachLevel -only-testing:TrivediUITests/ScreenTests/test03Shortcuts \
  -only-testing:TrivediUITests/ScreenTests/test04DownloadsAndUpload -only-testing:TrivediUITests/ScreenTests/test05RotateBackgroundRelaunch \
  -only-testing:TrivediUITests/ScreenTests/test07SessionExpiryReturnsToWhereYouWere -only-testing:TrivediUITests/ScreenTests/test12ShareAnswerPrintOpenPageAndSafeArea \
  -only-testing:TrivediUITests/ScreenTests/test10OneAppLoginAndLargeText
ready "$PAD"
for look in light dark; do
  xcrun simctl ui "$PAD" appearance "$look"
  for s in home off ledger pdf ai saved offline; do shot "$PAD" "pad-$look-$s" "$s"; done
done

ls "$APP" "$APP/PlugIns" | head -40
[ -f "$APP/PlugIns/TrivediShare.appex/Info.plist" ] || { echo "error: the Share Extension is not in the app"; FAILED=1; }
grep -E "error" "$OUT/server.log" | head -20 || true
exit $FAILED
