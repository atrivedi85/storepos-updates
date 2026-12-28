# Rescue VR (Meta Quest), work in progress
A shooting game for the owner's own headset, installed as an app (not from a store). Four stages picked from a menu: bank robbery, movie theater hostages, zombies (5 waves), firing range. Pistol and automatic rifle.
- `game/`: Godot 4.8 project (Compatibility renderer). `world.gd` bank, `person.gd` + `posemod.gd` people (movement, gun hold, falling), `gun.gd`, `player.gd` headset controls, `game.gd` menu, stage loading, shooting, `stage.gd` what a stage must answer, `raid.gd` bank and theater, `horde.gd` zombies, `shooting_range.gd` range, `sfx.gd` sounds, `bot.gd` robot player for tests (`STAGE=bank|theater|street|range`, `BOT=1`, `bad`, `idle`, `hub`, `pose`).
- `level/`: `tex.py`, `tex2.py` make the textures, `kit.py` the building parts, `bank.py`, `theater.py`, `street.py`, `range.py` one place each (`SPP=80 DEN=.065 python3 theater.py`), running `bake.c` (light computed in advance), result in `game/level/`.
- `prepare.py`: fetches the people from Microsoft Rocketbox (MIT) at build time; they are not in this repo.
- The workflow `vr-rescue` (branch `vr-rescue`) builds the APK.
Everything else (bank, textures, pistol, sounds) is made by the code here.
