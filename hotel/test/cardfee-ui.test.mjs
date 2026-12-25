// Card payments on the terminal with the hotel's card fee: from Post Payment and from the Card Terminal window, on a computer and on a phone (owner, Dec 25 2026).
//   node --no-warnings hotel/test/cardfee-ui.test.mjs "$PWD" [port]      SHOTS=/some/folder saves pictures. Real rules, real browser, made-up data only.
import assert from 'node:assert/strict'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const repo = path.resolve(process.argv[2] || process.cwd()), port = +process.argv[3] || 8796, root = `http://localhost:${port}`, base = root + '/hotel/', shots = process.env.SHOTS || '';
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
  const card = q => fetch(root + '/_card?' + q).then(r => r.json()), shot = async (pg, n) => { if (shots) await pg.screenshot({ path: path.join(shots, n + '.png') }); }, box = (pg, t) => pg.waitForFunction(x => { const k = document.querySelector('#kbox'); return !!k && k.innerText.includes(x); }, t, { timeout: 9000 });
  const id = await p.evaluate(async () => {
    await op('configSave', { config: { payFeePct: 3 } });
    const w = await op('walkIn', { last: 'Sample', first: 'Dana', depart: addDays(B(), 2), type: 'NK', room: S.config.rooms.find(r => r.type === 'NK').no, rate: 8000, taxExempt: true, dirtyOk: true }); await op('post', { res: w.id, kind: 'charge', code: 'RM', amount: 10000 }); return w.id;
  });
  await p.reload(); await p.waitForSelector('main'); await p.waitForTimeout(500);
  const folio = pg => pg.evaluate(i => openFolio(i), id), get = () => p.evaluate(i => api('/folio?id=' + i), id);
  await folio(p); await p.click('[data-act=postOpen][data-kind=payment]'); await p.waitForSelector('#txPage'); await p.selectOption('#p_code', 'VI'); await p.waitForTimeout(500);
  assert.equal(await p.locator('[data-ka=payRun]').count(), 0); console.log('ok  a hotel with no terminal sees nothing new on Post Payment');
  await p.click('#txPage [data-act=postCancel]');
  await p.evaluate(async () => { await op('cardTermSave', { terminals: [{ name: 'Front desk', ip: '192.168.1.50', port: 10009 }] }); });
  const code = await p.evaluate(async () => (await op('cardPairNew', {})).code); assert.ok((await card('code=' + code)).ok);
  // Post Payment: the button only for a card, takes the typed amount and the fee box with it
  await folio(p); await p.click('[data-act=postOpen][data-kind=payment]'); await p.waitForSelector('#k_payRun', { state: 'attached' });
  await p.selectOption('#p_code', 'CA'); assert.equal(await p.isVisible('[data-ka=payRun]'), false, 'not for cash'); await p.selectOption('#p_code', 'VI'); await p.waitForSelector('[data-ka=payRun]', { state: 'visible' });
  await p.fill('#p_amt', '60.00'); assert.equal(await p.locator('#txPage p.hint:visible', { hasText: 'Run the card on your terminal first' }).count(), 0); await p.waitForTimeout(400); await shot(p, 'pax-1-post-payment'); await p.click('[data-ka=payRun]'); await p.waitForSelector('#k_amt');
  assert.equal(await p.inputValue('#k_amt'), '60.00'); assert.equal(await p.innerText('#k_tot'), await p.evaluate(() => money(6180))); assert.match(await p.innerText('[data-ka=start]'), /61\.80/); await p.waitForTimeout(700); await shot(p, 'pax-2-window');
  await p.uncheck('#k_fee'); assert.match(await p.innerText('[data-ka=start]'), /60\.00/); await p.check('#k_fee'); console.log('ok  Post Payment hands the amount to the terminal window; the fee shows and can be unticked for a debit card');
  await card('say=approve'); await p.click('[data-ka=start]'); await box(p, 'Follow the terminal'); await shot(p, 'pax-3-follow'); await box(p, 'Approved'); assert.match(await p.innerText('#kbox'), /60\.00 \+ \S*1\.80 card fee/); await shot(p, 'pax-4-approved');
  assert.equal((await card('')).last.cents, 6180); await p.click('#kcm [data-ka=close]'); await p.waitForFunction(() => !document.querySelector('#kcm')); await p.waitForSelector('tr.folfee'); await shot(p, 'pax-5-folio');
  let f = await get(); assert.equal(f.balance, 4000); assert.equal(f.lines.filter(l => l.code === 'CCF').length, 1); console.log('ok  approved: 61.80 on the card, the fee is its own green line, the folio is down by 60.00');
  // partly approved: the rest is offered without the fee, and the fee comes back on it
  await card('say=partial'); await p.click('[data-ka=open]'); await p.waitForSelector('#k_amt'); assert.equal(await p.inputValue('#k_amt'), '40.00'); await p.click('[data-ka=start]'); await box(p, 'still due'); assert.match(await p.innerText('#kbox'), /20\.00 is still due \(before the card fee\)/);
  await p.click('[data-ka=rest]'); assert.equal(await p.inputValue('#k_amt'), '20.00'); assert.match(await p.innerText('[data-ka=start]'), /20\.60/); await p.click('#kcm [data-ka=close]'); await p.waitForFunction(() => !document.querySelector('#kcm')); console.log('ok  partly approved');
  // on a phone
  const cx = p.context(), h = await (await b.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, storageState: await cx.storageState() })).newPage(); h.on('pageerror', e => errors.push('PHONE ' + e.message)); h.on('dialog', d => d.accept(''));
  await h.goto(base); await h.waitForSelector('main'); await h.waitForTimeout(700); await folio(h); await h.waitForTimeout(600); await h.evaluate(() => document.querySelector('[data-ka=open]').click()); await h.waitForSelector('#k_amt'); await h.waitForTimeout(300); await shot(h, 'pax-6-phone');
  const wide = await h.evaluate(() => { const k = document.querySelector('#kbox').getBoundingClientRect(), s = document.querySelector('[data-ka=start]').getBoundingClientRect(); return [k.left >= 0, k.right <= innerWidth + 1, s.right <= innerWidth + 1]; }); assert.deepEqual(wide, [true, true, true], 'the window fits a phone'); console.log('ok  the window fits a phone');
  assert.deepEqual(errors, []); console.log('ALL OK');
} finally { await b.close(); server.kill(); }
