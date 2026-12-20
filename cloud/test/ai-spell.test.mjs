// Spelling help in the TrivediAI chat box (cloud/site/ai/spell.js): real page script + real dictionary files, in jsdom.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { JSDOM, VirtualConsole } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ai = p => fs.readFileSync(path.join(root, 'cloud/site/ai', p), 'utf8');
const spellJs = ai('spell.js'), nspellJs = ai('vendor/nspell.min.js'), aff = ai('vendor/en.aff'), dic = ai('vendor/en.dic');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return false; };

async function open({ micLang, store = {} } = {}) {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message)));
  const dom = new JSDOM('<!DOCTYPE html><body><form id="form" class="box"><textarea id="q"></textarea>' + (micLang ? '<select id="micLang"><option value="en-US">EN</option><option value="gu-IN">GU</option></select>' : '') + '<button id="send"></button></form><p id="fine">fine</p></body>', { url: 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, v);
  w.fetch = u => String(u).includes('en.aff') ? Promise.resolve({ ok: true, text: async () => aff }) : String(u).includes('en.dic') ? Promise.resolve({ ok: true, text: async () => dic }) : Promise.reject(new Error('no ' + u));
  w.eval(nspellJs.replace(/^"use strict";/, ''));   // a strict eval would not make the global a script tag makes
  w.eval(spellJs);
  const q = w.document.querySelector('#q'), form = w.document.querySelector('#form');
  w.TaiSpell.mount({ q, form, fine: w.document.querySelector('#fine'), langOk: () => { const ml = w.document.getElementById('micLang'); return !ml || /^en/i.test(ml.value); } });
  await w.TaiSpell._load(); await sleep(60);
  const type = s => { for (const ch of s) { q.value += ch; q.setSelectionRange(q.value.length, q.value.length); q.dispatchEvent(new w.InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch })); } };
  const key = (k, o = {}) => { const e = new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }); q.dispatchEvent(e); return e; };
  const row = () => w.document.querySelector('.spell').textContent;
  return { w, q, type, key, row, errors, doc: w.document, close: async () => { await sleep(60); w.close(); } };
}

test('alaram becomes alarm on space, with a Changed notice', async () => {
  const p = await open();
  p.type('can you open the page where all the alaram ');
  assert.equal(p.q.value, 'can you open the page where all the alarm ');
  assert.match(p.row(), /Changed .alaram. to .alarm./); assert.match(p.row(), /Undo/);
  await p.close();
});
test('Backspace right after the fix puts alaram back and keeps it for this session', async () => {
  const p = await open();
  p.type('the alaram ');
  const e = p.key('Backspace');
  assert.ok(e.defaultPrevented); assert.equal(p.q.value, 'the alaram ');
  p.type('and the alaram ');   // kept for the session: not changed again
  assert.equal(p.q.value, 'the alaram and the alaram ');
  await p.close();
});
test('other typos: recieve, teh, and punctuation as the end of a word', async () => {
  const p = await open();
  p.type('I will recieve teh thing, ok? ');
  assert.equal(p.q.value, 'I will receive the thing, ok? ');
  await p.close();
});
test('names, ALL CAPS, numbers, web addresses, e-mails, file names, `code` and own words are not touched', async () => {
  const p = await open();
  const t = 'ask Arpit about UNIFI and abc123 at www.alaram.com or bob@alaram.org in report_alaram.txt and `alaram` with TrivediAI on Onelife ';
  p.type(t);
  assert.equal(p.q.value, t);
  await p.close();
});
test('Keep this spelling: saved, and never changed or flagged again', async () => {
  const p = await open();
  p.type('the zorbleton');
  await sleep(450);
  assert.match(p.row(), /zorbleton/);
  p.doc.querySelector('.spkeep').click();
  assert.equal(JSON.parse(p.w.localStorage.getItem('tai.spell.keep')).includes('zorbleton'), true);
  assert.equal(p.row(), '');
  await p.close();
  const p2 = await open({ store: { 'tai.spell.keep': '["alaram"]' } });
  p2.type('the alaram ');
  assert.equal(p2.q.value, 'the alaram ');
  await p2.close();
});
test('switch off: no changes (suggestions still show)', async () => {
  const p = await open();
  const sw = p.doc.querySelector('#spellOn'); assert.ok(sw.checked);
  sw.checked = false; sw.dispatchEvent(new p.w.Event('change', { bubbles: true }));
  assert.equal(p.w.localStorage.getItem('tai.spell.on'), '0');
  p.type('the alaram ');
  assert.equal(p.q.value, 'the alaram ');
  await sleep(450); assert.match(p.row(), /alarm/);
  await p.close();
});
test('not English: no changes and no suggestions', async () => {
  const p = await open({ micLang: true });
  p.doc.querySelector('#micLang').value = 'gu-IN'; p.doc.querySelector('#micLang').dispatchEvent(new p.w.Event('change', { bubbles: true }));
  p.type('the alaram ');
  await sleep(450);
  assert.equal(p.q.value, 'the alaram '); assert.equal(p.row(), '');
  await p.close();
});
test('Did you mean line: shows suggestions, a tap replaces the word, Escape hides it', async () => {
  const p = await open();
  p.type('can you open the page where all the alaram');
  await sleep(450);
  assert.match(p.row(), /alaram\s*→\s*alarm/);
  const b = p.doc.querySelector('.spsg'); assert.ok(b.getAttribute('aria-label'));
  b.click();
  assert.equal(p.q.value, 'can you open the page where all the alarm'); assert.equal(p.row(), '');
  p.type(' alaram'); await sleep(450); assert.ok(p.row());
  p.key('Escape'); assert.equal(p.row(), '');
  assert.equal(p.doc.querySelector('.spell').getAttribute('role'), 'status');
  await p.close();
});
test('pasted text and a cursor inside a word are not auto-changed; Enter fixes the last word', async () => {
  const p = await open();
  p.q.value = 'alaram'; p.q.setSelectionRange(6, 6);
  p.q.dispatchEvent(new p.w.InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: null }));
  p.type(' ');
  assert.equal(p.q.value, 'alaram ');
  await p.close();
  const p2 = await open();
  p2.q.value = 'xx alaram'; p2.q.setSelectionRange(9, 9); p2.w.TaiSpell.beforeSend();
  assert.equal(p2.q.value, 'xx alarm');
  p2.q.value = 'xx alaram more'; p2.q.setSelectionRange(5, 5); p2.w.TaiSpell.beforeSend();
  assert.equal(p2.q.value, 'xx alaram more');   // cursor not at the end: left alone
  await p2.close();
});
