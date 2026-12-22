# Run on the CI test phone (from the repo root): the whole app against a local copy of the website. See e2e.mjs. Output in out/.
set -e
T=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Trivedi test CA" -keyout $T/ca.key -out $T/ca.pem 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=trivedipos.com" -keyout $T/site.key -out $T/site.csr 2>/dev/null
printf 'subjectAltName=DNS:trivedipos.com,DNS:www.trivedipos.com\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > $T/ext
openssl x509 -req -in $T/site.csr -CA $T/ca.pem -CAkey $T/ca.key -CAcreateserial -days 30 -extfile $T/ext -out $T/site.pem 2>/dev/null
HASH=$(openssl x509 -subject_hash_old -noout -in $T/ca.pem)
mkdir -p out
sudo sysctl -q -w net.ipv4.ip_unprivileged_port_start=443
node android-suite/test/e2e/site.mjs 443 $T/site.pem $T/site.key > out/site.log 2>&1 &
SITE=$!
sleep 6; grep "site ready" out/site.log
adb root; adb wait-for-device; sleep 3
adb push $T/ca.pem /data/local/tmp/$HASH.0 >/dev/null
adb push android-suite/test/e2e/trust.sh /data/local/tmp/trust.sh >/dev/null
adb shell sh /data/local/tmp/trust.sh $HASH.0
adb shell am force-stop com.android.providers.downloads || true
echo "web view on the test phone:"; adb shell dumpsys webviewupdate | grep -i "current webview" || true
sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null
RC=0
export ONLY="first launch|sign in lands|Ledger Desk opens|PdfStudio opens|TrivediAI opens|Apps row|Back|share|Save|download|choose a file"
node android-suite/test/e2e/e2e.mjs "$(find apks -name app-debug.apk)" sender.apk "$(find apks -name app-release.apk)" || RC=$?
kill $SITE || true
adb logcat -d | grep -E "TrivediSuite|AndroidRuntime|chromium|cr_" | grep -v "nativeloader" | tail -150 > out/app-log.txt || true
echo "--- site log (errors)"; grep -E "error| 5[0-9][0-9] " out/site.log | head -30 || true
exit $RC
