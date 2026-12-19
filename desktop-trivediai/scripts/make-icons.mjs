// Makes build/icon.png (512 px) and build/icon.ico: a yellow rounded square with a dark sparkle, like the website logo.
import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#F2B01E"/><path d="M16 5.5l2.8 6.9L25.7 15l-6.9 2.6L16 24.5l-2.8-6.9L6.3 15l6.9-2.6z" fill="#1f1e1d"/></svg>`;
fs.mkdirSync(dir, { recursive: true });
const png = await sharp(Buffer.from(svg), { density: 1536 }).resize(512, 512).png().toBuffer();
fs.writeFileSync(path.join(dir, 'icon.png'), png);
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = await Promise.all(sizes.map(s => sharp(png).resize(s, s).png().toBuffer()));
fs.writeFileSync(path.join(dir, 'icon.ico'), await pngToIco(pngs));
console.log('icons written to', dir);
