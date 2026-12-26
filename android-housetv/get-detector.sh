#!/bin/sh
# Fetches the car finder. These files are not kept in the repo: onnxruntime-web 1.10.0 (an older one, so older TV browsers can run it) (MIT) and YOLOX-Tiny (Apache-2.0).
set -e
A="$(cd "$(dirname "$0")" && pwd)/app/src/main/assets/house"; T=$(mktemp -d)
(cd "$T" && npm pack --silent onnxruntime-web@1.10.0 >/dev/null && tar xzf onnxruntime-web-1.10.0.tgz)
cp "$T/package/dist/ort.wasm.min.js" "$T/package/dist/ort-wasm.wasm" "$T/package/dist/ort-wasm-simd.wasm" "$A/"
curl -fsSL --retry 5 --retry-all-errors -o "$A/yolox_tiny.onnx" https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.onnx
ls -la "$A"
