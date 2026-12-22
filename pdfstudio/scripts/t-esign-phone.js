// "Send for signature" on a phone (the four steps), wired to the REAL worker code (worker/esign*.js) with fake D1/R2/Gmail.
// Made-up document and people. Usage: node build.mjs && node scripts/t-esign-phone.js [screenshotFolder]
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const root = path.join(__dirname, '..');
const shots = process.argv[2] || path.join(require('os').tmpdir(), 'pdf-esign-phone');
fs.mkdirSync(shots, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
let fails = 0;
const check = (n, ok, i = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i ? '  ' + i : '')); if (!ok) fails++; };

(async () => {
  const { makeEnv } = await import('./_esign-env.mjs');
  const { handleEsign } = await import('../worker/esign.js');
  const { env, smtp } = makeEnv();
  const OWNER = { user: { id: 'u1', username: 'sam', role: 'admin' } };
  const web = path.join(root, 'dist-web/app');
  const api = async (method, route, body, headers = {}) => {
    const req = new Request(`http://127.0.0.1/pdfstudio/api/esign/${route}`, { method, headers: { 'cf-connecting-ip': '198.51.100.9', ...headers }, body });
    return handleEsign(req, env, new URL(req.url), `esign/${route}`, async () => OWNER, { waitUntil: () => {} });
  };
  const srv = http.createServer(async (q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]);
    if (p.startsWith('/pdfstudio/api/esign/')) {
      const chunks = []; for await (const c of q) chunks.push(c);
      const body = Buffer.concat(chunks);
      const res = await api(q.method, p.slice('/pdfstudio/api/esign/'.length), ['GET', 'HEAD'].includes(q.method) || !body.length ? undefined : body, { 'content-type': q.headers['content-type'] || 'application/json', origin: 'http://127.0.0.1' });
      r.writeHead(res.status, Object.fromEntries(res.headers)); r.end(Buffer.from(await res.arrayBuffer())); return;
    }
    if (p.startsWith('/pdfstudio/api/')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(p.endsWith('/me') ? '{"user":{"username":"sam","role":"admin"}}' : '{}'); }
    const f = p === '/' ? 'index.html' : p;
    fs.readFile(path.join(web, f), (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
  });
  await new Promise((r) => srv.listen(0, r));
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 3; n++) { const pg = d.addPage([612, 792]); pg.drawText(`Sample lease, page ${n}`, { x: 60, y: 720, size: 18, font }); }
  const pdf = [...await d.save()];

  for (const [W, H] of [[390, 844], [360, 740]]) {
    console.log(`\n== ${W}x${H} ==`);
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage(); page.setDefaultTimeout(20000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    await page.waitForFunction(() => window.app && document.querySelector('#mhome'));
    // the real sign-in answer of the web bridge is faked above; contacts, profile, settings and sending go to the real worker code
    await page.evaluate(() => { window.api.authStatus = async () => ({ signedIn: true, username: 'sam', email: 'sam@sample-mail.com', role: 'admin' }); });
    await page.evaluate(async () => { await window.api.esign('POST', 'contacts', { contacts: [{ name: 'Alex Morgan', email: 'alex@sample-mail.com', lastUsed: Date.now(), uses: 1 }] }); });
    await page.evaluate((b) => window.app.openBytes(Uint8Array.from(b), 'Sample lease.pdf'), pdf);
    await page.waitForFunction(() => window.app.view?.pages[0].rendered);
    const shot = async (n) => { await page.waitForTimeout(400); await page.screenshot({ path: path.join(shots, `${W}-${n}.png`) }); };
    const text = (sel) => page.locator(sel).innerText();
    const toasts = () => page.locator('#toasts .toast').allInnerTexts().then((a) => a.join(' | '));
    const step = () => page.evaluate(() => document.querySelector('.esm')?.dataset.step || (document.body.classList.contains('msign') ? '2' : ''));
    const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('.esm-body, .esm-dock')].every((e) => e.scrollWidth <= e.clientWidth + 1));
    // (the panel of step 2 stays underneath while a full-screen step covers it)
    const next = async () => page.locator((await page.locator('.esm').count()) ? '.esm [data-act=next]' : '.esm-dock [data-act=next]').tap();

    await page.locator('#mdocBar [data-doc=sign]').tap();
    await page.locator('.msheet [data-id=send]').tap();
    await page.waitForSelector('.esm');
    check('step 1 opens full screen, not the desktop dialog', (await step()) === '1' && (await page.locator('.modal').count()) === 0);
    await shot('1-who');
    await next(); await page.waitForTimeout(200);
    check('an empty name is refused in plain words', /at least one signer/.test(await toasts()) && (await step()) === '1', await toasts());
    await page.getByPlaceholder('Full name').fill('Jamie Rivera');
    await page.getByPlaceholder('Email', { exact: true }).fill('jamie@sample-mail.com');
    check('"Add from contacts" has a drawn icon, no emoji', (await page.locator('[data-act=contacts] svg').count()) === 1 && /^Add from contacts$/.test((await text('[data-act=contacts]')).trim()));
    await page.locator('[data-act=contacts]').tap();
    await page.locator('.cpanel .crow', { hasText: 'Alex Morgan' }).locator('input').check();
    await page.getByRole('button', { name: 'Add selected' }).tap();
    check('the contact becomes the second signer', (await page.getByPlaceholder('Full name').nth(1).inputValue()) === 'Alex Morgan');
    await page.locator('.esm-more summary').nth(1).tap();
    await page.locator('.esm-more').nth(1).getByRole('button', { name: 'Move up' }).tap();
    check('a person can be moved up', (await page.getByPlaceholder('Full name').nth(0).inputValue()) === 'Alex Morgan');
    await page.locator('.esm-more').nth(0).getByRole('button', { name: 'Move down' }).tap();
    await page.getByLabel('Access code', { exact: true }).nth(1).fill('mango77');
    await page.locator('.esm-more').nth(1).locator('input[type=checkbox]').check();
    await page.locator('[data-act=add]').tap();
    await page.locator('.esm-more').nth(2).locator('summary').tap();
    await page.locator('.esm-more').nth(2).getByRole('button', { name: 'Remove this person' }).tap();
    check('add and remove a signer', (await page.getByPlaceholder('Full name').count()) === 2);
    await page.locator('[data-act=add-copy]').tap();
    await page.getByLabel('Name (copy only)').fill('Lee Park');
    await page.getByLabel('Email (copy only)').fill('lee@sample-mail.com');
    await page.locator('.esm-lead').tap(); await page.waitForTimeout(250);   // a tap elsewhere puts the contact suggestions away
    check('step 1 does not scroll sideways', await noSideways());
    await shot('1-who-filled');
    await next(); await page.waitForSelector('.esm-dock');

    check('step 2 shows the page with its own panel, bottom bar away', (await step()) === '2' && !(await page.locator('#mdocBar').isVisible()) && (await page.locator('.page').first().isVisible()));
    const tapPage = async (fx, fy) => { const b = await page.locator('.page').first().boundingBox(); await page.touchscreen.tap(b.x + b.width * fx, b.y + b.height * fy); await page.waitForTimeout(300); };
    const boxes = () => page.evaluate(() => Object.values(window.app.active.objects).flat().filter((o) => o.type === 'signfield').map((o) => ({ signer: o.signer, kind: o.kind, x: o.x, y: o.y, w: o.w, h: o.h, required: o.required, label: o.label, options: o.options })));
    await next(); await page.waitForTimeout(200);
    check('cannot go on without a box', /Tap the page to add at least one box/.test(await toasts()) && (await step()) === '2', await toasts());
    await tapPage(0.35, 0.3);
    check('one tap places a signature box for the first person', (await boxes()).length === 1 && (await boxes())[0].kind === 'signature' && (await boxes())[0].signer === 0);
    const handle = await page.locator('.obj.signfield.sel .handle[data-h=se]').boundingBox();
    check('one big resize handle', handle.width >= 20 && (await page.locator('.obj.sel .handle:visible').count()) === 1, JSON.stringify(handle));
    await shot('2-selected');
    // drag with a finger: the box moves; drag the handle: it grows
    const cdp = await ctx.newCDPSession(page);
    const drag = async (from, dx, dy) => {
      const pt = (x, y) => [{ x, y, id: 1 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
      for (let k = 1; k <= 6; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + dx * k / 6, from.y + dy * k / 6) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(300);
    };
    const was = (await boxes())[0];
    let bb = await page.locator('.obj.signfield').boundingBox();
    await drag({ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }, 40, 60);
    const moved = (await boxes())[0];
    check('a finger drag moves the box', moved.x > was.x + 20 && moved.y > was.y + 30);
    const h2 = await page.locator('.obj.sel .handle[data-h=se]').boundingBox();
    await drag({ x: h2.x + h2.width / 2, y: h2.y + h2.height / 2 }, 30, 20);
    check('dragging the handle resizes it', (await boxes())[0].w > moved.w + 15 && (await boxes())[0].h > moved.h + 10);
    await page.locator('[data-act=box-done]').tap();
    await next(); await page.waitForTimeout(200);
    check('the person without a box is named', /Alex Morgan has no boxes yet/.test(await toasts()), await toasts());
    await page.locator('.esm-chips [data-id="1"]').tap();
    await page.locator('.esm-chips [data-id=dropdown]').tap();
    await tapPage(0.6, 0.6);
    await page.getByLabel('Choices (separate with commas)').fill('Cash, Card, Check');
    await page.getByLabel('Label').fill('Pays by');
    await page.locator('.esm-boxacts input[type=checkbox]').uncheck();
    let b2 = (await boxes())[1];
    check('second person: dropdown with label, choices, optional', b2.signer === 1 && b2.kind === 'dropdown' && b2.label === 'Pays by' && b2.options.join() === 'Cash,Card,Check' && b2.required === false, JSON.stringify(b2));
    check('step 2 does not scroll sideways', await noSideways());
    await shot('2-box-options');
    await page.locator('[data-act=box-done]').tap();
    await tapPage(0.4, 0.75);
    await page.locator('[data-act=delete-box]').tap();
    check('delete a box', (await boxes()).length === 2);
    await tapPage(0.4, 0.75);
    await page.locator('[data-act=box-done]').tap();
    await page.getByRole('button', { name: 'Undo last box' }).tap();
    check('undo last box', (await boxes()).length === 2);
    await shot('2-where');
    // back to step 1 and forward again keeps the boxes; the phone's back button does the same
    await page.locator('.esm-dock [data-act=back]').tap(); await page.waitForSelector('.esm');
    check('Back goes to step 1 with the people kept', (await page.getByPlaceholder('Full name').nth(1).inputValue()) === 'Alex Morgan' && (await page.getByLabel('Name (copy only)').inputValue()) === 'Lee Park');
    await next(); await page.waitForSelector('.esm-dock');
    check('boxes are still there', (await boxes()).length === 2);
    check('phone back button on step 2 goes to step 1, not out of the document', (await page.evaluate(() => window.pdfAndroidBack())) === true && (await step()) === '1');
    await next(); await page.waitForSelector('.esm-dock');

    await next(); await page.waitForSelector('.esm[data-step="3"]');
    await page.getByRole('textbox', { name: 'Subject' }).fill('Lease to sign');
    await page.getByRole('textbox', { name: 'Message' }).fill('Please sign when you can.');
    await shot('3-message');
    await next(); await page.waitForSelector('#frm');
    const sum = await text('.esm-body');
    check('review lists people, checks, copy and message', /Jamie Rivera/.test(sum) && /Alex Morgan/.test(sum) && /1 box · access code · emailed code/.test(sum) && /Lee Park/.test(sum) && /Please sign when you can/.test(sum) && /in this order/.test(sum), sum.slice(0, 300));
    check('review says when email is not set up', W === 390 ? /Email is not set up yet/.test(sum) : true);
    await page.locator('#dl').fill('2'); await next(); await page.waitForTimeout(200);
    check('a 2 day deadline is refused', /between 3 and 90/.test(await toasts()) && (await step()) === '4');
    await page.locator('#dl').fill('14'); await page.locator('#rm').selectOption('7');
    await page.locator('#frm').fill('Sam Taylor'); await page.locator('#ntf').fill('sam@sample-mail.com');
    await page.locator('.esm [data-act=back]').tap(); await page.waitForSelector('.esm[data-step="3"]');
    await next(); await page.waitForSelector('#frm');
    check('Back and forward keeps the last step', (await page.locator('#dl').inputValue()) === '14' && (await page.locator('#rm').inputValue()) === '7' && (await page.locator('#frm').inputValue()) === 'Sam Taylor');
    check('steps 4 does not scroll sideways', await noSideways());
    await shot('4-review');
    if (W === 390) {
      await next(); await page.waitForTimeout(700);
      check('emailed codes need email set up: the server says so and nothing is lost', /need email to be set up/.test(await toasts()) && (await step()) === '4' && (await boxes()).length === 2, await toasts());
      await api('PUT', 'settings/email', JSON.stringify({ email: 'sender@gmail.com', password: 'abcd efgh ijkl mnop' }), { 'content-type': 'application/json', origin: 'http://127.0.0.1' });
    }
    smtp.mails.length = 0;
    await next();
    await page.waitForSelector('.esd-card');
    const list = (await (await api('GET', 'requests')).json()).requests;
    const found = list.find((x) => x.status === 'sent' && x.title === 'Lease to sign');
    const r = found && await (await api('GET', `requests/${found.id}`)).json();
    check('the first signer was emailed', smtp.mails.length === 1 && /jamie@sample-mail\.com/.test(smtp.mails[0].to), String(smtp.mails.length));
    check('sent: the server has the request with every choice', !!r && r.signers.length === 2 && r.signers[0].hasAccessCode === false && r.signers[1].hasAccessCode === true && r.signers[1].emailCode === true && r.fields.length === 2 && r.reminderDays === 7 && r.message === 'Please sign when you can.' && r.copies.length === 1 && r.ordered === true, JSON.stringify(r && { s: r.signers.map((s) => [s.hasAccessCode, s.emailCode]), f: r.fields.length, rem: r.reminderDays }));
    check('the boxes are taken off the document and the panel is gone', (await boxes()).length === 0 && (await page.locator('.esm').count()) === 0 && !(await page.evaluate(() => document.body.classList.contains('msign'))));
    await page.getByRole('button', { name: 'Close' }).tap();

    // stopping: asks first when boxes would be lost
    await page.evaluate(() => { void window.app.sendForSignature(); });
    await page.getByPlaceholder('Full name').fill('Jamie Rivera'); await page.getByPlaceholder('Email', { exact: true }).fill('jamie@sample-mail.com');
    await next(); await page.waitForSelector('.esm-dock'); await tapPage(0.4, 0.4); await page.locator('[data-act=box-done]').tap();
    await page.locator('.esm-dockhead button').tap();
    check('Stop asks first', /Stop sending/.test(await text('.modal')));
    await page.getByRole('button', { name: 'Stop', exact: true }).tap(); await page.waitForTimeout(300);
    check('stopped: boxes removed, normal bottom bar back', (await boxes()).length === 0 && (await page.locator('#mdocBar').isVisible()) && (await page.evaluate(() => window.app.editor.esign)) === null);
    check('no page errors', !errors.length, errors.join('; '));
    await ctx.close();
  }
  await browser.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
