#!/bin/sh
# Builds assets/house/h3d.js (the turnable 3D house) from web3d/h3d.src.js with three.js (MIT). Not kept in the repo.
set -e
D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); cd "$T"
npm init -y >/dev/null; npm install --silent three@0.160.0 esbuild@0.24.0 >/dev/null
cp "$D/web3d/h3d.src.js" . 
./node_modules/.bin/esbuild h3d.src.js --bundle --minify --format=iife --target=chrome80 --alias:three/addons=./node_modules/three/examples/jsm --outfile="$D/app/src/main/assets/house/h3d.js" --log-level=warning
ls -l "$D/app/src/main/assets/house/h3d.js"
