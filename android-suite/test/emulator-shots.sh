# Run on the CI test phone: screenshots (made-up data) and a self-test of saving, printing and preview windows. Output in out/.
P=com.trivedipos.suite
mkdir -p out
adb shell settings put global hide_error_dialogs 1
sleep 25
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null
adb install -r "$(find apks -name app-debug.apk)"
adb shell pm grant $P android.permission.POST_NOTIFICATIONS
adb logcat -c
start() { adb shell am force-stop $P; adb shell am start -n $P/.MainActivity --ez demo true --es screen "$1" >/dev/null; sleep "$2"; }
shot() { adb exec-out screencap -p > "out/$1.png"; }
# the real sign-in page of the website, signed out (no data on it)
adb shell am start -n $P/.MainActivity >/dev/null; sleep 25; shot signin
for s in home grey ledger pdf ai; do start $s 8; shot $s; done
# the three-dot menu, and switching apps with the bottom bar (Ledger Desk -> TrivediAI -> back)
start ledger 8; adb shell input tap 1020 210; sleep 2; shot menu
start selftest 5; shot selftest-saved; sleep 5; shot selftest-print; adb shell input keyevent 4; sleep 2
start pdftest 8; shot pdftest
start aitest 8; shot aitest; adb shell input tap 540 520; sleep 4; shot aitest-window
adb shell ls -l /sdcard/Download > out/downloads.txt 2>&1
adb logcat -d | grep -E "TrivediSuite|SELFTEST|AndroidRuntime|FATAL" | tail -100 > out/log.txt || true
cat out/downloads.txt out/log.txt
grep -q "FATAL EXCEPTION" out/log.txt && exit 1
for f in "suite selftest.csv" "suite selftest data.txt" "suite selftest.pdf"; do grep -q "$f" out/downloads.txt || { echo "MISSING download: $f"; exit 1; }; done
echo "self-test files saved"
