#!/bin/sh
# Goes through the app with remote-control keys only, against a pretend Home Assistant.
set -e
D=android-housetv; P=com.trivedipos.housetv; mkdir -p out
mkdir -p cams; curl -fsSL --retry 5 --retry-all-errors -o cams/camera.drive.jpg https://raw.githubusercontent.com/Megvii-BaseDetection/YOLOX/main/assets/dog.jpg   # a street picture with a truck in it
CAMS=cams node $D/test/pretend-ha.mjs $D/app/src/main/assets/house $D/app/src/main/assets/house 8123 > out/ha.txt 2>&1 &
pic() { adb exec-out screencap -p > out/$1.png; }
key() { for k in "$@"; do adb shell input keyevent $k; sleep 1; done; }
# the packed and re-signed app, the way the owner gets it
keytool -genkeypair -keystore t.jks -storepass testtest -alias house -keyalg RSA -keysize 2048 -validity 9000 -dname CN=test
mkdir -p pack && sed '1s/{/{"tv":true,/' $D/app/src/main/assets/house/config.json > pack/config.json
python3 $D/pack.py HouseTv.apk pack Packed.apk t.jks testtest
adb install -r Packed.apk
adb logcat -c
adb shell am start -W -n $P/.MainActivity
sleep 12; pic 1-find
key 20; adb shell input text 10.0.2.2:8123; sleep 1; key 66; sleep 8; pic 2-signin
adb shell input text owner; key 66; adb shell input text wrong; key 66; sleep 5; pic 3-wrong
adb shell input text owner; key 66; adb shell input text right; key 66; sleep 12; pic 4-menu
key 4; sleep 2; curl -s "http://127.0.0.1:8123/set?i=binary_sensor.door_person_detected&s=on"; sleep 4; pic 5-house
curl -s "http://127.0.0.1:8123/set?i=binary_sensor.door_person_detected&s=off"; sleep 8; pic 6-gone
key 19; sleep 2; pic 6b-floor2   # up on the remote = the next floor
# a strict pretend adbd on the TV's own port 5555: checks the key and signature, then really runs the command
pip install -q cryptography; python3 $D/test/pretend-adbd.py > out/adbd.txt 2>&1 &
sleep 12; adb reverse tcp:5555 tcp:5556
key 66; key 66; sleep 8; pic 7-saver
echo "screensaver: $(adb shell settings get secure screensaver_components)" | tee out/saver.txt
key 3; adb shell am start -n com.android.systemui/.Somnambulator; sleep 12; pic 8-dream
adb shell dumpsys dreams > out/dreams.txt || true
# away from home: the home address is not on this network, so the outside address is used, on a wide phone, by touch
python3 - <<'PY'
import json; p='pack/config.json'; c=json.load(open(p)); c.pop('tv'); c.update(address='http://192.168.77.7:8123', away='http://10.0.2.2:8123'); json.dump(c,open(p,'w'))
PY
python3 $D/pack.py HouseTv.apk pack Packed.apk t.jks testtest
adb shell am force-stop $P; key 3; adb install -r Packed.apk; adb shell pm clear $P; adb shell wm density 420; adb shell wm size 2424x1080
adb shell am start -W -n $P/.MainActivity; sleep 12; pic 9-away
adb shell input text owner; key 66; adb shell input text right; key 66; sleep 12; pic a-phone
adb shell input tap 308 54; sleep 3; pic b-touch   # the menu button
key 4; adb shell wm size 1080x2424; sleep 12; pic c-upright
adb shell input swipe 500 1900 500 900 400; sleep 6; pic d-upright-grid
adb shell input tap 300 1200; sleep 4; pic e-upright-big
adb logcat -d | grep -iE "chromium|AndroidRuntime|HouseTv|$P" | tail -150 > out/log.txt || true
grep -q "$P" out/saver.txt || { echo "::error::the screensaver button did not work"; exit 1; }
grep "HouseTv" out/log.txt | grep "cars:" | sort | uniq -c > out/cars.txt || true
grep -q "drive=car" out/cars.txt || { echo "::error::the car finder did not see the truck"; exit 1; }
if grep -q "FATAL EXCEPTION" out/log.txt; then echo "::error::the app stopped"; exit 1; fi
