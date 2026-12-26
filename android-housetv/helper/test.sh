#!/bin/sh
# Tries the helper against the pretend Home Assistant with the made-up house: it must see the truck and place the people.
set -e
D=$(cd "$(dirname "$0")/.." && pwd); T=$(mktemp -d); cd "$T"
python3 -m pip install -q onnxruntime numpy pillow
mkdir cams
curl -fsSL --retry 5 --retry-all-errors -o cams/camera.drive.jpg https://raw.githubusercontent.com/Megvii-BaseDetection/YOLOX/main/assets/dog.jpg
curl -fsSL --retry 5 --retry-all-errors -o cams/camera.yard.jpg https://raw.githubusercontent.com/ultralytics/assets/main/im/bus.jpg
curl -fsSL --retry 5 --retry-all-errors -o yolox_s.onnx https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_s.onnx
cp "$D/helper/house_helper.py" . && echo '{"ha":"http://127.0.0.1:8125","token":"test","every":15}' > config.json
CAMS=cams node "$D/test/pretend-ha.mjs" "$D/app/src/main/assets/house" "$D/app/src/main/assets/house" 8125 > ha.txt 2>&1 &
HA=$!; trap 'kill $HA' EXIT; sleep 2
python3 house_helper.py --check
python3 - "$D" <<'P'
import json, sys, urllib.request
c = json.load(open(sys.argv[1] + '/app/src/main/assets/house/config.json'))
def post(e, s, a): urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8125/api/states/' + e, json.dumps({'state': s, 'attributes': a}).encode(), {'Authorization': 'Bearer test'}))
post('sensor.my_house_setup', 'h1', {'hash': 'h1', 'spots': c['spots'], 'people': c['people']}); post('sensor.my_house_ask', '77', {})
P
python3 house_helper.py --once
python3 - <<'P'
import json, urllib.request
v = json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8125/api/states/sensor.my_house_view', headers={'Authorization': 'Bearer test'})))['attributes']
print(json.dumps(v))
assert v['cars'] == {'drive': True}, 'the truck was not seen'
assert v['asked'] == '77', 'the refresh was not answered'
assert v['own']['camera.yard']['yard'] is True and len(v['at']) >= 2, 'the people were not seen'
assert all(1200 <= p['x'] <= 1500 and 700 <= p['y'] <= 900 and p['k'] == 'yard' for p in v['at']), 'a person was placed outside the yard'
print('helper ok')
P
# a camera alert (car or person seen) must make the helper look at every camera at once
python3 - "$D" <<'P'
import json, sys, urllib.request
c = json.load(open(sys.argv[1] + '/app/src/main/assets/house/config.json'))
urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8125/api/states/sensor.my_house_setup', json.dumps({'state': 'h2', 'attributes': {'hash': 'h2', 'spots': c['spots'], 'people': c['people'], 'wake': ['binary_sensor.door_person_detected']}}).encode(), {'Authorization': 'Bearer test'}))
P
(python3 house_helper.py > run.txt 2>&1 & echo $! > run.pid); sleep 12
curl -fsS "http://127.0.0.1:8125/set?i=binary_sensor.door_person_detected&s=on" > /dev/null; sleep 6; kill $(cat run.pid); cat run.txt
grep -q "alert from door_person_detected" run.txt || { echo "the alert did not wake the helper"; exit 1; }
echo 'alert ok'
