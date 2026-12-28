// "Build me an app" on the phone (owner, Dec 28 2026): the AI is told to write a small web app, and that app really runs when Open preview is pressed.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { appNote, asksApp, SYSTEM } from '../src/ai.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), src = fs.readFileSync(path.join(root, 'cloud/site/ai/app.js'), 'utf8'), ai = fs.readFileSync(path.join(root, 'cloud/src/ai.js'), 'utf8');
test('the app instructions: TrivediAI Desktop is only named to logins that may build there', () => {
  assert.match(appNote(true), /TrivediAI Desktop/); assert.doesNotMatch(appNote(false), /TrivediAI Desktop/);
  for (const n of [appNote(true), appNote(false)]) { assert.match(n, /```webpage/); assert.match(n, /Never answer only "I can't build an app"/); assert.match(n, /copyrighted games or ROM/); }
  assert.ok(!SYSTEM.includes('APPS:')); assert.match(ai, /SYSTEM \+ \(canBuild \? '' : appNote\(codeOk\)\) \+ notes/, 'the desktop builder keeps its own way');
});
const from = src.indexOf('const PAGE_CSS'), to = src.indexOf('/* Dec 19 2026: live page.'); assert.ok(from > 0 && to > from);
const store = {}, box = { localStorage: { getItem: k => store[k] ?? null }, esc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) };
vm.runInNewContext(src.slice(from, to) + '\n;out={pageShell,pageForView}', Object.assign(box, { out: null }));
const PAGE = '<!DOCTYPE html>\n<html><head><title>T</title></head><body><b id="n"></b><button id="b" onclick="add()">+</button><button id="a" onclick="alert(\'Game <over>\')">x</button><script>let n = parseInt(localStorage.getItem("n")) || 0; const show = () => { document.getElementById("n").textContent = n; }; function add() { n++; localStorage.setItem("n", n); localStorage.setItem("odd", "</script><!--"); show(); } show();<\/script></body></html>'.replace('"</script><!--"', '"<\\/script><!--"');
test('the page keeps its doctype first, and a page without <head> works too', () => {
  assert.match(box.out.pageForView(PAGE), /^<!DOCTYPE html>\s*<html><head><script>/); assert.match(box.out.pageForView('<b>hi</b>'), /^<script>[\s\S]*<b>hi<\/b>$/);
});
let pw = null; for (const m of ['playwright', 'playwright-core']) { try { pw = createRequire('/opt/npm-tools/node_modules/')(m); break; } catch (e) { /* next */ } }
test('real browser: an app that remembers runs in the preview, keeps its data, and cannot reach the site', { skip: !pw && 'no browser here' }, async () => {
  let b; try { b = await pw.chromium.launch({ args: ['--no-sandbox'] }); } catch (e) { return; }
  try {
    const cx = await b.newContext(); await cx.route('http://site.test/**', r => r.fulfill({ contentType: 'text/html', body: '<p>site</p>' })); const p = await cx.newPage(); await p.goto('http://site.test/');
    await p.evaluate(() => localStorage.setItem('secret', 'mine'));
    const open = async () => { store.k1 = await p.evaluate(() => localStorage.getItem('k1')); const [w] = await Promise.all([cx.waitForEvent('page'), p.evaluate(h => { window.open(URL.createObjectURL(new Blob([h], { type: 'text/html' }))); }, box.out.pageShell(PAGE, 'T', 'k1'))]); const f = w.frameLocator('iframe'); await f.locator('#b').waitFor(); return [w, f]; };
    let [w, f] = await open(); assert.equal(await f.locator('#n').innerText(), '0'); await f.locator('#b').click(); await f.locator('#b').click(); assert.equal(await f.locator('#n').innerText(), '2');
    await f.locator('#a').click(); assert.equal(await f.locator('[role=alert]').innerText(), 'Game <over>'); await p.waitForFunction(() => /"n":"2"/.test(localStorage.getItem('k1') || '')); await w.close();
    [w, f] = await open(); assert.equal(await f.locator('#n').innerText(), '2', 'still there when it is opened again');
    assert.deepEqual(await w.frames()[1].evaluate(() => { let top = 'blocked'; try { top = parent.localStorage.getItem('secret'); } catch (e) { /* blocked */ } return [localStorage.getItem('secret'), top]; }), [null, 'blocked']);
  } finally { await b.close(); }
});

const u = c => ({ role: 'user', content: c }), a = c => ({ role: 'assistant', content: c });
test('which messages go to the coding model', () => {
  for (const m of [[u('build me a snake game app')], [u('make a loan payment calculator')], [u('I want an app to track my gas mileage')], [u('make a tip calculator')],
    [u('Can you make me a NES emulator app?'), a('A full one is too big. I can build a simple NES-style game demo instead. Should I create that?'), u('Yes please')], [u('I want an app for my shopping list'), a('Sorry, I cannot.'), u('go ahead')],
    [u('hello'), a('I can build a small tip calculator app. Should I make that?'), u('Yes')]]) assert.equal(asksApp(m, false), true, m[m.length - 1].content);
  for (const m of [[u('What is a good app for tracking gas mileage?')], [u('how do I make an app?')], [u('write a letter to my landlord')], [u('make me a picture of a dog')], [u('say hi')], [u('Can you make me a NES emulator app?')], [u('Can you make me a NES emulator app?'), a('Here is what it needs.'), u('Can you go ahead and build that app for me?')], [u('build me an Android app for the Play Store')], [u('Is it raining?'), a('No.'), u('Yes')], []]) assert.equal(asksApp(m, false), false, JSON.stringify(m));
  assert.equal(asksApp([u('make the snake faster')], true), true); assert.equal(asksApp([u('thank you')], true), false); assert.equal(asksApp([u('make the snake faster')], false), false);
});
test('the coding model\'s own wrapping becomes a page block', () => {
  const i = src.indexOf('const tidyPage = '), tidy = vm.runInNewContext(src.slice(i, src.indexOf('\n', i)).replace('const tidyPage = ', '(').replace(/;\s*$/, ')'));
  assert.equal(tidy('I will build it.<tool_call>\n<function=webpage miles.html\n```html\n<html></html>\n```\n</webpage>\n\nDone.'), 'I will build it.\n\n```webpage miles.html\n<html></html>\n```\n\nDone.');
  const plain = 'x ```webpage a.html\n<b>\n``` y'; assert.equal(tidy(plain), plain);
});
