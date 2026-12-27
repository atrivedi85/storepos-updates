#!/bin/sh
# Goes through the app with remote-control keys only, against a pretend Home Assistant.
set -e
D=android-housetv; P=com.trivedipos.housetv; mkdir -p out
mkdir -p cams; curl -fsSL --retry 5 --retry-all-errors -o cams/camera.drive.jpg https://raw.githubusercontent.com/Megvii-BaseDetection/YOLOX/main/assets/dog.jpg   # a street picture with a truck in it
# The app has no house in it. The pretend Home Assistant holds the made-up house, the way the helper on the Mac puts the real one there.
python3 - "$D" <<'PY'
import json, sys, zipfile
d = sys.argv[1] + '/madeup/'; c = json.load(open(d + 'config.json'))
def z(name, **more):
    with zipfile.ZipFile(name, 'w') as o:
        o.writestr('config.json', json.dumps({**c, **more}))
        for f in ('demo.svg', 'dot.svg'): o.write(d + f, f)
z('pack1.zip', tv=True, address='http://10.0.2.2:8123')                                   # at home, on the TV
z('pack2.zip', address='http://192.168.77.7:8123', away='http://10.0.2.2:8123')           # home is not on this network: the outside address
PY
PACKZIP=pack1.zip CAMS=cams node $D/test/pretend-ha.mjs $D/app/src/main/assets/house $D/madeup 8123 > out/ha.txt 2>&1 &
pic() { adb exec-out screencap -p > out/$1.png; }
key() { for k in "$@"; do adb shell input keyevent $k; sleep 1; done; }
adb install -r HouseTv.apk
adb logcat -c
adb shell am start -W -n $P/.MainActivity
sleep 12; pic 1-find
key 20; adb shell input text 10.0.2.2:8123; sleep 1; key 66; sleep 8; pic 2-signin
adb shell input text owner; key 66; adb shell input text wrong; key 66; sleep 5; pic 3-wrong
adb shell input text owner; key 66; adb shell input text right; key 66; sleep 20; pic 4-menu   # signed in: the house is fetched, then the menu
key 4; sleep 2; curl -s "http://127.0.0.1:8123/set?i=binary_sensor.door_person_detected&s=on"; sleep 4; pic 5-house
curl -s "http://127.0.0.1:8123/set?i=binary_sensor.door_person_detected&s=off"; sleep 8; pic 6-gone
key 22; sleep 2; pic 6b-floor2   # right on the remote = the next floor (the floor buttons run left to right)
# a strict pretend adbd on the TV's own port 5555: checks the key and signature, then really runs the command
pip install -q cryptography; python3 $D/test/pretend-adbd.py > out/adbd.txt 2>&1 &
sleep 12; adb reverse tcp:5555 tcp:5556
key 66; key 66; sleep 8; pic 7-saver
echo "screensaver: $(adb shell settings get secure screensaver_components)" | tee out/saver.txt
key 3; adb shell am start -n com.android.systemui/.Somnambulator; sleep 12; pic 8-dream
adb shell dumpsys dreams > out/dreams.txt || true
# The house is redrawn (a new pack in Home Assistant): the open app fetches it by itself. In this one the home address is not on
# this network, so the outside address is used. Then on a wide phone, by touch.
key 3; adb shell am start -W -n $P/.MainActivity; sleep 5
curl -s "http://127.0.0.1:8123/setpack?f=pack2.zip"; sleep 20; pic 9-away
adb shell am force-stop $P; adb shell wm density 420; adb shell wm size 2424x1080
adb shell am start -W -n $P/.MainActivity; sleep 14; pic a-phone
adb shell input tap 308 54; sleep 3; pic b-touch   # the menu button
key 4; adb shell wm size 1080x2424; sleep 12; pic c-upright
adb shell input swipe 500 1900 500 900 400; sleep 6; pic d-upright-grid
adb shell input tap 300 1200; sleep 4; pic e-upright-big
# sign out from the menu (third button): the house must be gone from the device
adb shell am force-stop $P; adb shell wm size 2424x1080; adb shell am start -W -n $P/.MainActivity; sleep 14; adb shell input tap 308 54; sleep 3; key 20 20 20 20 20 19 66; sleep 8; pic f-signed-out   # down to the last button (Close), one up = Sign out
adb logcat -d | grep "HouseTv" | grep "house: " > out/house1.txt || true
tail -1 out/house1.txt | grep -q "house: none" || { echo "::error::signing out did not take the house off the device"; exit 1; }
# sign in again, then the owner switches that login off in Home Assistant: the house must leave the device by itself
adb shell input text owner; key 66; adb shell input text right; key 66; sleep 20; pic g-back-in
adb logcat -d | grep "HouseTv" | grep "house: " | tail -1 | grep -q "house: loaded" || { echo "::error::signing in again did not bring the house back"; exit 1; }
curl -s "http://127.0.0.1:8123/revoke"; adb shell am force-stop $P; adb shell am start -W -n $P/.MainActivity; sleep 16; pic h-login-off
adb logcat -d | grep "HouseTv" | grep "house: " > out/house.txt || true
adb logcat -d | grep -iE "chromium|AndroidRuntime|HouseTv|$P" | tail -150 > out/log.txt || true
grep -q "$P" out/saver.txt || { echo "::error::the screensaver button did not work"; exit 1; }
grep "HouseTv" out/log.txt | grep "cars:" | sort | uniq -c > out/cars.txt || true
grep -q "drive=car" out/cars.txt || { echo "::error::the car finder did not see the truck"; exit 1; }
[ "$(grep -c 'house: loaded' out/house.txt)" -ge 3 ] || { echo "::error::the house was not fetched from Home Assistant"; exit 1; }
tail -1 out/house.txt | grep -q "house: none" || { echo "::error::a login that was switched off still had the house on the device"; exit 1; }
if grep -q "FATAL EXCEPTION" out/log.txt; then echo "::error::the app stopped"; exit 1; fi
