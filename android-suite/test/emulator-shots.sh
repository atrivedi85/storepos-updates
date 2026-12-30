# Run on the CI test phone: screenshots (made-up data) and a self-test of saving, printing, sharing and preview windows. Output in out/.
P=com.trivedipos.suite
mkdir -p out
adb shell settings put global hide_error_dialogs 1
adb shell settings put global window_animation_scale 0
sleep 25
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null
adb install -r "$(find apks -name app-debug.apk)"
adb shell pm grant $P android.permission.POST_NOTIFICATIONS
adb logcat -c
start() { adb shell am force-stop $P; adb shell am start -n $P/.MainActivity --ez demo true --es screen "$1" >/dev/null; sleep "$2"; }
shot() { adb exec-out screencap -p > "out/$1.png"; }
# the real splash screen and the real sign-in page of the website, signed out (no data on it)
adb shell am start -n $P/.MainActivity >/dev/null; sleep 0.4; shot splash; sleep 25; shot signin-real
{ echo "process: $(adb shell pidof $P)"; adb shell dumpsys activity activities | grep -E "ResumedActivity"
  adb logcat -d | grep -E "TrivediSuite|AndroidRuntime|FATAL|$P|am_crash|chromium|ANR in" | grep -vE "AppsFilter|AiAi|WindowManager|nativeloader" | head -150; } > out/first-start.txt || true
# The signed-out app must still be in front after its first start. A new test phone sometimes restarts Google Play services, and Android
# then closes every app using them ("depends on provider ... in dying proc"): for that one reason only, open it again and look again.
front() { adb shell dumpsys activity activities | grep -E "ResumedActivity" | grep -q "$P"; }
if ! front; then
  adb logcat -d | grep -E "Killing [0-9]+:$P/.*depends on provider com\.google\.android\.gms.*dying proc" || { cat out/first-start.txt; echo "MISSING: the app left the screen after its first start"; exit 1; }
  adb shell am start -n $P/.MainActivity >/dev/null; sleep 20; shot signin-real
  front || { cat out/first-start.txt; echo "MISSING: the app did not stay in front when opened again"; exit 1; }
fi
adb logcat -d | grep -q "FATAL EXCEPTION" && { cat out/first-start.txt; adb logcat -d | grep -A30 "FATAL EXCEPTION" | head -60; exit 1; }
# large phone (411 x 914 dp)
for s in home homeai grey ledger pdf ai menu signin; do start $s 8; shot $s; done
start saved 6; shot saved
# the redesigned web pages (not live yet) inside the app, and the Apps list
for s in next-ledger next-ai next-pdf next-apps; do start $s 9; shot $s; done
# TrivediAI's own tabs end in "Apps": no row of the app under them, and the button opens the app's list
start aitabs 9; shot aitabs
start aitabs-apps 9; shot aitabs-apps
start switch 9; shot switched
start quickask 9; shot quick-ask; adb shell input keyevent 4; sleep 1
start quickscan 9; shot quick-scan
start privacy 14; shot privacy
# the sign-in screen with the keyboard up, then large text
start signin 14; adb shell input tap 540 1150; sleep 3; shot signin-keyboard
adb shell settings put system font_scale 1.3; sleep 3; start signin 14; shot bigtext-signin; adb shell settings put system font_scale 1.0; sleep 2
start selftest 5; shot selftest-saved; sleep 5; shot selftest-print; adb shell input keyevent 4; sleep 2
start pdftest 8; shot pdftest
start aitest 8; shot aitest; adb shell input tap 540 390; sleep 4; shot aitest-window
start sharetest 8; shot sharetest
start pdfshare 8; shot pdfshare
# no internet
adb shell svc wifi disable; adb shell svc data disable; sleep 4
start offline 6; shot offline
adb shell svc wifi enable; adb shell svc data enable; sleep 4
# small phone (360 x 800 dp), then the same with large text
adb shell wm size 1080x2400; adb shell wm density 480; sleep 4
for s in home grey ledger pdf ai; do start $s 8; shot small-$s; done
start signin 14; shot small-signin
for s in next-ledger next-ai next-pdf next-apps; do start $s 9; shot small-$s; done
start aitabs 9; shot small-aitabs
adb shell settings put system font_scale 1.3; sleep 3
for s in home grey ledger pdf ai; do start $s 8; shot bigtext-$s; done
start next-apps 9; shot bigtext-next-apps
adb shell settings put system font_scale 1.0
# tablet (800 x 1280 dp)
adb shell wm size 1600x2560; adb shell wm density 320; sleep 5
for s in home grey ai; do start $s 9; shot tablet-$s; done
adb shell wm size reset; adb shell wm density reset
adb shell ls -l /sdcard/Download > out/downloads.txt 2>&1
adb shell dumpsys package $P | grep -E "ShareToAi|OpenInPdf" | head -20 > out/entries.txt
adb logcat -d | grep -E "TrivediSuite|SELFTEST|AndroidRuntime|FATAL" > out/all-log.txt || true
tail -100 out/all-log.txt > out/log.txt
cat out/downloads.txt out/entries.txt out/log.txt
adb logcat -d | grep -q "FATAL EXCEPTION" && { adb logcat -d | grep -A30 "FATAL EXCEPTION" | head -60; exit 1; }
for f in "suite selftest.csv" "suite selftest data.txt" "suite selftest.pdf"; do grep -q "$f" out/downloads.txt || { echo "MISSING download: $f"; exit 1; }; done
for w in "shared file suite shared.csv 12" "shared text please check this" "opened suite shared.pdf 12" "speech recognition" "shortcut ASK" "shortcut SCAN" "scan pressed"; do grep -q "$w" out/all-log.txt || { echo "MISSING self-test line: $w"; exit 1; }; done
grep -q ShareToAi out/entries.txt && grep -q OpenInPdf out/entries.txt || { echo "MISSING share entries"; exit 1; }
# a redesigned page must be told how much the Apps row covers, and have it
grep -q "inset told 40 page has \"40px\"" out/all-log.txt || { echo "MISSING: the redesigned page was not given the bottom inset"; exit 1; }
# TrivediAI's own tabs: the app's row goes, the page is told 0, its tabs sit at the very bottom, and its "Apps" button reaches the app
grep -q "page tabs true, Apps row gone" out/all-log.txt || { echo "MISSING: the Apps row did not go away under TrivediAI's own tabs"; exit 1; }
grep -q "SELFTEST tabs inset 0px gap 0 apps fits true" out/all-log.txt || { grep "SELFTEST tabs" out/all-log.txt; echo "MISSING: TrivediAI's own tabs are not at the bottom, or Apps does not fit"; exit 1; }
grep -q "SELFTEST apps pressed" out/all-log.txt && grep -q "message apps" out/all-log.txt || { echo "MISSING: the page's Apps button did not reach the app"; exit 1; }
echo "self-test passed"
