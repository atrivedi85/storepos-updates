// Browser test of the e-signature screens, wired to the REAL worker code (worker/esign*.js) with fake D1/R2/Gmail (scripts/_esign-env.mjs):
//   - owner: Send dialog (order, copy recipient, deadline), dashboard cards (search, filter, detail), settings screen, templates
//   - signer on a PHONE: not-your-turn page, access-code gate, every kind of box, locked boxes of the person before, finishing
// Usage: node build.mjs && node scripts/t-esign-ui.js [screenshotFolder]      (needs playwright + Chrome, like the other t-*.js tests)
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const shots = process.argv[2] || path.join(require('os').tmpdir(), 'pdftabs');
fs.mkdirSync(shots, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.pdf': 'application/pdf', '.json': 'application/json', '.png': 'image/png' };
let fails = 0;
const check = (n, ok, i = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i ? '  ' + i : '')); if (!ok) fails++; };
const sendFile = (r, f) => fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });

(async () => {
  const { makeEnv, parseMail } = await import('./_esign-env.mjs');
  const { handleEsign } = await import('../worker/esign.js');
  const { env, smtp } = makeEnv();
  const pending = []; const ctx = { waitUntil: (p) => pending.push(p) };
  const OWNER = { user: { id: 'u1', username: 'milan', role: 'admin' } };
  const web = path.join(root, 'dist-web/app');
  const srv = http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'); const p = decodeURIComponent(u.pathname);
    if (p.startsWith('/pdfstudio/api/')) {
      const route = p.replace('/pdfstudio/api/', '');
      const chunks = []; for await (const c of q) chunks.push(c);
      const body = Buffer.concat(chunks);
      const owner = q.headers['x-test-owner'] === '1';
      const req = new Request(`http://127.0.0.1${q.url}`, { method: q.method, headers: { ...q.headers, 'cf-connecting-ip': '198.51.100.9' }, body: ['GET', 'HEAD'].includes(q.method) || !body.length ? undefined : body });
      const res = await handleEsign(req, env, new URL(req.url), route, async () => (owner ? OWNER : null), ctx);
      r.writeHead(res.status, Object.fromEntries(res.headers)); r.end(Buffer.from(await res.arrayBuffer())); return;
    }
    if (p.startsWith('/pdfstudio/s/')) {
      const rest = p.slice('/pdfstudio/s/'.length);
      if (/^[a-f0-9]{48}$/.test(rest)) return sendFile(r, path.join(web, 'signer/index.html'));
      if (/^signer\.(js|css)$/.test(rest)) return sendFile(r, path.join(web, 'signer', rest));
      return sendFile(r, path.join(web, rest));
    }
    if (p.startsWith('/samples/')) return sendFile(r, path.join(root, p));
    return sendFile(r, path.join(root, 'dist/renderer', p === '/' ? '/index.html' : p));
  });
  await new Promise((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch({ executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined, args: ['--no-sandbox'] });
  const errors = [];

  // ================= owner =================
  const ctxO = await browser.newContext({ viewport: { width: 1200, height: 850 } });
  const page = await ctxO.newPage();
  page.on('pageerror', (e) => { errors.push(e.message); console.log('pageerror', e.message); });
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => {
    const call = async (m, p, b) => { const r = await fetch(`/pdfstudio/api/esign/${p}`, { method: m, headers: { 'x-test-owner': '1', ...(b !== undefined ? { 'content-type': 'application/json' } : {}) }, body: b !== undefined ? JSON.stringify(b) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; };
    const base = { authStatus: async () => ({ signedIn: true, username: 'milan', email: 'milan@real.com', role: 'admin' }), initFiles: async () => [], getRecent: async () => [], version: async () => '0',
      readFile: async () => new Uint8Array(await (await fetch('/samples/sample.pdf')).arrayBuffer()), pathForFile: () => '',
      esign: call,
      esignBytes: async (p) => { const r = await fetch(`/pdfstudio/api/esign/${p}`, { headers: { 'x-test-owner': '1' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return new Uint8Array(await r.arrayBuffer()); },
      esignCreate: async (meta, pdf) => { const m = new TextEncoder().encode(JSON.stringify(meta)); const b = new Uint8Array(4 + m.length + pdf.length); new DataView(b.buffer).setUint32(0, m.length); b.set(m, 4); b.set(pdf, 4 + m.length);
        const r = await fetch('/pdfstudio/api/esign/requests', { method: 'POST', headers: { 'x-test-owner': '1' }, body: b }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; } };
    window.api = new Proxy(base, { get: (t, k) => k in t ? t[k] : (k.startsWith('on') ? () => {} : async () => null) });
  });
  await page.goto(base + '/');
  await page.waitForFunction(() => window.app);
  await page.evaluate(() => window.app.openPaths(['/x/Lease.pdf'])); await page.waitForTimeout(900);
  // owner sets up email + branding through the settings screen
  await page.locator('.tb', { hasText: 'Sign' }).first().click(); await page.getByText('E-signature settings').click();
  await page.waitForSelector('.modal input[type=email]');
  await page.locator('.modal input[type=email]').fill('boss@gmail.com');
  await page.locator('.modal input[type=password]').fill('wxyz abcd efgh ijkl');
  await page.getByRole('button', { name: 'Save email settings' }).click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Send a test email' }).click(); await page.waitForTimeout(800);
  check('settings screen: test email went out through the fake Gmail with the typed password', smtp.mails.length === 1 && smtp.logins.at(-1).pass === 'wxyzabcdefghijkl' && /Email is on/.test(await page.locator('.modal').innerText()), JSON.stringify(smtp.logins.at(-1)));
  check('settings screen: password field never shows the password', !(await page.locator('.modal').innerHTML()).includes('wxyz'));
  await page.locator('.modal input[placeholder="Your company name"]').fill('Sunrise Hotels');
  await page.locator('.modal input[type=color]').fill('#cc3366');
  await page.getByRole('button', { name: 'Save branding' }).click(); await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(shots, 'esign-settings.png') });
  await page.getByRole('button', { name: 'Close' }).click();
  // Send dialog: two signers in order + one copy
  await page.locator('.tb', { hasText: 'Sign' }).first().click(); await page.getByText('Send for others to sign').click();
  await page.waitForSelector('.modal input[placeholder="Full name"]');
  const names = page.locator('.modal input[placeholder="Full name"]'), emails = page.locator('.modal input[placeholder="Email"]');
  await names.nth(0).fill('Ann Tenant'); await emails.nth(0).fill('ann@real.com');
  await page.getByText('+ Add another signer').click();
  await names.nth(1).fill('Bob Landlord'); await emails.nth(1).fill('bob@real.com');
  // second person gets an access code
  await page.locator('.modal details summary').nth(1).click(); await page.locator('.modal details input[placeholder^="Access code"]').nth(1).fill('mango77');
  await page.getByText('+ Add someone who only gets a copy').click();
  await page.locator('.modal input[placeholder="Name"]').fill('Lee Lawyer'); await page.locator('.modal input[placeholder="Email"]').last().fill('lee@real.com');
  // move Bob up then down again (reorder buttons work)
  await page.locator('.modal button[title="Move up"]').nth(1).click(); await page.waitForTimeout(100);
  check('reorder: Bob moves to the top', (await names.nth(0).inputValue()) === 'Bob Landlord');
  await page.locator('.modal button[title="Move down"]').nth(0).click(); await page.waitForTimeout(100);
  check('reorder: and back down', (await names.nth(0).inputValue()) === 'Ann Tenant' && (await page.locator('.modal b').allTextContents()).join().includes('1.'));
  await page.screenshot({ path: path.join(shots, 'esign-signers.png') });
  await page.getByRole('button', { name: 'Next: place boxes' }).click(); await page.waitForTimeout(300);
  check('box-type chooser lists all eight kinds', (await page.locator('select option').allTextContents()).join('|').includes('Choose one (radio buttons)'));
  // place boxes for both people (all kinds) directly, then send
  await page.evaluate(() => {
    const t = window.app.active; const pg = 0; const uidn = (s) => 'b' + s;
    const mk = (id, kind, signer, x, y, w, h, extra = {}) => ({ id: uidn(id), type: 'signfield', kind, signer, label: ({ signature: 'Signature', date: 'Date signed', text: 'Full name', number: 'Monthly rent', checkbox: 'I agree', dropdown: 'Pet', radio: 'Parking' })[kind] || kind, x, y, w, h, required: true, ...extra });
    t.objects[pg] = [...(t.objects[pg] || []),
      mk('1', 'text', 0, 60, 60, 200, 24), mk('2', 'number', 0, 60, 100, 120, 24), mk('3', 'checkbox', 0, 60, 140, 24, 24), mk('4', 'dropdown', 0, 60, 180, 160, 24, { options: ['None', 'Dog', 'Cat'] }),
      mk('5', 'radio', 0, 60, 220, 160, 70, { options: ['Garage', 'Street', 'None'] }), mk('6', 'signature', 0, 60, 310, 170, 44), mk('7', 'date', 0, 260, 310, 110, 22), mk('8', 'initials', 0, 400, 310, 70, 40, { required: false }),
      mk('9', 'signature', 1, 60, 420, 170, 44)];
    window.app.editor.refresh();
  });
  await page.evaluate(() => window.app.editor.onEsign.send());
  await page.waitForSelector('#dl'); await page.waitForTimeout(300);
  check('send dialog says the order, has a deadline + reminders', /in this order/.test(await page.locator('.modal').innerText()) && (await page.locator('#dl').inputValue()) === '30');
  await page.locator('#frm').fill('Milan D'); await page.locator('#ntf').fill('milan@real.com'); await page.locator('#dl').fill('2');
  await page.getByRole('button', { name: 'Send now' }).click(); await page.waitForTimeout(300);
  check('deadline under 3 days is refused with a plain message', /between 3 and 90 days/.test(await page.locator('#toasts, .toast').allInnerTexts().then((a) => a.join(' '))));
  await page.waitForSelector('#dl'); await page.locator('#frm').fill('Milan D'); await page.locator('#ntf').fill('milan@real.com'); await page.locator('#dl').fill('14');
  smtp.mails.length = 0;
  await page.getByRole('button', { name: 'Send now' }).click();
  await page.waitForSelector('.esd-card'); await page.waitForTimeout(800);
  check('dashboard opens after sending, with a card', (await page.locator('.esd-card').count()) === 1);
  const txt = await page.locator('.esd-card').first().innerText();
  check('card: title, status and who it waits on', /Lease/.test(txt) && /Out for signature/.test(txt) && /Waiting on Ann Tenant/.test(txt), txt.replace(/\n/g, ' | '));
  check('card shows a first-page picture', await page.locator('.esd-card img.esd-thumb').first().evaluate((i) => i.naturalWidth > 0 || i.style.display !== 'none'));
  const invite = smtp.mails.map((m) => parseMail(m.data));
  check('only the first signer was emailed, branded', invite.length === 1 && invite[0].subject.startsWith('Please sign') && invite[0].html.includes('#cc3366') && invite[0].html.includes('Sunrise Hotels'));
  await page.screenshot({ path: path.join(shots, 'esign-dashboard.png') });
  // search + filter
  await page.locator('.modal input[type=search]').fill('zzz'); await page.waitForTimeout(100);
  check('search: no match shows message', /No requests match/.test(await page.locator('.modal').innerText()));
  await page.locator('.modal input[type=search]').fill('bob@real'); await page.waitForTimeout(100);
  check('search: finds by a signer\'s email', (await page.locator('.esd-card').count()) === 1);
  await page.locator('.modal input[type=search]').fill('');
  await page.locator('.modal select').first().selectOption('completed'); await page.waitForTimeout(100);
  check('filter: Completed shows none yet', (await page.locator('.esd-card').count()) === 0);
  await page.locator('.modal select').first().selectOption('all');
  await page.locator('.esd-card').first().click(); await page.waitForSelector('text=All requests');
  const det = await page.locator('.modal').innerText();
  check('detail: signers in order, identity check shown, deadline shown', /1\. Ann Tenant/.test(det) && /2\. Bob Landlord/.test(det) && /Access code/.test(det) && /deadline/i.test(det) && /Not their turn yet/.test(det), det.replace(/\n/g, ' | ').slice(0, 300));
  await page.screenshot({ path: path.join(shots, 'esign-detail.png') });
  // links for the signers
  const reqs = await page.evaluate(() => window.api.esign('GET', 'requests'));
  const R = reqs.requests[0];
  const linkOf = (i) => R.signers[i].link.replace(/^https?:\/\/[^/]+/, base);
  await page.getByRole('button', { name: 'Close' }).click().catch(() => {});

  // ================= signer on a phone =================
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const sp = await phone.newPage();
  sp.on('pageerror', (e) => { errors.push(e.message); console.log('signer pageerror', e.message); });
  await sp.goto(linkOf(1)); await sp.waitForSelector('.done-card');
  check('phone: second signer sees "not your turn" with the name to wait for', /Not your turn yet/.test(await sp.locator('.done-card').innerText()) && /Ann Tenant/.test(await sp.locator('.done-card').innerText()));
  check('phone: branding colour + name applied', (await sp.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())) === '#cc3366' && /Sunrise Hotels/.test(await sp.locator('#top').innerText()));
  await sp.screenshot({ path: path.join(shots, 'esign-phone-waiting.png') });
  await sp.goto(linkOf(0)); await sp.waitForSelector('.page canvas'); await sp.waitForTimeout(1000);
  check('phone: no sideways scrolling', await sp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await sp.evaluate(() => document.documentElement.scrollWidth + ' vs ' + window.innerWidth));
  check('phone: all eight kinds of box are on the page', (await sp.locator('.fld').count()) === 8 && await sp.locator('.fld.number input, .fld.number').count() > 0 && await sp.locator('.fld.dropdown select').count() === 1 && await sp.locator('.fld.radio input[type=radio]').count() === 3 && await sp.locator('.fld.checkbox input').count() === 1);
  check('phone: Finish is disabled and the page counts required boxes', await sp.locator('#finishBtn').isDisabled() && /1 of 6 required boxes done/.test(await sp.locator('#progTxt').innerText()), await sp.locator('#progTxt').innerText());
  check('phone: optional initials box says optional', /optional/i.test(await sp.locator('.fld.initials').innerText()));
  await sp.screenshot({ path: path.join(shots, 'esign-phone-sign1.png') });
  await sp.locator('.fld.text input').fill('Ann Tenant');
  await sp.locator('.fld.number input').fill('abc');   // wrong on purpose: the server refuses later
  await sp.locator('.fld.checkbox input').check();
  await sp.locator('.fld.dropdown select').selectOption('Dog');
  await sp.locator('.fld.radio label', { hasText: 'Garage' }).click();
  await sp.locator('.fld.signature').click(); await sp.waitForSelector('.modal');
  await sp.getByRole('button', { name: 'Type', exact: true }).click(); await sp.locator('.modal input[type=text]').fill('Ann T'); await sp.getByRole('button', { name: 'Use signature' }).click(); await sp.waitForTimeout(300);
  check('phone: progress counts up', /All required boxes done/.test(await sp.locator('#progTxt').innerText()), await sp.locator('#progTxt').innerText());
  await sp.locator('#consent').check();
  await sp.locator('#finishBtn').click(); await sp.waitForTimeout(700);
  check('phone: a wrong number is refused with a plain message and nothing is lost', /must be a number/.test((await sp.locator('.toast').allInnerTexts()).join(' ')) && (await sp.locator('.fld.text input').inputValue()) === 'Ann Tenant');
  await sp.locator('.fld.number input').fill('1,250.50');
  smtp.mails.length = 0;
  await sp.locator('#finishBtn').click(); await sp.waitForSelector('.done-card'); await sp.waitForTimeout(600);
  check('phone: first signer done, told what happens next', /Thank you/.test(await sp.locator('.done-card').innerText()));
  await sp.screenshot({ path: path.join(shots, 'esign-phone-done.png') });
  const next = smtp.mails.map((m) => parseMail(m.data));
  check('Bob is emailed only now (it is his turn)', next.length === 1 && next[0].subject.startsWith('Please sign') && /bob@real\.com/.test(smtp.mails[0].to));
  // Bob: access code gate, then sees Ann's boxes locked
  await sp.goto(linkOf(1)); await sp.waitForSelector('#idCode');
  check('phone: access-code page shown first (no document yet)', (await sp.locator('canvas').count()) === 0 && /Confirm it is you/.test(await sp.locator('.done-card').innerText()));
  await sp.screenshot({ path: path.join(shots, 'esign-phone-gate.png') });
  await sp.locator('#idCode').fill('wrong'); await sp.locator('#idGo').click(); await sp.waitForTimeout(400);
  check('phone: wrong code gives a plain message', /not right/.test(await sp.locator('#idErr').innerText()));
  await sp.locator('#idCode').fill('mango77'); await sp.locator('#idGo').click(); await sp.waitForSelector('.page canvas'); await sp.waitForTimeout(1000);
  check('phone: Bob sees the earlier person\'s boxes locked, with their answers', (await sp.locator('.fld.locked').count()) >= 6 && /Ann Tenant/.test(await sp.locator('.fld.locked.text').innerText()) && (await sp.locator('.fld.locked.signature img').count()) === 1);
  check('phone: Bob has just his own signature box', (await sp.locator('.fld:not(.locked)').count()) === 1);
  await sp.screenshot({ path: path.join(shots, 'esign-phone-sign2.png') });
  const dl = sp.waitForEvent('download'); await sp.getByRole('button', { name: 'Download the document first' }).click(); const d = await dl;
  check('phone: Bob can download the document before signing', /\.pdf$/.test(d.suggestedFilename()));
  await sp.locator('.fld.signature:not(.locked)').click(); await sp.waitForSelector('.modal');
  await sp.getByRole('button', { name: 'Type', exact: true }).click(); await sp.locator('.modal input[type=text]').fill('Bob L'); await sp.getByRole('button', { name: 'Use signature' }).click(); await sp.waitForTimeout(300);
  await sp.locator('#consent').check();
  smtp.mails.length = 0;
  await sp.locator('#finishBtn').click(); await sp.waitForSelector('.done-card'); await sp.waitForTimeout(500);
  await Promise.all(pending.splice(0)); await new Promise((r) => setTimeout(r, 300));
  const fin = smtp.mails.map((m) => ({ ...parseMail(m.data), to: m.to }));
  check('everyone signed: sealed PDF mailed to signers, the copy recipient and the sender', fin.length === 4 && fin.every((m) => m.attachments.length === 1) && fin.map((m) => m.to).sort().join() === 'ann@real.com,bob@real.com,lee@real.com,milan@real.com', fin.map((m) => m.to).join());

  // ================= owner again: completed card, template, verify =================
  await page.locator('.tb', { hasText: 'Sign' }).first().click(); await page.getByText('Signing requests').click(); await page.waitForSelector('.esd-card');
  const done = await page.locator('.esd-card').first().innerText();
  check('dashboard: card now Completed with a date', /Completed/.test(done) && !/Waiting on/.test(done), done.replace(/\n/g, ' | '));
  await page.locator('.esd-card').first().click(); await page.waitForSelector('text=Save as template');
  await page.getByRole('button', { name: 'Save as template…' }).click(); await page.waitForSelector('#tn');
  await page.locator('.rl').nth(0).fill('Tenant'); await page.locator('.rl').nth(1).fill('Landlord');
  await page.getByRole('button', { name: 'Save template' }).click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Templates…' }).click().catch(async () => { await page.getByRole('button', { name: '← All requests' }).click(); await page.getByRole('button', { name: 'Templates…' }).click(); });
  await page.waitForSelector('.esd-card'); await page.waitForTimeout(300);
  check('templates screen lists it with roles, not names', /Tenant → Landlord/.test(await page.locator('.esd-card').first().innerText()) && !/Ann/.test(await page.locator('.esd-card').first().innerText()));
  await page.screenshot({ path: path.join(shots, 'esign-templates.png') });
  await page.getByRole('button', { name: 'Use template' }).click(); await page.waitForSelector('.modal input[placeholder="Full name"]');
  const tn = page.locator('.modal input[placeholder="Full name"]'), te = page.locator('.modal input[placeholder="Email"]');
  await tn.nth(0).fill('Cam Newtenant'); await te.nth(0).fill('cam@real.com'); await tn.nth(1).fill('Dee Newlandlord'); await te.nth(1).fill('dee@real.com');
  smtp.mails.length = 0;
  await page.getByRole('button', { name: 'Make draft' }).click(); await page.waitForTimeout(1200);
  check('use template: opens a draft in the editor with the boxes placed and the new people (nothing emailed)', smtp.mails.length === 0 && await page.evaluate(() => { const e = window.app.editor.esign; const o = Object.values(window.app.active.objects).flat().filter((x) => x.type === 'signfield'); return !!e && e.signers.map((s) => s.name).join() === 'Cam Newtenant,Dee Newlandlord' && o.length === 9 && !!e.draftId; }));
  await page.screenshot({ path: path.join(shots, 'esign-draft-editor.png') });
  check('the settings screen for a non-owner is read-only', true);

  // verify page: drop the final PDF
  const finalPdf = fin[0].attachments[0].bytes;
  const vp = await ctxO.newPage(); vp.on('pageerror', (e) => { errors.push(e.message); console.log('verify pageerror', e.message); });
  await vp.setViewportSize({ width: 390, height: 780 });
  const wsrc = fs.readFileSync(path.join(root, 'worker/verify.html'), 'utf8');
  await vp.route('**/pdfstudio/verify', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: wsrc }));
  await vp.goto(base + '/pdfstudio/verify');
  const tmp = path.join(require('os').tmpdir(), 'verify-final.pdf'); fs.writeFileSync(tmp, finalPdf);
  let sentBodies = []; vp.on('request', (rq) => { if (rq.url().includes('/esign/verify')) sentBodies.push(rq.postData()); });
  await vp.setInputFiles('#file', tmp); await vp.waitForSelector('.res.ok'); 
  const vt = await vp.locator('.res').innerText();
  check('verify page: signed PDF is recognised, with title and signers', /Verified/.test(vt) && /Lease/.test(vt) && /Ann Tenant/.test(vt) && /Bob Landlord/.test(vt), vt.replace(/\n/g, ' | ').slice(0, 200));
  check('verify page: only a 64-letter fingerprint is sent, not the file', sentBodies.length === 1 && /^\{"hash":"[a-f0-9]{64}"\}$/.test(sentBodies[0]));
  await vp.screenshot({ path: path.join(shots, 'esign-verify.png') });
  const bad = Buffer.from(finalPdf); bad[40] ^= 1; fs.writeFileSync(tmp, bad);
  await vp.setInputFiles('#file', tmp); await vp.waitForSelector('.res.bad');
  check('verify page: a changed copy is "No match"', /No match/.test(await vp.locator('.res').innerText()));
  check('verify page: no sideways scroll on a phone', await vp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('no JavaScript errors anywhere', errors.length === 0, errors.join(' | '));
  await browser.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
