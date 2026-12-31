# Functions for ci.sh files (source it): simulators, and the iPhone Duo simulator opened, closed and turned. Test only.

# new_sim <name> <device name pattern>: makes a simulator on the newest iOS that has that device, prints its id
new_sim() {
  xcrun simctl list -j | python3 -c '
import json, re, sys
d = json.load(sys.stdin); name, want = sys.argv[1:]
rs = sorted([r for r in d["runtimes"] if r["isAvailable"] and r.get("platform", "iOS") == "iOS"], key=lambda r: [int(v) for v in r["version"].split(".")])
for r in reversed(rs):
    t = [x for x in r.get("supportedDeviceTypes", []) if re.search(want, x["name"])]
    if t:
        t = sorted(t, key=lambda x: [int(n) for n in re.findall(r"\d+", x["name"])])
        print(t[-1]["identifier"], r["identifier"]); break
else: sys.exit("no simulator matches " + want)' "$1" "$2" | { read -r T R; echo "simulator $1: $T $R" >&2; xcrun simctl create "$1" "$T" "$R"; }
}

duo_build() { # makes the helper once
  FOLD="${RUNNER_TEMP:-/tmp}/duo-fold"
  [ -x "$FOLD" ] && return
  xcrun -sdk iphonesimulator clang -arch arm64 -mios-simulator-version-min=17.0 -fobjc-arc -o "$FOLD" "$(dirname "${BASH_SOURCE[0]}")/fold.m" -framework Foundation -framework IOKit
  codesign -f -s - "$FOLD"
}

# the built-in screen that is on now: "<name> <main|inner> <width>x<height> <turned>"
duo_screen() {
  xcrun devicectl device info displays -d "$1" -q -j - 2>/dev/null | python3 -c '
import json, sys
for d in json.load(sys.stdin)["result"]["displays"]:
    if "integrated" in (d.get("type") or {}) and d.get("active"):
        s = d.get("nativeSize") or [0, 0]
        print(d["name"].replace(" ", "_"), "outer" if d.get("primary") else "inner", "%sx%s" % (s[0], s[1]), d.get("currentOrientation")); break' 2>/dev/null || true
}

# duo_pose <simulator> open|closed [sideways|upright]   (Apple counts from the closed phone: opened like a book it is "portrait", yet wide. An app must be running: the Home Screen can ignore a first fold)
duo_pose() {
  local want=outer angle=0 i
  [ "$2" = open ] && { want=inner; angle=180; }
  for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    xcrun simctl spawn "$1" "$FOLD" angle $angle
    sleep 3
    case "$(duo_screen "$1")" in *" $want "*) break ;; esac
  done
  case "$(duo_screen "$1")" in *" $want "*) ;; *) echo "the iPhone Duo simulator did not get $2"; xcrun devicectl device info displays -d "$1" || true; return 1 ;; esac
  case "$2 ${3:-}" in
    "open sideways"|"closed upright") xcrun simctl spawn "$1" "$FOLD" turn portrait; sleep 3 ;;
    "open upright"|"closed sideways") xcrun simctl spawn "$1" "$FOLD" turn landscape-left; sleep 3 ;;
  esac
  echo "iPhone Duo $2 ${3:-}: $(duo_screen "$1")"
}

duo_shot() { # <simulator> <file.png>   (right after opening, the inner screen can still be dark for a while: then again)
  local s i
  for i in $(seq 30); do
    s=$(duo_screen "$1" | cut -d' ' -f1 | tr '_' ' ')
  xcrun simctl io "$1" screenshot ${s:+--display="$s"} "$2" >/dev/null 2>&1
    [ "$(stat -f %z "$2")" -gt 60000 ] && { echo "picture $(basename "$2") ($s)"; return; }
    sleep 4
  done
  echo "picture $(basename "$2") stayed dark"; return 1
}
