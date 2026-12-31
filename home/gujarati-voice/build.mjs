// node home/gujarati-voice/build.mjs   Packs the voice maker and the words into one file for the Mac: make-voice.sh
import fs from 'node:fs'; import vm from 'node:vm';
const at = f => new URL(f, import.meta.url), c = {}; c.globalThis = c; vm.createContext(c); vm.runInContext(fs.readFileSync(at('../../cloud/site/math/guj-data.js'), 'utf8'), c);
const D = c.MQGujData, seen = new Set(), fresh = t => !seen.has(t) && !!seen.add(t), jobs = [];
const cut = (a, n) => { for (let i = 0; i < a.length; i += n) jobs.push(a.slice(i, i + n)); };
const letters = [...D.CONSONANTS, ...D.VOWELS];
for (let i = 0; i < letters.length; i += 5) jobs.push(letters.slice(i, i + 5).flatMap(l => [l.g, l.word.g]).filter(fresh));
cut([...D.NUMBERS.map(n => n.word), ...D.TOPICS.flatMap(t => t.words.map(w => w.g)), ...D.COLORS.map(x => x.g)].filter(fresh), 8);
for (const b of D.BARA) cut(D.SIGNS.map(s => b + s.m).filter(fresh), 6);
const b64 = s => Buffer.from(s).toString('base64').replace(/(.{100})/g, '$1\n'), put = (name, s) => `base64 -D > "$W/work/${name}" <<'EOF_'\n${b64(s)}\nEOF_\n`;
fs.writeFileSync(at('make-voice.sh'), `#!/bin/bash
# Kid Quest: makes the spoken Gujarati clips on this Mac with Maya 2 Native (Apache 2.0). Safe to run again: it carries on where it stopped.
# Everything goes into ~/KidQuestVoice (the program) and Downloads (the clips). Nothing else on the Mac is changed.
S="$HOME/KidQuestVoice"; W="$HOME/Downloads/Kid Quest Gujarati voice"; P="$S/venv/bin/python"; LOG="$W/work/log.txt"
mkdir -p "$S" "$W/work"; fail() { echo; echo "It did not finish: $1"; echo "Please copy this to Claude:"; tail -15 "$LOG"; exit 1; }
[ "$(df -g "$HOME" | tail -1 | awk '{print $4}')" -ge 25 ] || { echo "This needs 25 GB of free space on the Mac."; exit 1; }
echo "1 of 3: getting the program (a few minutes the first time)"
UV="$(command -v uv || ls "$HOME"/Library/Python/*/bin/uv "$HOME/.local/bin/uv" /opt/homebrew/bin/uv 2>/dev/null | head -1)"
if [ -z "$UV" ]; then python3 -m pip install --user -q uv >>"$LOG" 2>&1; UV="$(python3 -c 'import site,os;print(os.path.join(site.USER_BASE,"bin","uv"))')"; fi
[ -x "$UV" ] || fail "could not get the Python installer"
[ -x "$P" ] || "$UV" venv --python 3.12 "$S/venv" >>"$LOG" 2>&1 || fail "could not set up Python"
"$UV" pip install --python "$P" torch==2.8.0 torchaudio==2.8.0 transformers==5.6.2 "numpy>=2" scipy soundfile safetensors pyyaml "huggingface_hub>=1.0" imageio-ffmpeg >>"$LOG" 2>&1 || fail "could not install the voice program"
C=c6b3768; if [ ! -d "$S/maya-$C" ]; then curl -fsSL "https://codeload.github.com/MayaResearch/maya2-native/tar.gz/COMMIT_" -o "$S/maya.tgz" && mkdir -p "$S/tmp" && tar xzf "$S/maya.tgz" -C "$S/tmp" --strip-components 1 && mv "$S/tmp" "$S/maya-$C" || fail "could not get Maya"; fi
${put('maya_mac.py', fs.readFileSync(at('maya_mac.py')))}${put('speak.py', fs.readFileSync(at('speak.py')))}${put('jobs.json', JSON.stringify(jobs))}F="$("$P" -c 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())' 2>>"$LOG")"; [ -x "$F" ] || fail "the sound converter is missing"
echo "2 of 3: getting the voice (about 6 GB, the first time only), then speaking ${seen.size} letters and words. Leave this window open."
speak() { PYTORCH_ENABLE_MPS_FALLBACK=1 caffeinate -i "$P" -W ignore "$W/work/speak.py" "$W/work/jobs.json" "$W" "$F" "$S/maya-$C" 2>>"$LOG"; }
speak; R=$?
if [ $R -gt 2 ]; then echo "The graphics chip stopped it, carrying on without it."; export KQ_CPU=1; speak; R=$?; fi
[ $R = 0 ] || fail "the voice stopped"
[ -f "$W/Listen.html" ] || fail "no clips were made"
echo "3 of 3: packing"; rm -f "$HOME/Downloads/Kid Quest Gujarati voice.zip"
(cd "$HOME/Downloads" && zip -qr "Kid Quest Gujarati voice.zip" "Kid Quest Gujarati voice" -x "*/work/*"); open "$W/Listen.html"
echo "DONE. In Downloads: Kid Quest Gujarati voice.zip"
`.replace('COMMIT_', 'c6b376868e268551d065c4206193e96257bef4a1'), { mode: 0o755 });
console.log(jobs.length, 'groups,', seen.size, 'clips');
