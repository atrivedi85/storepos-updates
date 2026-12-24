// The little badge beside a guest's name: a booking from the hotel's own website says WEB, booking sites keep B / E / A / OTA (owner, Dec 24 2026).
//   node --no-warnings hotel/test/webtag-ui.test.mjs "$PWD" [port]      SHOTS=/some/folder saves pictures. Real rules, real browser, made-up data only.
import assert from 'node:assert/strict'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const repo = path.resolve(process.argv[2] || process.cwd()), port = +process.argv[3] || 8797, root = `http://localhost:${port}`, base = root + '/hotel/', shots = process.env.SHOTS || '';
const require = createRequire(process.env.PW_FROM || '/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const server = spawn(process.execPath, ['--no-warnings', path.join(repo, 'hotel/test/server.mjs'), repo, String(port)], { env: { ...process.env, OWNER: '1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => { server.stdout.on('data', d => /ready/.test(d) && ok()); server.on('exit', () => no(new Error('the test server did not start'))); });
const b = await chromium.launch({ args: ['--no-sandbox'] }), errors = [];
try {
  const m = await (await b.newContext()).newPage(); m.on('dialog', d => d.accept(''));
  await m.goto(base); await m.fill('#ln', 'Arpit'); await m.fill('#lu', 'seller@example.com'); await m.fill('#lp', 'masterpassword1'); await m.click('#lf button[type=submit]'); await m.waitForSelector('[data-act=mHotelNew]');
  await m.click('[data-act=mMail]'); await m.fill('#mm_user', 's@example.com'); await m.fill('#mm_pass', 'app pass word'); await m.click('[data-act=mMailSave]'); await m.waitForSelector('#toast:has-text("Saved")');
  await m.click('[data-act=mHotelNew]'); await m.fill('#mh_name', 'Demo Inn'); await m.fill('#mh_ownerName', 'Olive Owner'); await m.fill('#mh_ownerEmail', 'olive@example.com'); await m.selectOption('#mh_template', 'ky55'); if (await m.$('#mh_own')) await m.check('#mh_own'); await m.click('[data-act=mHotelSave]');
  await m.waitForSelector('#linkTxt, #modal .mbox:has-text("link is not shown")'); let link = (await m.$('#linkTxt')) ? await m.inputValue('#linkTxt') : '';
  if (!link) { const mails = await (await fetch(root + '/_mails')).json(), x = mails.filter(y => y.to === 'olive@example.com').pop(); link = /https?:\/\/\S+\?t=[a-f0-9]{64}/.exec(x.text || x.html)[0]; }
  const p = await (await b.newContext({ viewport: { width: 1360, height: 800 } })).newPage(); p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept(''));
  await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', 'ownerpassword1'); await p.fill('#lp2', 'ownerpassword1'); await p.click('#lf button[type=submit]'); await p.waitForSelector('main, #rcCode');
  if (await p.$('#rcOk')) { await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('main'); }
  const slug = await p.evaluate(async () => {
    await op('sellSave', { online: { enabled: true, mode: 'instant' } });
    for (const [last, first, source, x] of [['Sample', 'Dana', 'Phone', {}], ['Sample', 'Eli', 'Expedia', { market: 'OTA' }], ['Sample', 'Finn', 'Booking.com', { market: 'OTA' }], ['Sample', 'Gia', 'Priceline', { market: 'OTA' }]])
      await op('resSave', { last, first, type: 'NK', arrive: B(), depart: addDays(B(), 2), adults: 1, phone: '555-010-0101', source, guarantee: 'Credit card', ...x });
    return 'demo-inn';
  });
  const dates = await p.evaluate(() => [B(), addDays(B(), 2)]);
  const r = await fetch(`${root}/hotel/book/${slug}/api/book`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'NK', plan: 'BAR', arrive: dates[0], depart: dates[1], adults: 2, children: 0, rooms: 1, agree: true, src: 'booking.com page', guest: { first: 'Web', last: 'Sample', email: 'web@example.com', phone: '555-010-0102' } }) });
  assert.equal(r.status, 200, await r.text());
  await p.reload(); await p.waitForSelector('main'); await p.waitForTimeout(600);
  await p.fill('#find', 'Sample'); await p.press('#find', 'Enter'); await p.waitForSelector('td:has-text("Sample, Web")');
  const tag = who => p.evaluate(w => { const td = [...document.querySelectorAll('main td')].find(x => x.innerText.includes(w)); const i = td.querySelector('i.ota'); return i ? [i.innerText, i.title] : null; }, who);
  assert.deepEqual(await tag('Sample, Web'), ['WEB', 'Hotel website'], 'even when the link the guest used names a booking site');
  assert.deepEqual(await tag('Sample, Dana'), null); assert.equal((await tag('Sample, Eli'))[0], 'E'); assert.equal((await tag('Sample, Finn'))[0], 'B'); assert.equal((await tag('Sample, Gia'))[0], 'OTA'); console.log('ok  the list: WEB for the website, B / E / OTA for booking sites, nothing for a phone booking');
  if (shots) await p.screenshot({ path: path.join(shots, 'webtag-1-list.png') });
  await p.evaluate(() => { location.hash = '#home'; }); await p.reload(); await p.waitForSelector('main'); await p.waitForTimeout(600);
  await p.locator('main button:has-text("Tape"), main a:has-text("Tape")').first().click(); await p.waitForSelector('.tside');
  assert.match(await p.locator('.tside').innerText(), /WEB\s*Hotel website/); console.log('ok  the tape chart explains WEB');
  if (shots) await p.screenshot({ path: path.join(shots, 'webtag-2-tape.png') });
  assert.deepEqual(errors, []); console.log('ALL OK');
} finally { await b.close(); server.kill(); }
