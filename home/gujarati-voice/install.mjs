// node home/gujarati-voice/install.mjs <folder "Kid Quest Gujarati voice">   Puts the finished clips into the game.
import fs from 'node:fs'; import path from 'node:path';
const from = path.join(process.argv[2], 'voice'), math = new URL('../../cloud/site/math/', import.meta.url).pathname;
fs.rmSync(math + 'voice', { recursive: true, force: true }); fs.mkdirSync(math + 'voice');
const ok = fs.readdirSync(from).filter(f => /^[0-9a-f-]+\.mp3$/.test(f)); for (const f of ok) fs.copyFileSync(path.join(from, f), math + 'voice/' + f);
fs.writeFileSync(math + 'guj-voice.js', '/* The spoken clips in voice/, by the letters they say. Made by home/gujarati-voice/install.mjs. */\nwindow.MQGujVoice = {' + ok.map(f => `'${f.slice(0, -4)}':1`).join(',') + '};\n');
console.log(ok.length, 'clips in the game');
