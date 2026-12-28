# Rescue VR (Meta Quest), work in progress
A bank robbery / hostage rescue game for the owner's own headset, installed as an app (not from a store). Next level planned: a movie theater.
- `game/`: Godot 4.8 project (Compatibility renderer). `world.gd` bank, `person.gd` + `posemod.gd` people (movement, gun hold, falling), `gun.gd`, `player.gd` headset controls, `game.gd` rules, `sfx.gd` sounds, `bot.gd` robot player for tests (`BOT=1`, `BOT=bad`).
- `level/`: `tex.py` makes the textures, `build.py` makes the bank and runs `bake.c` (light computed in advance), result in `game/level/`.
- `prepare.py`: fetches the people from Microsoft Rocketbox (MIT) at build time; they are not in this repo.
- The workflow `vr-rescue` (branch `vr-rescue`) builds the APK.
Everything else (bank, textures, pistol, sounds) is made by the code here.
