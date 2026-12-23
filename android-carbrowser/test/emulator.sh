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
adb shell am force-stop $P
adb shell settings delete global overlay_display_devices; sleep 3
adb shell am start -W -n $P/.MainActivity; sleep 5; adb exec-out screencap -p > out/2-phone.png
# the test phone itself in the shape of a car screen, for clear pictures
adb shell wm size 1280x720; adb shell wm density 160; adb shell settings put system accelerometer_rotation 0; sleep 4
adb shell am force-stop $P
show() { adb shell am start -W -n $P/.MainActivity -a android.intent.action.VIEW -d "'$1'"; sleep $2; adb exec-out screencap -p > out/$3.png; }
playing() { adb shell dumpsys audio | grep 'AudioPlaybackConfiguration' | grep -c 'state:started'; }
show https://shaka-player-demo.appspot.com/support.html 40 3-drm
show https://www.netflix.com/login 25 4-netflix
show "https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4" 35 5-video
echo "sound streams while a video is on the screen: $(playing)" > out/result.txt
adb shell input keyevent KEYCODE_HOME; sleep 4
echo "sound streams after the app left the screen: $(playing)" >> out/result.txt
show "https://www.youtube.com/watch?v=aqz-KE-bpKQ" 60 6-youtube
echo "sound streams on YouTube: $(playing)" >> out/result.txt
adb shell input keyevent KEYCODE_HOME; sleep 4
echo "sound streams after leaving YouTube: $(playing)" >> out/result.txt
cat out/result.txt
adb logcat -d | grep -E "FATAL|AndroidRuntime|$P" | tail -60 > out/log.txt
if grep -q "FATAL EXCEPTION" out/log.txt; then cat out/log.txt; exit 1; fi
