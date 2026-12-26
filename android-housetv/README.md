# My House on the TV (Fire TV)

Shows a picture of the owner's house on his TV with what his own Home Assistant knows: temperatures, who and what the cameras see,
camera pictures, solar and battery. It is an app and a screensaver. For his own TV only, never for a store.

- **The real house picture, room list and camera list are private and are NOT in this repo.** What is here (`assets/house/demo.svg`,
  `config.json`) is made up. The real pack is put into the APK on Claude's side, which then signs it. Never add the real one here.
- The page (`assets/house`) is opened under the Home Assistant address, path `/__house/`, so it can use Home Assistant's own API.
- Sign-in: the owner types his Home Assistant name and password once on the TV. Only the refresh token is kept, inside the app.
- Screensaver: Fire OS has no screen to pick one, so `Adb.java` runs one `settings put` on the same TV (127.0.0.1) after the owner allows it.
- targetSdk is 29 on purpose (sideloaded, plain http on the home network, simple re-signing).
- Cars: `detect.js` looks at camera pictures on the device (YOLOX-Tiny, Apache-2.0, with onnxruntime-web, MIT; fetched by `get-detector.sh`, not in the repo). A parking spot can also be checked by its floor: a parked car hides it.
- Test: `test/emulator.sh` with `test/pretend-ha.mjs`. Results go to the branch `house-tv-out`.
- The Mac helper (`helper/`, since 0.8.0): `house_helper.py` runs on the owner's Mac at home, looks at the cameras through Home Assistant all day (YOLOX-S with onnxruntime), and writes what it saw to `sensor.my_house_view` (cars per parking spot, people per camera, and `at`: where each person stands on the house picture). While that sensor is fresh (under a minute old) the app stops looking itself and only draws; the round arrow writes `sensor.my_house_ask` and the helper checks every camera at once. The app tells the helper what to watch through `sensor.my_house_setup` (needs an admin login), so nothing about the house is in this repo. People are placed with `walk` in a `people` entry: the same four floor corners in the camera picture (`img`) and on the house picture (`pic`); `figure` in config.json is the picture drawn for them.
  Set-up on the Mac: `install-house.sh` (own folder `~/TrivediHome/house`, own venv, starts at sign-in as `com.trivedi.house`; it does not touch Trivedi Home). The Home Assistant key is typed by the owner into Terminal and kept only in `~/TrivediHome/house/config.json` on the Mac. Never in this repo, a chat or a note.
  Test: `helper/test.sh` (also run by the workflow). NOT tested on a real Mac yet (Dec 26 2026).
