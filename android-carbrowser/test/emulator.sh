# Runs on GitHub's Android 15 test phone. The second display stands in for the car screen (it is not Android Auto itself).
set -x
P=com.trivedipos.carbrowser
mkdir -p out
adb install -r CarBrowser.apk
adb logcat -c
adb shell settings put global overlay_display_devices 1280x720/160
sleep 6
D=$(adb shell dumpsys display | grep -o 'mDisplayId=[0-9]*' | cut -d= -f2 | sort -n | uniq | tail -1)
echo "car screen = display $D"
SF=$(adb shell dumpsys SurfaceFlinger --display-id | tr -d '\r' | grep -i overlay | grep -o '[0-9]\{5,\}' | head -1)
adb shell am start -W --display $D -n $P/.MainActivity
sleep 6; adb exec-out screencap -p > out/1-home.png
[ -n "$SF" ] && adb exec-out screencap -p -d $SF > out/1-home-car.png
n=2
for u in https://m.youtube.com/watch?v=aqz-KE-bpKQ https://www.netflix.com/login https://tubitv.com/ https://bitmovin.com/demos/drm; do
  adb shell am start -W --display $D -n $P/.MainActivity -a android.intent.action.VIEW -d "'$u'"
  sleep 20; adb exec-out screencap -p > out/$n.png
  [ -n "$SF" ] && adb exec-out screencap -p -d $SF > out/$n-car.png
  n=$((n+1))
done
adb shell dumpsys activity activities | grep -i "$P" | head -20 > out/activities.txt
adb shell am force-stop $P
adb shell settings delete global overlay_display_devices; sleep 4
adb shell am start -W -n $P/.MainActivity; sleep 5; adb exec-out screencap -p > out/9-phone.png
adb logcat -d | grep -E "FATAL|AndroidRuntime|$P" | tail -60 > out/log.txt
if grep -q "FATAL EXCEPTION" out/log.txt; then cat out/log.txt; exit 1; fi
