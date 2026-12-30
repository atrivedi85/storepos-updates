// PdfStudio's Worker route for "Ask AI" (worker/api.js, "ask-ai"): signed-in people only, passed to the account server
// with THEIR sign-in, size limit, nothing written in PdfStudio's database. Made-up words; the account server is pretend.
//   node scripts/t-ask-ai-worker.mjs
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { handleApi } from '../worker/api.js';
import { sealToken } from '../worker/ledger.js';

const sql = new DatabaseSync(':memory:');
sql.exec(fs.readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8').replace(/ALTER TABLE[^;]*;/g, ''));
const writes = [];
const stmt = (q, a = []) => ({
  bind: (...x) => stmt(q, x),
  run: async () => { writes.push(q); sql.prepare(q).run(...a); return {}; },
  all: async () => ({ results: sql.prepare(q).all(...a) }),
  first: async () => sql.prepare(q).get(...a) ?? null,
});
let got = [], answer = { status: 200, data: { reply: 'Page 3 says so.', pages: [3], actions: [], notes: [] } };
const env = {
  DB: { prepare: (q) => stmt(q), batch: async (l) => { for (const s of l) await s.run(); } },
  SESSION_SECRET: 'test-secret',
  LEDGER_SVC: { fetch: async (input, init) => {
    const r = new Request(input, init);
    got.push({ path: new URL(r.url).pathname, method: r.method, cookie: r.headers.get('cookie') || '', body: r.method === 'POST' ? await r.text() : '' });
    return new Response(JSON.stringify(answer.data), { status: answer.status, headers: { 'content-type': 'application/json' } });
  } },
};
let fails = 0; const check = (n, ok, i = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i ? '  ' + i : '')); if (!ok) fails++; };
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const token = 'a'.repeat(64), ledger = 'b'.repeat(64);
sql.prepare("INSERT INTO users (id, username, email, pass_hash, salt, role, created_at) VALUES ('u1','sample','sample@ledger.invalid','ledger-desk','ledger-desk','user',1)").run();
sql.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ledger_token) VALUES (?,?,?,?,?)').run(
  hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), 'u1', Date.now(), Date.now() + 400 * 86400000, await sealToken(env, ledger));

const call = async (method, body, headers = { authorization: 'Bearer ' + token }) => {
  const url = new URL('https://trivedipos.com/pdfstudio/api/ask-ai');
  const r = await handleApi(new Request(url, { method, headers: { 'content-type': 'application/json', origin: url.origin, ...headers }, body }), env, url);
  return { status: r.status, data: await r.json() };
};
let r = await call('POST', JSON.stringify({ text: 'where?' }), {});
check('not signed in: refused, nothing passed on', r.status === 401 && got.length === 0, String(r.status));
r = await call('POST', JSON.stringify({ text: 'where is the rent?' }));
check('a question is passed to the account server', r.status === 200 && r.data.pages[0] === 3 && got[0].path === '/api/ai/pdfstudio/ask' && got[0].method === 'POST', JSON.stringify(r.data));
check('with the person\'s own sign-in', got[0].cookie.includes(ledger) && JSON.parse(got[0].body).text === 'where is the rent?');
r = await call('GET');
check('the consent state can be read', r.status === 200 && got.at(-1).method === 'GET');
answer = { status: 403, data: { error: 'Please allow Ask AI first.', needConsent: true } };
r = await call('POST', JSON.stringify({ text: 'x' }));
check('a refusal comes back with its plain words', r.status === 403 && /allow Ask AI/.test(r.data.error), JSON.stringify(r.data));
const n = got.length;
r = await call('POST', JSON.stringify({ text: 'x', pad: 'y'.repeat(2_800_000) }));
check('too large: turned away here', r.status === 413 && got.length === n, String(r.status));
check('nothing about it is written in PdfStudio\'s database', !writes.some((q) => /ask|document|log/i.test(q)), writes.join(' | ').slice(0, 200));
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
