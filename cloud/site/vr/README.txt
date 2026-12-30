Drone Blaster VR (trivedipos.com/vr)
A small shooting game for a VR headset's browser (Meta Quest and others); also plays with a mouse.
game.src.js is the source. game.js is built from it and is what the page loads:
  npm i three@0.160.0 esbuild
  npx esbuild game.src.js --bundle --minify --format=iife --target=chrome90 --outfile=game.js
Checked with a pretend headset (the "iwer" WebXR emulator in headless Chrome): enter VR, aim a controller, shoot START, shoot drones.
NOT yet tried on a real headset.

Third party: three.js 0.160.0, MIT License, Copyright 2010-2023 three.js authors (bundled inside game.js).
