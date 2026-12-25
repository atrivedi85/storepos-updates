// node home/gujarati-voice/install.mjs <folder "Kid Quest Gujarati voice">   Puts the finished clips into the game.
// Only clips listed in voice/groupN.json are used (a rejected one can still lie in the folder). Unsure ones stay out, unless
// the owner has heard them and they are named after the folder:  ... "<folder>" ભ મ ઊંટ
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const from = path.join(process.argv[2] || '', 'voice'), math = fileURLToPath(new URL('../../cloud/site/math/', import.meta.url));
const list = fs.readdirSync(from).filter(f => /^group\d+\.json$/.test(f)).flatMap(f => JSON.parse(fs.readFileSync(path.join(from, f), 'utf8')));
const fine = new Set(process.argv.slice(3)), ok = [...new Set(list.filter(r => !r.unsure || fine.has(r.text)).map(r => r.key))].filter(k => /^[0-9a-f-]+$/.test(k) && fs.existsSync(path.join(from, k + '.mp3')));
if (!ok.length) throw new Error('no clips found in ' + from);
fs.rmSync(math + 'voice', { recursive: true, force: true }); fs.mkdirSync(math + 'voice');
for (const k of ok) fs.copyFileSync(path.join(from, k + '.mp3'), math + 'voice/' + k + '.mp3');
fs.writeFileSync(math + 'guj-voice.js', '/* The spoken clips in voice/, by the letters they say. Made by home/gujarati-voice/install.mjs. */\nwindow.MQGujVoice = {' + ok.map(k => `'${k}':1`).join(',') + '};\n');
console.log(ok.length, 'clips in the game; left out, unsure:', list.filter(r => r.unsure && !fine.has(r.text)).map(r => r.text).join(' ') || 'none');
