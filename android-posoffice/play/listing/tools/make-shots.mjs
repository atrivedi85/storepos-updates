// Raw phone pictures for the Play listing: the real back office page in phone mode with the pretend store from source/test/phone
// (renamed here to "Sample Corner Shop", everyday made-up items, made-up sales). No server, no real data.
//   node android-posoffice/play/listing/tools/make-shots.mjs "$PWD" /tmp/po-raw
// Picture 8 (widget settings) is a native Android screen, so it is DRAWN here from the same words and colours as
// activity_widget_config.xml / WidgetData.java. Replace it with a real phone capture when there is one.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const repo = path.resolve(process.argv[2] || process.cwd()), out = process.argv[3] || '/tmp/po-raw'; fs.mkdirSync(out, { recursive: true });
const { phoneHtml } = await import(pathToFileURL(path.join(repo, 'source/test/phone/page.mjs')));
const require = createRequire('/opt/npm-tools/node_modules/'); const puppeteer = require('puppeteer-core');

let html = phoneHtml(repo, { role: 'owner', app: true });
const swap = (from, to) => { if (!(from instanceof RegExp ? from.test(html) : html.includes(from))) throw new Error('pretend store changed, cannot find ' + from); html = html.replace(from, () => to); };
// everyday items only; the places that are low or out of stock in the pretend store stay the same
const items = [['Sparkling Water Lime 12oz', 'Drinks', 1.49, .6], ['Sparkling Water Berry 12oz', 'Drinks', 1.49, .6], ['Sparkling Water Lemon 12oz', 'Drinks', 1.49, .6], ['Cold Brew Coffee', 'Drinks', 3.99, 1.8], ['Phone Car Mount', 'Accessories', 14.99, 6], ['Cola 12-pack', 'Drinks', 7.99, 4.5], ['Iced Tea Peach 20oz', 'Drinks', 2.29, 1.1], ['AA Batteries 4-pack', 'Household', 5.99, 2.4], ['Paper Towels Roll', 'Household', 2.49, 1.2], ['Hand Sanitizer 8oz', 'Household', 3.49, 1.4], ['Umbrella Compact', 'Accessories', 9.99, 3.5], ['Sunglasses Classic', 'Accessories', 12.99, 5], ['Energy Drink 16oz', 'Drinks', 3.49, 1.9], ['Bottled Water', 'Drinks', 1.29, .4], ['Sports Drink 20oz', 'Drinks', 2.29, 1.2], ['Potato Chips Large', 'Snacks', 3.29, 1.7], ['Gummy Bears', 'Candy', 1.99, .9], ['Trail Mix 6oz', 'Snacks', 4.99, 2.6], ['Chocolate Bar', 'Candy', 1.79, .9], ['Mint Gum', 'Candy', 1.49, .7], ['Charger USB-C', 'Accessories', 9.99, 3], ['Phone Cable 6ft', 'Accessories', 7.99, 2.5], ['Greeting Card', 'Household', 3.99, 1], ['Tote Bag', 'Accessories', 6.99, 2.5], ['Pretzel Twists', 'Snacks', 2.79, 1.4]];
swap(/var NAMES = \[\[[^\n]*\]\];/, 'var NAMES = ' + JSON.stringify(items) + ';');
swap('makeDay(ds, d === 0', 'makeDay(ds + 8 * 3600e3, d === 0');        // the shop opens at 8 in the morning
swap('[[18.99, \'Sam\'], [64.5, \'Dana\']]', '[[6.49, \'Sam\'], [14.99, \'Dana\']]');
swap('cat: \'Disposables\', cost: 11', 'cat: \'Drinks\', cost: 1');
html = html.split('Sample Smoke Shop').join('Sample Corner Shop');
const ask = fs.readFileSync(path.join(repo, 'source/app/askpos.js'), 'utf8').replace(/<\/script>/g, '<\\/script>');
const i = html.lastIndexOf('</body>'); html = html.slice(0, i) + '<script>' + ask + '</script>' + html.slice(i);

const tmp = path.join(os.tmpdir(), 'po-listing.html'); fs.writeFileSync(tmp, html);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'], env: { ...process.env, TZ: 'America/Chicago' } });
const wait = ms => new Promise(r => setTimeout(r, ms));
const view = { width: 432, height: 648, deviceScaleFactor: 2.5, isMobile: true, hasTouch: true };   // = 1080 x 1620
const p = await b.newPage(); await p.setViewport(view);
const errors = []; p.on('pageerror', e => errors.push(e.message));
await p.evaluateOnNewDocument(() => { const R = Date, off = new R('2026-12-18T17:40:00-06:00').getTime() - R.now(); window.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + off); } static now() { return R.now() + off; } }; });
await p.goto('file://' + tmp); await wait(1200);
await p.addStyleTag({ content: '#webAcctBar{display:none!important}body.bo-phone.webacct #app{height:100dvh!important}::-webkit-scrollbar{display:none}' });
const ev = (f, a) => p.evaluate(f, a);
const shot = async name => { await wait(700); await p.screenshot({ path: path.join(out, name + '.png') }); console.log('saved', name); };
await shot('today');
await ev(() => A.go({ v: 'phsales' })); await shot('sales');
await ev(() => { const o = S.ph.sales.rows.find(x => x.status === 'paid' && x.lines.length === 3); S.ph.sales.rows = [o, ...S.ph.sales.rows.filter(x => x !== o)]; S.ph.open = o.id; phSalesUpd(); }); await shot('sale-detail');
await ev(() => { S.ph.open = null; S.ph.ifilter = 'low'; A.go({ v: 'items' }); }); await shot('low-stock');
await ev(() => { S.ph.ifilter = 'all'; render(); const x = S.products.find(q => q.name === 'Cola 12-pack'); A.phItem({ v: x.sku }); document.getElementById('phPrice').value = '8.49'; }); await shot('price');
await ev(() => closeModal());
if (!await ev(() => !!document.querySelector('footer.phnav [data-askpos-open]'))) throw new Error('the phone Ask button is missing');
await ev(() => {
  const ids = S.products.filter(q => q.name.startsWith('Sparkling Water')).map(q => String(q.sku));
  window.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ reply: 'Raise all three sparkling waters by 25 cents.', actions: [{ kind: 'price', ids, add: 0.25 }] }) });
  document.querySelector('footer.phnav [data-askpos-open]').click(); document.getElementById('ap_text').value = 'Raise all sparkling water by 25 cents'; document.querySelector('#askpos [data-ap="send"]').click();
}); await wait(500);
await ev(() => { document.getElementById('ap_text').value = ''; document.activeElement.blur(); document.getElementById('ap_text').placeholder = 'Type what you want'; }); await shot('ask');
await ev(() => { AskPOS.close(); document.querySelector('.ph')?.scrollTo?.(0, 0); A.go({ v: 'reports' }); }); await wait(500); await shot('reports');

// widget settings (drawn)
const metrics = [["Today's sales total", 1], ['Number of sales today', 0], ['Average sale today', 1], ['Cash today', 1], ['Card today', 1], ['Refunds today', 1], ["Yesterday's total", 1], ['This week so far (from Sunday)', 1]];
const on = [0, 1, 2, 3, 4, 7];
const w = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#0B1424;color:#fff;font:16px Roboto,Inter,sans-serif;padding:20px}h1{font-size:22px;margin:0}p{margin:6px 0 0;color:#9DB0CC;font-size:15px}.n{color:#7CC0FF;font-weight:700;margin-top:2px}.t{color:#7CC0FF;font-weight:700;font-size:12px;margin-top:14px}
.c{display:flex;align-items:center;gap:14px;min-height:50px}.c i{width:18px;height:18px;border:2px solid #9DB0CC;border-radius:3px;flex:none}.c.on i{background:#2F7DE1;border-color:#2F7DE1;position:relative}.c.on i:after{content:'';position:absolute;left:5px;top:1px;width:5px;height:11px;border:solid #fff;border-width:0 2.5px 2.5px 0;transform:rotate(45deg)}.c span{font-size:15px}
.b{height:48px;margin-top:10px;background:#2F7DE1;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:17px}.x{height:40px;margin-top:8px;background:#16253F;color:#9DB0CC;font-size:15px}</style>
<h1>What should this widget show?</h1><p>Pick up to 8 numbers (medium widget).</p><div class="n">${on.length} of 8 picked</div><div class="t">NUMBERS TO SHOW</div>
${metrics.map(([t, m], k) => `<div class="c ${on.includes(k) ? 'on' : ''}"><i></i><span>${t}${m ? ' <small style="color:#9DB0CC">(owner, manager, reports)</small>' : ''}</span></div>`).join('')}
<div class="b">Save</div><div class="b x">Cancel</div>`;
const q = await b.newPage(); await q.setViewport(view); await q.setContent(w); await wait(300); await q.screenshot({ path: path.join(out, 'widget.png') }); console.log('saved widget');
await b.close(); if (errors.length) { console.log(errors); process.exit(1); }
