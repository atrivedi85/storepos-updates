// node home/gujarati-voice/build.mjs <out.command>   Packs speak.py and the list of words into one file for the Mac.
import fs from 'node:fs'; import vm from 'node:vm';
const at = f => new URL(f, import.meta.url), c = {}; c.globalThis = c; vm.createContext(c); vm.runInContext(fs.readFileSync(at('../../cloud/site/math/guj-data.js'), 'utf8'), c);
const D = c.MQGujData, seen = new Map(), add = (t, short) => seen.has(t) || seen.set(t, { text: t, short });
for (const l of [...D.CONSONANTS, ...D.VOWELS]) { add(l.g, true); add(l.word.g, false); }
for (const n of D.NUMBERS) add(n.word, D.pieces(n.word).length === 1);
for (const w of [...D.TOPICS.flatMap(t => t.words), ...D.COLORS]) add(w.g, D.pieces(w.g).length === 1);
for (const b of D.BARA) for (const s of D.SIGNS) add(b + s.m, true);
const b64 = s => Buffer.from(s).toString('base64').replace(/(.{100})/g, '$1\n');
fs.writeFileSync(process.argv[2], `#!/bin/bash
# Kid Quest: makes the spoken Gujarati clips on this Mac with the Ad Maker's voice. Safe to run again: it carries on where it stopped.
# It changes nothing else on the Mac. Result: "Kid Quest Gujarati voice.zip" in Downloads.
D="$HOME/TrivediHome"; W="$HOME/Downloads/Kid Quest Gujarati voice"; P="$D/venv/bin/python"; F="$D/bin/ffmpeg"
[ -x "$P" ] && [ -x "$F" ] || { echo "The Ad Maker voice is not on this Mac. Please tell Claude."; exit 1; }
mkdir -p "$W/work"; echo "Making the Gujarati voice. Leave this window open."
base64 -D > "$W/work/speak.py" <<'EOF1' 
${b64(fs.readFileSync(at('speak.py')))}
EOF1
base64 -D > "$W/work/words.json" <<'EOF2'
${b64(JSON.stringify({ items: [...seen.values()] }))}
EOF2
caffeinate -i "$P" -W ignore "$W/work/speak.py" "$W/work/words.json" "$W" "$F" 2>"$W/work/errors.txt"
if [ -f "$W/Listen.html" ]; then rm -f "$HOME/Downloads/Kid Quest Gujarati voice.zip"; (cd "$HOME/Downloads" && zip -qr "Kid Quest Gujarati voice.zip" "Kid Quest Gujarati voice" -x "*/work/*"); open "$W/Listen.html"; echo "DONE. The file is in Downloads: Kid Quest Gujarati voice.zip"
else echo "It did not finish. Please send Claude this:"; tail -15 "$W/work/errors.txt"; fi
`, { mode: 0o755 });
console.log(seen.size, 'clips');
