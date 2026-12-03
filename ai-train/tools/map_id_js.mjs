// Reads a JSON list of ID readings from stdin, prints what the website's mapId() (cloud/src/hotel-ai.js) makes of each one.
// Used only by ai-train/tests/test_map_id_matches_js.py to prove scoring.py's copy gives the same result.
//   node --import ./cloud/test/hooks.mjs ai-train/tools/map_id_js.mjs < readings.json
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { mapId } = await import(path.join(root, 'cloud/src/hotel-ai.js'));
const list = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify(list.map(v => mapId(v))));
