// Makes the phone pictures of the Back Office (made-up "Sample Smoke Shop", made-up numbers) in headless Chrome.
//   NODE_PATH=/opt/npm-tools/node_modules node source/test/phone/shots.mjs "$PWD" /mnt/user-data/outputs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module';
import { phoneHtml } from './page.mjs';
const repo = process.argv[2] || process.cwd(), out = process.argv[3] || '/tmp/posoffice-shots'; fs.mkdirSync(out, { recursive: true });
const require = createRequire('/opt/npm-tools/node_modules/'); const puppeteer = require('puppeteer-core');
const tmp = path.join(os.tmpdir(), 'posoffice-shot.html'); fs.writeFileSync(tmp, phoneHtml(repo, { role: 'owner', app: true }));
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 780, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto('file://' + tmp); await new Promise(r => setTimeout(r, 900));
const wait = ms => new Promise(r => setTimeout(r, ms));
const shot = async name => { await wait(500); await p.screenshot({ path: path.join(out, 'posoffice-' + name + '.png') }); console.log('saved', name); };
const ev = f => p.evaluate(f);
await shot('1-today');
await ev(() => { A.go({ v: 'phsales' }); }); await shot('2-sales-history');
await ev(() => { document.querySelector('[data-a="phSaleOpen"]').click(); }); await shot('2b-sale-detail');
await ev(() => { S.ph.ifilter = 'low'; A.go({ v: 'items' }); }); await shot('3-low-stock');
await ev(() => { A.phItem({ v: phLow()[0].sku }); const pr=document.getElementById('phPrice'),st=document.getElementById('phStock'); if(pr)pr.value='12.99'; if(st)st.value='24'; }); await shot('4-item-price-change');
await ev(() => { closeModal(); S.screen = 'settings'; A.setTab({ v: 'members' }); }); await wait(500); await shot('5-members');
await ev(() => { A.go({ v: 'reports' }); }); await shot('6-reports');
await ev(() => { S.ph.rr = 'best'; render(); }); await shot('6b-best-sellers');
await ev(() => { A.go({ v: 'phnotif' }); }); await shot('7-notifications');
await b.close();
