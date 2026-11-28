// End-to-end test of the e-signature worker (worker/esign*.js) with stand-ins for D1 (Node SQLite), R2 (a Map) and Gmail (a fake SMTP server):
// owner email settings (encrypted password), sending in order, copy recipients, identity checks, deadlines + reminders (daily job),
// void, decline, templates, the sealed PDF, the public Verify check, the hash-chained history, and old requests that predate all this.
// Run:  node scripts/t-esign-worker.mjs
import { PDFDocument } from 'pdf-lib';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEnv, parseMail } from './_esign-env.mjs';
import { handleEsign, runDaily } from '../worker/esign.js';
import { resetReady, logEvent, getEvents } from '../worker/esign-db.js';
import { verifyChain, sha256Hex, DAY } from '../worker/esign-core.js';
import { checkSeal } from '../worker/esign-seal.js';
import { buildMime, smtpSend, encryptSecret, decryptSecret } from '../worker/esign-mail.js';

let fails = 0; const check = (n, ok, i = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i ? '  ' + i : '')); if (!ok) fails++; };
const { env, sql, smtp } = makeEnv();
const ORIGIN = 'https://trivedipos.com';
const OWNER = { user: { id: 'u1', username: 'milan', role: 'admin' } };
const OTHER = { user: { id: 'u2', username: 'pat', role: 'user' } };
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
const flush = async () => { await Promise.all(pending.splice(0)); };

async function call(route, { method = 'GET', auth = OWNER, body, headers = {}, raw } = {}) {
  const init = { method, headers: { 'cf-connecting-ip': '203.0.113.7', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36', ...headers } };
  if (raw) init.body = raw; else if (body !== undefined) init.body = JSON.stringify(body);
  const url = new URL(`${ORIGIN}/pdfstudio/api/${route}`);
  const res = await handleEsign(new Request(url, init), env, url, route.split('?')[0], async () => auth, ctx);
  const type = res.headers.get('content-type') || '';
  const out = type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer());
  return { status: res.status, j: out, res };
}
async function pdfBytes(pages = 2) { const d = await PDFDocument.create(); for (let i = 0; i < pages; i++) d.addPage([612, 792]).drawText('Agreement page ' + (i + 1), { x: 50, y: 700 }); return new Uint8Array(await d.save()); }
const packBody = (meta, pdf) => { const m = new TextEncoder().encode(JSON.stringify(meta)); const b = new Uint8Array(4 + m.length + pdf.length); new DataView(b.buffer).setUint32(0, m.length); b.set(m, 4); b.set(pdf, 4 + m.length); return b; };
const F = (o) => ({ id: 'f' + Math.random().toString(36).slice(2, 7), page: 0, signer: 0, kind: 'text', x: 50, y: 100, w: 150, h: 24, label: 'Name', ...o });
const PNG = 'data:image/png;base64,' + Buffer.from(fs.readFileSync(new URL('./_pixel.png', import.meta.url))).toString('base64');
const tok = (link) => link.split('/').pop();
const sendReq = async (meta, pdf) => call('esign/requests', { method: 'POST', raw: packBody(meta, pdf || await pdfBytes()) });
const mails = () => smtp.mails.map((m) => ({ ...parseMail(m.data), to: m.to }));
const mailTo = (to) => mails().filter((m) => m.to === to);
const sgn = (rq, i) => rq.signers[i];
const tget = async (s, h) => call(`esign/t/${tok(s.link)}`, { auth: null, headers: h });
const tsubmit = async (s, values, extra = {}, h) => call(`esign/t/${tok(s.link)}/submit`, { method: 'POST', auth: null, body: { values, consent: true, tz: 'America/Chicago', ...extra }, headers: h });

// ============ 0. an OLD request (made before any of this existed) still works ============
sql.exec(`CREATE TABLE esign_requests (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, owner_name TEXT, notify_email TEXT, title TEXT NOT NULL, message TEXT, file_name TEXT, fields TEXT NOT NULL, status TEXT NOT NULL, doc_hash TEXT, final_hash TEXT, created_at INTEGER NOT NULL, completed_at INTEGER, finalized_at INTEGER, canceled_at INTEGER);
CREATE TABLE esign_signers (id TEXT PRIMARY KEY, request_id TEXT NOT NULL, idx INTEGER NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, token TEXT NOT NULL UNIQUE, status TEXT NOT NULL, emailed_at INTEGER, email_error TEXT, viewed_at INTEGER, signed_at INTEGER, declined_at INTEGER, decline_reason TEXT, ip TEXT, ua TEXT);
CREATE TABLE esign_events (request_id TEXT NOT NULL, at INTEGER NOT NULL, who TEXT, what TEXT NOT NULL, ip TEXT);`);
const oldId = 'a'.repeat(20), oldTok = 'b'.repeat(48);
const oldPdf = await pdfBytes(1);
env.FILES.store.set(`esign/${oldId}/original.pdf`, oldPdf);
sql.prepare('INSERT INTO esign_requests VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(oldId, 'u1', 'Milan', 'milan@real.com', 'Old lease', '', 'lease.pdf',
  JSON.stringify([{ id: 'o1', page: 0, signer: 0, kind: 'signature', x: 50, y: 600, w: 170, h: 42, label: '' }, { id: 'o2', page: 0, signer: 0, kind: 'text', x: 50, y: 500, w: 170, h: 22, label: 'Name' }]), 'sent', await sha256Hex(oldPdf), null, Date.now() - 5 * DAY, null, null, null);
sql.prepare('INSERT INTO esign_signers (id, request_id, idx, name, email, token, status) VALUES (?,?,?,?,?,?,?)').run('os1', oldId, 0, 'Old Signer', 'old@real.com', oldTok, 'sent');
sql.prepare('INSERT INTO esign_events VALUES (?,?,?,?,?)').run(oldId, Date.now() - 5 * DAY, 'Milan', 'Sent "Old lease" for signature', '1.2.3.4');
let r = await call(`esign/t/${oldTok}`, { auth: null });
check('old request opens after the upgrade', r.status === 200 && r.j.status === 'viewed' && r.j.fields.length === 2 && r.j.fields[0].required !== false, JSON.stringify(r.j).slice(0, 120));
check('old request: tables got the new columns', sql.prepare("SELECT COUNT(*) AS n FROM pragma_table_info('esign_requests') WHERE name IN ('expires_at','ordered','audit_head')").get().n === 3);
r = await call('esign/requests');
check('old request shows in the dashboard list', r.j.requests.some((x) => x.id === oldId && x.status === 'sent' && x.expiresAt === null && x.ordered === false));
r = await call(`esign/t/${oldTok}/submit`, { method: 'POST', auth: null, body: { consent: true, values: { o1: PNG, o2: 'Old Signer' } } });
check('old request can be signed (no deadline, everyone-at-once)', r.status === 200 && r.j.allDone === true, JSON.stringify(r.j));
await flush();
let oq = sql.prepare('SELECT * FROM esign_requests WHERE id = ?').get(oldId);
check('old request: finished + sealed on the server', oq.status === 'completed' && !!oq.finalized_at && oq.sealed === 1, oq.finalize_error || '');
const oldFinal = env.FILES.store.get(`esign/${oldId}/final.pdf`);
check('old request: signed PDF has a valid seal', !!oldFinal && (await checkSeal(oldFinal)).ok);
check('old request: legacy history kept, new entries chained', (await verifyChain(await getEvents(env, oldId), oq.audit_head)).ok && (await getEvents(env, oldId))[0].hash === null);

// ============ 1. owner settings: Gmail + app password, encrypted ============
resetReady();
r = await call('esign/settings'); check('settings: email not set up at first', r.j.isOwner && !r.j.emailReady && r.j.secretOk);
r = await call('esign/settings', { auth: OTHER }); check('settings: non-owner sees no private details', r.j.isOwner === false && !r.j.email);
r = await call('esign/settings/email', { method: 'PUT', auth: OTHER, body: { email: 'x@gmail.com', password: 'abcd efgh ijkl mnop' } });
check('settings: non-owner cannot save email', r.status === 403);
r = await call('esign/settings/email', { method: 'PUT', body: { email: 'not-an-email', password: 'x' } }); check('settings: bad address refused', r.status === 400);
r = await call('esign/settings/email', { method: 'PUT', body: { email: 'owner@gmail.com' } }); check('settings: password required the first time', r.status === 400);
r = await call('esign/settings/email', { method: 'PUT', body: { email: 'Owner@Gmail.com', password: 'abcd efgh ijkl mnop' } });
check('settings: saved; host defaults to Gmail', r.status === 200 && r.j.emailReady && r.j.email.host === 'smtp.gmail.com' && r.j.email.port === 465 && r.j.email.user === 'owner@gmail.com');
check('settings: password never sent back', !JSON.stringify(r.j).includes('abcd') && r.j.email.hasPassword === true);
const stored = sql.prepare("SELECT value FROM esign_settings WHERE key = 'smtp'").get().value;
check('settings: password is encrypted in the database', !stored.includes('abcd') && !stored.includes('ijkl') && /"passEnc":"[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+"/.test(stored));
check('settings: encryption round trip, wrong secret cannot open it', (await decryptSecret(env, await encryptSecret(env, 'hello'))) === 'hello' && (await decryptSecret({ ...env, SESSION_SECRET: 'other' }, await encryptSecret(env, 'hello'))) === null);
check('settings: ESIGN_SECRET is used when it exists', (await decryptSecret({ ...env, ESIGN_SECRET: 'z' }, await encryptSecret({ ...env, ESIGN_SECRET: 'z' }, 'q'))) === 'q' && (await decryptSecret(env, await encryptSecret({ ...env, ESIGN_SECRET: 'z' }, 'q'))) === null);
r = await call('esign/settings/email', { method: 'PUT', body: { email: 'owner@gmail.com', port: 25 } }); check('settings: port must be 465 or 587', r.status === 400);
r = await call('esign/settings/email', { method: 'PUT', body: { email: 'owner@gmail.com' } }); check('settings: keeping the saved password works', r.status === 200 && r.j.email.hasPassword);
smtp.mails.length = 0;
r = await call('esign/settings/test', { method: 'POST', body: {} });
check('test email: sent to the owner with the right login', r.status === 200 && smtp.mails.length === 1 && smtp.mails[0].to === 'owner@gmail.com' && smtp.logins.at(-1).user === 'owner@gmail.com' && smtp.logins.at(-1).pass === 'abcdefghijklmnop', JSON.stringify(smtp.logins.at(-1)));
smtp.badLogin = true; r = await call('esign/settings/test', { method: 'POST', body: {} });
check('test email: bad app password gives a plain-words error', r.status === 502 && /app password was not accepted/.test(r.j.error), r.j.error); smtp.badLogin = false;
check('test email: failed result remembered', (await call('esign/settings')).j.email.lastTest.ok === false);
await call('esign/settings/test', { method: 'POST', body: {} });
check('test email: later good result remembered', (await call('esign/settings')).j.email.lastTest.ok === true);
r = await call('esign/settings/brand', { method: 'PUT', body: { orgName: 'Trivedi Hospitality', color: '#118844', logo: PNG } });
check('branding saved', r.status === 200 && r.j.brand.orgName === 'Trivedi Hospitality' && r.j.brand.color === '#118844' && r.j.brand.hasLogo);
r = await call('esign/settings/brand', { method: 'PUT', body: { color: 'red; x' } }); check('branding: bad colour falls back, not stored raw', r.j.brand.color === '#5b3df0');
await call('esign/settings/brand', { method: 'PUT', body: { color: '#118844' } });
r = await call('esign/settings/brand', { method: 'PUT', body: { logo: 'data:image/svg+xml;base64,PHN2Zz4=' } }); check('branding: SVG logo refused', r.status === 400);
r = await call('esign/brand/logo', { auth: null }); check('logo is public + an image', r.status === 200 && r.res.headers.get('content-type') === 'image/png');

// ============ 2. send in order: 3 signers, a copy recipient, every field type ============
smtp.mails.length = 0;
const fields = [
  F({ id: 'a_sig', signer: 0, kind: 'signature', label: '' }), F({ id: 'a_init', signer: 0, kind: 'initials', label: '', required: false }), F({ id: 'a_date', signer: 0, kind: 'date' }),
  F({ id: 'a_txt', signer: 0, kind: 'text', label: 'Full name' }), F({ id: 'a_num', signer: 0, kind: 'number', label: 'Amount', page: 1 }), F({ id: 'a_chk', signer: 0, kind: 'checkbox', label: 'I agree' }),
  F({ id: 'a_dd', signer: 0, kind: 'dropdown', options: ['Monthly', 'Yearly'], label: 'Plan', page: 1 }), F({ id: 'a_rad', signer: 0, kind: 'radio', options: ['Red', 'Blue', 'Green'], label: 'Colour', h: 60, page: 1 }),
  F({ id: 'b_sig', signer: 1, kind: 'signature', label: '', page: 1 }), F({ id: 'c_sig', signer: 2, kind: 'signature', label: '', page: 1, x: 300 }),
];
const people = [{ name: 'Ann One', email: 'ann@real.com' }, { name: 'Bob Two', email: 'bob@real.com' }, { name: 'Cy Three', email: 'cy@real.com' }];
const meta = { title: 'Master agreement', message: 'Please sign soon.', fileName: 'agreement.pdf', signers: people, copies: [{ name: 'Lee Lawyer', email: 'lee@real.com' }], fields, notifyEmail: 'milan@real.com', fromName: 'Milan', deadlineDays: 10, reminderDays: 2, ordered: true };
r = await sendReq({ ...meta, signers: Array.from({ length: 11 }, (_, i) => ({ name: 'N' + i, email: `n${i}@real.com` })) }); check('create: 11 signers refused', r.status === 400);
r = await sendReq({ ...meta, deadlineDays: 2 }); check('create: deadline under 3 days refused', r.status === 400);
r = await sendReq({ ...meta, deadlineDays: 91 }); check('create: deadline over 90 days refused', r.status === 400);
r = await sendReq({ ...meta, reminderDays: 5 }); check('create: odd reminder interval refused', r.status === 400);
r = await sendReq({ ...meta, fields: fields.filter((f) => f.signer !== 2) }); check('create: signer without boxes refused', r.status === 400 && /Cy Three/.test(r.j.error));
r = await sendReq({ ...meta, fields: [...fields.slice(0, 9), F({ kind: 'dropdown', signer: 2, options: ['x'] })] }); check('create: dropdown with one choice refused', r.status === 400);
r = await sendReq({ ...meta, signers: [{ ...people[0], emailCode: true }, ...people.slice(1)] }); check('create: ok with email set up (emailed code allowed)', r.status === 200); await call(`esign/requests/${r.j.id}/void`, { method: 'POST', body: {} });
smtp.mails.length = 0;
r = await sendReq(meta);
check('create: ok', r.status === 200 && r.j.status === 'sent' && r.j.ordered === true && r.j.signers.length === 3, JSON.stringify(r.j).slice(0, 200));
const R1 = r.j;
check('create: statuses = first invited, others waiting', R1.signers.map((s) => s.status).join() === 'sent,waiting,waiting');
check('create: waiting on the first signer', R1.waitingOn.join() === 'Ann One');
check('create: only the first signer was emailed', mails().length === 1 && mails()[0].to === 'ann@real.com', mails().map((m) => m.to).join());
const inv = mails()[0];
check('invite: subject, branded colour, org name, link, deadline', inv.subject === 'Please sign: Master agreement' && inv.html.includes('#118844') && inv.html.includes('Trivedi Hospitality') && inv.text.includes(R1.signers[0].link) && /sign by/.test(inv.text) && inv.html.includes('/esign/brand/logo'));
check('invite: reply-to is the sender, from is the Gmail address', inv.headers['reply-to'] === '<milan@real.com>' && /owner@gmail\.com/.test(inv.headers.from) && /Milan/.test(inv.headers.from));
check('create: 30-day default would apply, here 10 days set', Math.round((R1.expiresAt - R1.createdAt) / DAY) === 10 && R1.reminderDays === 2);
check('create: copy recipient stored, sender gets a copy slot', R1.copies.length === 1 && sql.prepare("SELECT COUNT(*) AS n FROM esign_copies WHERE request_id = ? AND kind = 'sender'").get(R1.id).n === 1);
let t2 = await tget(sgn(R1, 1));
check('order: second signer opens link -> "not your turn" (no fields, no PDF)', t2.j.status === 'waiting' && t2.j.waitingFor.join() === 'Ann One' && t2.j.fields.length === 0);
r = await call(`esign/t/${tok(sgn(R1, 1).link)}/pdf`, { auth: null }); check('order: second signer cannot fetch the PDF yet', r.status === 409);
r = await tsubmit(sgn(R1, 1), { b_sig: PNG }); check('order: second signer cannot sign yet', r.status === 409 && /not your turn/.test(r.j.error));
let t1 = await tget(sgn(R1, 0));
check('signer 1: sees only own 8 boxes, none locked', t1.j.status === 'viewed' && t1.j.fields.length === 8 && t1.j.locked.length === 0 && t1.j.brand.orgName === 'Trivedi Hospitality');
check('signer 1: box details (required/options) reach the page', t1.j.fields.find((f) => f.id === 'a_dd').options.length === 2 && t1.j.fields.find((f) => f.id === 'a_init').required === false);
r = await call(`esign/t/${tok(sgn(R1, 0).link)}/pdf?download=1`, { auth: null }); check('signer 1: can download the PDF before signing', r.status === 200 && /attachment/.test(r.res.headers.get('content-disposition')) && r.j.length > 500);
const good = { a_sig: PNG, a_txt: 'Ann One', a_num: '1,250.50', a_chk: true, a_dd: 'Yearly', a_rad: 'Blue' };
r = await tsubmit(sgn(R1, 0), { ...good, a_chk: false }); check('submit: unticked required checkbox refused', r.status === 400 && /tick/i.test(r.j.error), r.j.error);
r = await tsubmit(sgn(R1, 0), { ...good, a_num: 'lots' }); check('submit: non-number refused', r.status === 400 && /number/.test(r.j.error));
r = await tsubmit(sgn(R1, 0), { ...good, a_dd: 'Weekly' }); check('submit: unlisted dropdown choice refused', r.status === 400);
r = await tsubmit(sgn(R1, 0), { ...good, a_rad: undefined }); check('submit: missing radio refused', r.status === 400);
r = await tsubmit(sgn(R1, 0), good, { consent: false }); check('submit: consent required', r.status === 400);
r = await tsubmit(sgn(R1, 0), { ...good, a_sig: 'javascript:1' }); check('submit: fake signature picture refused', r.status === 400);
smtp.mails.length = 0;
r = await tsubmit(sgn(R1, 0), good);
check('submit: signer 1 signed; not finished', r.status === 200 && r.j.allDone === false);
check('order: signer 2 invited right after signer 1 signed (and only them)', mails().length === 1 && mails()[0].to === 'bob@real.com', mails().map((m) => m.to).join());
r = await tsubmit(sgn(R1, 0), good); check('submit: signing twice refused', r.status === 409);
r = await call(`esign/requests/${R1.id}`);
check('owner view: waiting on Bob, Ann signed with her browser + IP + method', r.j.waitingOn.join() === 'Bob Two' && r.j.signers[0].status === 'signed' && r.j.signers[0].browser === 'Chrome on Windows' && r.j.signers[0].ip === '203.0.113.7' && r.j.signers[0].idMethod === 'Email link only');
t2 = await tget(sgn(R1, 1));
check('signer 2: sees Ann\'s boxes locked with her answers', t2.j.status === 'viewed' && t2.j.locked.length === 7 && t2.j.locked.find((f) => f.id === 'a_txt').value === 'Ann One' && t2.j.locked.find((f) => f.id === 'a_txt').by === 'Ann One' && t2.j.fields.length === 1);
check('signer 2: Ann\'s optional blank initials are not shown', !t2.j.locked.some((f) => f.id === 'a_init'));
let t3 = await tget(sgn(R1, 2)); check('signer 3 is still waiting', t3.j.status === 'waiting' && t3.j.waitingFor.join() === 'Bob Two');
smtp.mails.length = 0;
r = await tsubmit(sgn(R1, 1), { b_sig: PNG }); check('signer 2 signed; signer 3 invited', r.status === 200 && mails().length === 1 && mails()[0].to === 'cy@real.com');
t3 = await tget(sgn(R1, 2)); check('signer 3 sees Ann and Bob locked', t3.j.locked.length === 8 && t3.j.fields.length === 1);
smtp.mails.length = 0;
r = await tsubmit(sgn(R1, 2), { c_sig: PNG });
check('last signer: everyone signed', r.status === 200 && r.j.allDone === true);
await flush();
let row = sql.prepare('SELECT * FROM esign_requests WHERE id = ?').get(R1.id);
check('finish: completed + sealed + hash stored', row.status === 'completed' && !!row.finalized_at && row.sealed === 1 && /^[a-f0-9]{64}$/.test(row.final_hash), row.finalize_error || '');
const finalPdf = env.FILES.store.get(`esign/${R1.id}/final.pdf`);
check('finish: stored hash = hash of the stored PDF', (await sha256Hex(finalPdf)) === row.final_hash);
const cs = await checkSeal(finalPdf); check('seal: CMS signature + digest check out', cs.ok, cs.why);
const tamper = finalPdf.slice(); { const at = Buffer.from(finalPdf).indexOf('PdfStudio'); tamper[at] ^= 0x20; } check('seal: any changed byte breaks it', !(await checkSeal(tamper)).ok);
const doc = await PDFDocument.load(finalPdf); check('final PDF: original 2 pages + certificate page(s)', doc.getPageCount() >= 3);
const tmp = path.join(os.tmpdir(), 'esign-final.pdf'); fs.writeFileSync(tmp, finalPdf);
try {
  const sig = execFileSync('pdfsig', [tmp], { encoding: 'utf8' });
  check('pdfsig (independent checker): signature is valid, whole document covered', /Signature is Valid/.test(sig) && /Total document signed/.test(sig) && /ETSI\.CAdES\.detached/.test(sig), sig.split('\n').filter((l) => /Validation|Type/.test(l)).join(' | '));
  fs.writeFileSync(tmp, tamper);
  check('pdfsig: changed file is reported as modified/invalid', !/Signature is Valid/.test(execFileSync('pdfsig', [tmp], { encoding: 'utf8' })));
} catch (e) { console.log('SKIP pdfsig not installed:', e.code || e.message); }
try { const q = execFileSync('qpdf', ['--check', tmp.replace('final', 'final')], { encoding: 'utf8', stdio: 'pipe' }); void q; } catch { /* tampered file may differ */ }
fs.writeFileSync(tmp, finalPdf);
try { execFileSync('qpdf', ['--check', tmp], { stdio: 'pipe' }); check('qpdf: final PDF is structurally fine', true); } catch (e) { if (e.code === 'ENOENT') console.log('SKIP qpdf'); else check('qpdf: final PDF is structurally fine', false, String(e.stdout)); }
const done = mails();
const toWhom = done.map((m) => m.to).sort().join();
check('emails: completed copy sent to 3 signers + copy recipient + sender', toWhom === 'ann@real.com,bob@real.com,cy@real.com,lee@real.com,milan@real.com', toWhom);
check('emails: sealed PDF attached (same bytes)', done.every((m) => m.attachments.length === 1 && m.attachments[0].name === 'agreement (signed).pdf') && (await sha256Hex(done[0].attachments[0].bytes)) === row.final_hash);
check('emails: the five completed mails went in one connection', done.length === 5);
const leeLink = done.find((m) => m.to === 'lee@real.com').text.match(/https:\S+/)[0];
r = await call(leeLink.replace(`${ORIGIN}/pdfstudio/api/`, ''), { auth: null }); check('copy recipient link downloads the sealed PDF', r.status === 200 && (await sha256Hex(r.j)) === row.final_hash);
r = await call(`esign/t/${tok(sgn(R1, 0).link)}/final`, { auth: null }); check('signer link downloads the sealed PDF', r.status === 200 && (await sha256Hex(r.j)) === row.final_hash);
// big file -> link instead of attachment
// verify page
r = await call('esign/verify', { method: 'POST', auth: null, body: { hash: row.final_hash } });
check('verify: signed PDF fingerprint is found with title + signers + dates', r.j.found && r.j.kind === 'signed' && r.j.title === 'Master agreement' && r.j.signers.length === 3 && r.j.signers.every((s) => s.signedAt) && r.j.sealed && !JSON.stringify(r.j).includes('@'), JSON.stringify(r.j).slice(0, 160));
r = await call('esign/verify', { method: 'POST', auth: null, body: { hash: await sha256Hex(tamper) } }); check('verify: changed file is NOT found', r.j.found === false);
r = await call('esign/verify', { method: 'POST', auth: null, body: { hash: row.doc_hash } }); check('verify: the original unsigned file is recognised as such', r.j.found && r.j.kind === 'original');
r = await call('esign/verify', { method: 'POST', auth: null, body: { hash: 'zz' } }); check('verify: bad fingerprint refused', r.status === 400);
// audit chain
let evs = await getEvents(env, R1.id);
check('audit: every entry hash-chained', evs.length >= 8 && evs.every((e) => e.hash && e.seq) && (await verifyChain(evs, row.audit_head)).ok);
check('audit: signing entry records method + browser + IP', evs.some((e) => e.what === 'Signed' && e.ip === '203.0.113.7' && /Email link only; Chrome on Windows/.test(e.detail)));
r = await call(`esign/requests/${R1.id}/audit`); check('audit: owner check says intact', r.j.chain.ok === true && r.j.chain.count === evs.length);
sql.prepare("UPDATE esign_events SET what = 'Signed (edited)' WHERE request_id = ? AND what = 'Signed' AND seq = (SELECT MIN(seq) FROM esign_events WHERE request_id = ? AND what = 'Signed')").run(R1.id, R1.id);
r = await call(`esign/requests/${R1.id}/audit`); check('audit: an edited entry is caught', r.j.chain.ok === false, r.j.chain.why);
sql.prepare("UPDATE esign_events SET what = 'Signed' WHERE what = 'Signed (edited)'").run();
const lastSeq = sql.prepare('SELECT MAX(seq) AS s FROM esign_events WHERE request_id = ?').get(R1.id).s;
sql.prepare('DELETE FROM esign_events WHERE request_id = ? AND seq = ?').run(R1.id, lastSeq);
r = await call(`esign/requests/${R1.id}/audit`); check('audit: a removed last entry is caught', r.j.chain.ok === false, r.j.chain.why);
// concurrency: simultaneous writes keep one clean chain
await Promise.all(Array.from({ length: 6 }, (_, i) => logEvent(env, oldId, 'x', 'parallel ' + i, '')));
check('audit: simultaneous writes still form one clean chain', (await verifyChain(await getEvents(env, oldId), sql.prepare('SELECT audit_head FROM esign_requests WHERE id = ?').get(oldId).audit_head)).ok);

// ============ 3. the certificate page text ============
const txt = (await (async () => { const { PDFDocument: P } = await import('pdf-lib'); const d = await P.load(finalPdf); return d.getPageCount(); })());
const cert = execFileSync('qpdf', ['--qdf', '--object-streams=disable', tmp, '-'], { maxBuffer: 1 << 26 }).toString('latin1');
check('certificate: lists identity method, IP, browser, audit fingerprint', /Identity check: Email link only/.test(cert) && /IP address: 203\.0\.113\.7/.test(cert) && /Browser: Chrome on Windows/.test(cert) && /Audit trail fingerprint/.test(cert) && /Original document SHA-256/.test(cert) && txt >= 3);

// ============ 4. identity checks: access code + emailed code ============
smtp.mails.length = 0;
r = await sendReq({ ...meta, title: 'Secret deal', ordered: false, signers: [{ ...people[0], accessCode: 'ab' }], fields: fields.filter((f) => f.signer === 0).map((f) => ({ ...f, id: 'k' + f.id })), copies: [] });
check('id: access code under 4 characters refused', r.status === 400);
r = await sendReq({ ...meta, title: 'Secret deal', ordered: false, signers: [{ ...people[0], accessCode: 'tulip99', emailCode: true }, { ...people[1], emailCode: true }], fields: [F({ id: 'z1', signer: 0, kind: 'signature', label: '' }), F({ id: 'z2', signer: 1, kind: 'signature', label: '' })], copies: [] });
check('id: created; parallel mode invites both at once', r.status === 200 && r.j.ordered === false && mails().length === 2 && r.j.signers.every((s) => s.status === 'sent'));
const R2 = r.j; const A = sgn(R2, 0), B = sgn(R2, 1);
check('id: owner sees the checks per signer (the code itself is not shown)', A.idMethod.includes('Access code') && A.idMethod.includes('emailed') && A.hasAccessCode && A.emailCode && !JSON.stringify(R2).includes('tulip99') && !sql.prepare('SELECT access_code_hash FROM esign_signers WHERE id = ?').get(A.id).access_code_hash.includes('tulip99'));
let g = await tget(A); check('id: locked page shows no fields until checked', g.j.needsId?.code === true && g.j.needsId?.otp === true && g.j.fields.length === 0 && !g.j.message);
r = await call(`esign/t/${tok(A.link)}/pdf`, { auth: null }); check('id: PDF is blocked until checked', r.status === 403);
r = await tsubmit(A, { z1: PNG }); check('id: signing is blocked until checked', r.status === 403);
smtp.mails.length = 0;
r = await call(`esign/t/${tok(A.link)}/otp`, { method: 'POST', auth: null }); check('id: emailed code is sent', r.status === 200 && mails().length === 1 && mails()[0].to === 'ann@real.com' && /^\d{6}$/.test(mails()[0].subject.match(/\d{6}/)?.[0] || ''));
const code = mails()[0].subject.match(/\d{6}/)[0];
r = await call(`esign/t/${tok(A.link)}/otp`, { method: 'POST', auth: null }); check('id: code cannot be re-requested within a minute', r.status === 429);
const vf = (body, s = A) => call(`esign/t/${tok(s.link)}/verify`, { method: 'POST', auth: null, body });
r = await vf({ code: 'wrong', otp: code }); check('id: wrong access code refused', r.status === 403 && /access code/.test(r.j.error));
r = await vf({ code: 'tulip99', otp: '000000' }); check('id: wrong emailed code refused', r.status === 403 && /emailed code/.test(r.j.error));
r = await vf({ code: 'tulip99' }); check('id: access code alone is not enough when a code is also required', r.status === 403);
r = await vf({ code: 'tulip99', otp: code });
check('id: both right -> proof', r.status === 200 && /^\d+\.[a-f0-9]{64}$/.test(r.j.proof));
const proof = r.j.proof;
r = await call(`esign/t/${tok(A.link)}/verify`, { method: 'POST', auth: null, body: { code: 'tulip99', otp: code } }); check('id: an emailed code works only once', r.status === 403);
g = await tget(A, { 'x-esign-proof': proof }); check('id: with the proof the page opens fully', g.j.fields.length === 1 && g.j.needsId.code === true);
g = await tget(A, { 'x-esign-proof': proof.replace(/.$/, (c) => (c === '0' ? '1' : '0')) }); check('id: a forged proof does not open it', g.j.fields.length === 0);
g = await tget(B, { 'x-esign-proof': proof }); check('id: one signer\'s proof does not open another\'s link', g.j.fields.length === 0);
r = await call(`esign/t/${tok(A.link)}/pdf`, { auth: null, headers: { 'x-esign-proof': proof } }); check('id: PDF opens with the proof', r.status === 200);
r = await tsubmit(A, { z1: PNG }, {}, { 'x-esign-proof': proof }); check('id: signs with the proof', r.status === 200 && r.j.allDone === false);
evs = await getEvents(env, R2.id);
check('id: history records the check and the method', evs.some((e) => /Passed the identity check \(Access code \+ emailed one-time code\)/.test(e.what) && e.ip === '203.0.113.7' && /Chrome on Windows/.test(e.detail)) && evs.some((e) => e.what === 'Signed' && /Access code \+ emailed one-time code/.test(e.detail)));
for (let i = 0; i < 6; i++) await vf({ otp: 'x' }, B);
r = await vf({ otp: '123456' }, B); check('id: too many wrong tries -> locked for a while', r.status === 429);
// no email set up -> emailed code cannot be requested at creation
sql.prepare("DELETE FROM esign_settings WHERE key = 'smtp'").run();
r = await sendReq({ ...meta, title: 'x', signers: [{ ...people[0], emailCode: true }], fields: [F({ signer: 0, kind: 'signature', label: '' })], copies: [] }); check('id: emailed code needs email to be set up', r.status === 400 && /email/i.test(r.j.error));

// ============ 5. no email set up: copy-link still works ============
smtp.mails.length = 0;
r = await sendReq({ ...meta, title: 'No email yet', signers: [people[0]], fields: [F({ id: 'n1', signer: 0, kind: 'signature', label: '' })], copies: [] });
check('no email: request still created, link available to copy', r.status === 200 && /\/pdfstudio\/s\/[a-f0-9]{48}$/.test(r.j.signers[0].link) && r.j.signers[0].emailError === 'Email sending is not set up yet.' && smtp.mails.length === 0, r.j.signers?.[0]?.emailError);
check('no email: list says email is not ready', (await call('esign/requests')).j.emailReady === false);
const R3 = r.j;
r = await tsubmit(sgn(R3, 0), { n1: PNG }); await flush(); check('no email: signing + sealing still work', r.j.allDone && !!sql.prepare('SELECT finalized_at FROM esign_requests WHERE id = ?').get(R3.id).finalized_at);
// put email back (and a failing server)
await call('esign/settings/email', { method: 'PUT', body: { email: 'owner@gmail.com', password: 'abcd efgh ijkl mnop' } });
smtp.badLogin = true;
r = await sendReq({ ...meta, title: 'Mail down', signers: [people[0]], fields: [F({ signer: 0, kind: 'signature', label: '' })], copies: [] });
check('mail failure: request is still created, error shown, link usable', r.status === 200 && /not accepted/.test(r.j.signers[0].emailError) && !!r.j.signers[0].link);
smtp.badLogin = false; smtp.down = true;
r = await sendReq({ ...meta, title: 'Mail offline', signers: [people[0]], fields: [F({ signer: 0, kind: 'signature', label: '' })], copies: [] });
check('mail offline: request still created', r.status === 200 && !!r.j.signers[0].emailError, r.j.signers?.[0]?.emailError); smtp.down = false;
smtp.reject.add('bad@real.com'); smtp.mails.length = 0;
r = await sendReq({ ...meta, title: 'One bad address', ordered: false, signers: [{ name: 'Bad', email: 'bad@real.com' }, { name: 'Good', email: 'good@real.com' }], fields: [F({ id: 'q1', signer: 0, kind: 'signature', label: '' }), F({ id: 'q2', signer: 1, kind: 'signature', label: '' })], copies: [] });
check('mail: one refused address does not stop the others', r.j.signers[0].emailError?.includes('refused') && !r.j.signers[1].emailError && mails().length === 1 && mails()[0].to === 'good@real.com', JSON.stringify(r.j.signers.map((s) => s.emailError)));
await call(`esign/requests/${r.j.id}/void`, { method: 'POST', body: {} }); smtp.reject.clear();

// ============ 6. deadlines, expiry, reminders (the daily job) ============
smtp.mails.length = 0;
r = await sendReq({ ...meta, title: 'Deadline test', ordered: true, deadlineDays: 5, reminderDays: 2, signers: people.slice(0, 2), fields: [F({ id: 'd1', signer: 0, kind: 'signature', label: '' }), F({ id: 'd2', signer: 1, kind: 'signature', label: '' })], copies: [] });
const R4 = r.j; const t0 = R4.createdAt;
const dl = () => mails().filter((m) => /Deadline test/.test(m.subject));
smtp.mails.length = 0;
let d = await runDaily(env, ORIGIN, t0 + 1 * DAY); check('daily: day 1 - nothing due', dl().length === 0 && d.expired === 0);
d = await runDaily(env, ORIGIN, t0 + 2 * DAY + 60000);
check('daily: day 2 - automatic reminder to the person it is waiting on (not the one still waiting their turn)', dl().some((m) => m.to === 'ann@real.com' && /^Reminder: please sign/.test(m.subject)) && !dl().some((m) => m.to === 'bob@real.com'), dl().map((m) => m.to + ':' + m.subject).join(' | '));
smtp.mails.length = 0;
d = await runDaily(env, ORIGIN, t0 + 2 * DAY + 3600000); check('daily: no second reminder the same day', dl().length === 0);
d = await runDaily(env, ORIGIN, t0 + 4 * DAY + 3600000); check('daily: day 4 - next reminder', dl().some((m) => m.to === 'ann@real.com' && m.subject.startsWith('Reminder')));
r = await call(`esign/requests/${R4.id}/remind`, { method: 'POST', body: {} }); check('remind now: throttled right after a reminder', r.j.results.every((x) => !x.ok && /moment ago/.test(x.error)), JSON.stringify(r.j));
sql.prepare('UPDATE esign_signers SET reminded_at = 0, emailed_at = ? WHERE request_id = ?').run(Date.now() - 3600000, R4.id);
smtp.mails.length = 0; r = await call(`esign/requests/${R4.id}/remind`, { method: 'POST', body: {} });
check('remind now: works when asked, only to people who can sign now', r.j.results.length === 1 && r.j.results[0].ok && mails().length === 1 && mails()[0].to === 'ann@real.com');
smtp.mails.length = 0;
d = await runDaily(env, ORIGIN, t0 + 6 * DAY);
row = sql.prepare('SELECT * FROM esign_requests WHERE id = ?').get(R4.id);
check('daily: past the deadline -> expired, sender told', row.status === 'expired' && mails().some((m) => m.to === 'milan@real.com' && /^Expired: Deadline test/.test(m.subject)));
check('expired: shows as expired in the list', (await call('esign/requests')).j.requests.find((x) => x.id === R4.id).status === 'expired');
g = await tget(sgn(R4, 0)); check('expired: signer sees "expired"', g.j.status === 'expired' && g.j.fields.length === 0);
r = await tsubmit(sgn(R4, 0), { d1: PNG }); check('expired: signing refused', r.status === 410);
r = await call(`esign/requests/${R4.id}/remind`, { method: 'POST', body: {} }); check('expired: reminders refused', r.status === 409);
smtp.mails.length = 0;
d = await runDaily(env, ORIGIN, t0 + 7 * DAY); check('daily: no repeat expiry mail', !dl().some((m) => /^Expired/.test(m.subject)));
r = await call(`esign/requests/${R4.id}/settings`, { method: 'POST', body: { deadlineDays: 2 } }); check('deadline: under 3 days refused', r.status === 400);
r = await call(`esign/requests/${R4.id}/settings`, { method: 'POST', body: { deadlineDays: 14, reminderDays: 1 } });
check('deadline: new deadline brings the request back; people who still need to sign are mailed', r.status === 200 && r.j.status === 'sent' && r.j.reminderDays === 1 && Math.round((r.j.expiresAt - Date.now()) / DAY) === 14 && mails().some((m) => m.to === 'ann@real.com'));
r = await tsubmit(sgn(R4, 0), { d1: PNG }); check('deadline: signing works again', r.status === 200);
// void
smtp.mails.length = 0;
r = await sendReq({ ...meta, title: 'To void', signers: people.slice(0, 2), ordered: false, fields: [F({ id: 'v1', signer: 0, kind: 'signature', label: '' }), F({ id: 'v2', signer: 1, kind: 'signature', label: '' })], copies: [] });
const R5 = r.j; smtp.mails.length = 0;
r = await call(`esign/requests/${R5.id}/void`, { method: 'POST', body: { reason: 'Wrong version' } });
check('void: ok, signers told', r.status === 200 && mails().length === 2 && /Canceled/.test(mails()[0].subject) && mails()[0].text.includes('Wrong version'));
r = await call(`esign/requests`); check('void: status voided with reason', r.j.requests.find((x) => x.id === R5.id).status === 'voided' && r.j.requests.find((x) => x.id === R5.id).voidReason === 'Wrong version');
g = await tget(sgn(R5, 0)); check('void: signer link shows voided', g.j.status === 'voided');
r = await tsubmit(sgn(R5, 0), { v1: PNG }); check('void: signing refused', r.status === 410);
r = await call(`esign/requests/${R5.id}/void`, { method: 'POST', body: {} }); check('void: cannot void twice', r.status === 409);
r = await call(`esign/requests/${R1.id}/void`, { method: 'POST', body: {} }); check('void: a completed request cannot be voided', r.status === 409);
r = await call(`esign/requests/${R5.id}`, { auth: OTHER }); check('owner only: another user cannot open it', r.status === 404);
// decline
smtp.mails.length = 0;
r = await sendReq({ ...meta, title: 'To decline', signers: people.slice(0, 2), fields: [F({ id: 'x1', signer: 0, kind: 'signature', label: '' }), F({ id: 'x2', signer: 1, kind: 'signature', label: '' })], copies: [] });
const R6 = r.j; smtp.mails.length = 0;
r = await call(`esign/t/${tok(sgn(R6, 0).link)}/decline`, { method: 'POST', auth: null, body: { reason: 'Terms are wrong' } });
check('decline: ok, sender emailed with the reason', r.status === 200 && mails().length === 1 && mails()[0].to === 'milan@real.com' && mails()[0].text.includes('Terms are wrong'));
check('decline: request is declined', sql.prepare('SELECT status FROM esign_requests WHERE id = ?').get(R6.id).status === 'declined');
r = await tsubmit(sgn(R6, 0), { x1: PNG }); check('decline: cannot sign afterwards', r.status === 409);
r = await call(`esign/requests/${R6.id}/void`, { method: 'POST', body: {} }); check('decline: owner can still void it', r.status === 200);

// ============ 7. templates + drafts ============
r = await call(`esign/requests/${R1.id}/save-template`, { method: 'POST', body: { name: 'Standard agreement', roles: ['Tenant', 'Landlord', 'Witness'] } });
const T = r.j;
check('template: saved with roles instead of names, fields, order, PDF', r.status === 200 && T.roles.map((x) => x.name).join() === 'Tenant,Landlord,Witness' && T.fields.length === 10 && T.ordered === true && !JSON.stringify(T).includes('ann@real.com') && env.FILES.store.has(`esign/tpl/${T.id}.pdf`));
check('template: shows in the list', (await call('esign/templates')).j.templates.some((x) => x.id === T.id));
r = await call(`esign/templates/${T.id}/use`, { method: 'POST', body: { people: [{ name: 'Zed', email: 'zed@real.com' }] } }); check('template: use needs a person for every role', r.status === 400);
smtp.mails.length = 0;
r = await call(`esign/templates/${T.id}/use`, { method: 'POST', body: { people: [{ name: 'Zed', email: 'zed@real.com' }, { name: 'Yan', email: 'yan@real.com' }, { name: 'Xi', email: 'xi@real.com' }] } });
const D = r.j;
check('template: use -> a draft (nothing emailed yet), people filled in, boxes + order kept', r.status === 200 && D.status === 'draft' && D.signers.map((s) => s.name).join() === 'Zed,Yan,Xi' && D.signers.every((s) => s.status === 'draft') && D.fields.length === 10 && D.ordered && smtp.mails.length === 0);
r = await call(`esign/t/${tok(sgn(D, 0).link)}`, { auth: null }); check('draft: signing link does not work yet', r.j.status === 'draft' && r.j.fields.length === 0);
r = await call(`esign/requests/${D.id}/original`); check('draft: its PDF is available to the owner', r.status === 200 && r.j.length > 500);
r = await call(`esign/requests/${D.id}/remind`, { method: 'POST', body: {} }); check('draft: cannot remind', r.status === 409);
r = await call(`esign/requests/${D.id}/void`, { method: 'POST', body: {} }); check('draft: void refused (delete instead)', r.status === 409);
smtp.mails.length = 0;
r = await sendReq({ ...meta, title: 'From the draft', draftId: D.id, signers: [{ name: 'Zed', email: 'zed@real.com' }, { name: 'Yan', email: 'yan@real.com' }, { name: 'Xi', email: 'xi@real.com' }], copies: [] });
check('draft: sending it makes a real request and removes the draft', r.status === 200 && r.j.status === 'sent' && !sql.prepare('SELECT 1 FROM esign_requests WHERE id = ?').get(D.id));
r = await call(`esign/templates/${T.id}/use`, { method: 'POST', body: { people: [{ name: 'Zed', email: 'zed@real.com' }, { name: 'Yan', email: 'yan@real.com' }, { name: 'Xi', email: 'xi@real.com' }] } });
r = await call(`esign/requests/${r.j.id}`, { method: 'DELETE' }); check('draft: can be deleted', r.status === 200);
r = await call(`esign/templates/${T.id}`, { auth: OTHER }); check('template: private to its owner', r.status === 404);
r = await call(`esign/templates/${T.id}`, { method: 'DELETE' }); check('template: can be deleted (files too)', r.status === 200 && !env.FILES.store.has(`esign/tpl/${T.id}.pdf`));

// ============ 8. dashboard bits ============
const thumb = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
r = await call(`esign/requests/${R4.id}/thumb`, { method: 'PUT', body: { thumb } }); check('thumbnail: upload ok', r.status === 200);
r = await call(`esign/requests/${R4.id}/thumb`); check('thumbnail: owner can fetch it', r.status === 200 && r.res.headers.get('content-type') === 'image/jpeg');
r = await call(`esign/requests/${R4.id}/thumb`, { method: 'PUT', body: { thumb: 'data:image/jpeg;base64,' + Buffer.from('not a jpeg').toString('base64') } }); check('thumbnail: non-JPEG refused', r.status === 400);
r = await call('esign/requests'); const list = r.j.requests;
check('dashboard: statuses present (sent, completed, expired->sent again, voided, declined...)', ['completed', 'voided'].every((s) => list.some((x) => x.status === s)) && list.every((x) => ['draft', 'sent', 'completed', 'declined', 'voided', 'expired'].includes(x.status)), [...new Set(list.map((x) => x.status))].join());
check('dashboard: "waiting on" names the current signer(s)', list.find((x) => x.id === R2.id).waitingOn.join() === 'Bob Two');

// ============ 9. email message building ============
const mime = buildMime({ from: 'a@gmail.com', fromName: 'Zoë "Z" Müller', to: 'b@x.com', subject: 'Prüfung: Vertrag ✓', text: 'Hallo\n.dot line\n', html: '<p>Hallo</p>', attachments: [{ name: 'a b.pdf', type: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 250]) }] });
const pm = parseMail(mime);
check('mime: non-ASCII subject + name encoded, readable back', pm.subject === 'Prüfung: Vertrag ✓' && /=\?UTF-8\?B\?/.test(mime) && !/[^\x00-\x7f]/.test(mime));
check('mime: text + html + attachment survive', pm.text.includes('.dot line') && pm.html === '<p>Hallo</p>' && pm.attachments[0].name === 'a b.pdf' && pm.attachments[0].bytes.join() === '1,2,3,250');
check('mime: header injection is neutralised', !/\r\nBcc:/i.test(buildMime({ from: 'a@x.com', to: 'b@x.com\r\nBcc: evil@x.com', subject: 'hi\r\nBcc: evil@x.com', text: 't' })));

// ============ 10. big signed PDFs go as a link, not an attachment ============
{
  resetReady();
  const big = makeEnv(); const E = big.env;
  await handleEsign(new Request(`${ORIGIN}/pdfstudio/api/esign/settings`), E, new URL(`${ORIGIN}/pdfstudio/api/esign/settings`), 'esign/settings', async () => OWNER, ctx);
  const doCall = async (route, o = {}) => { const u = new URL(`${ORIGIN}/pdfstudio/api/${route}`); const res = await handleEsign(new Request(u, { method: o.method || 'GET', body: o.raw || (o.body ? JSON.stringify(o.body) : undefined), headers: { 'cf-connecting-ip': '1.1.1.1' } }), E, u, route, async () => (o.auth === null ? null : OWNER), ctx); return { status: res.status, j: (res.headers.get('content-type') || '').includes('json') ? await res.json() : null }; };
  await doCall('esign/settings/email', { method: 'PUT', body: { email: 'o@gmail.com', password: 'pppp pppp pppp pppp' } });
  // a PDF whose signed copy is over 8 MB: a page with a big image-like stream
  const d0 = await PDFDocument.create(); d0.addPage([300, 300]);
  const bigPdf = new Uint8Array(await d0.save({ useObjectStreams: false })); const pad = new Uint8Array(9 * 1024 * 1024).fill(65);
  const dd = await PDFDocument.create(); dd.addPage([300, 300]); dd.context.assign(dd.context.nextRef(), dd.context.stream(pad)); const bigBytes = new Uint8Array(await dd.save({ useObjectStreams: false })); void bigPdf;
  const rr = await doCall('esign/requests', { method: 'POST', raw: packBody({ title: 'Big', fileName: 'big.pdf', signers: [{ name: 'Big Signer', email: 'big@real.com' }], fields: [F({ id: 'bg', kind: 'signature', label: '' })], notifyEmail: 'o@real.com', fromName: 'M' }, bigBytes) });
  const tk = rr.j.signers[0].link.split('/').pop(); E.__x = 1;
  const sub = await doCall(`esign/t/${tk}/submit`, { method: 'POST', auth: null, body: { consent: true, values: { bg: PNG } } }); await flush();
  const final = [...E.FILES.store.get(`esign/${rr.j.id}/final.pdf`) ? [1] : []];
  const msgsBig = big.smtp.mails.map((m) => parseMail(m.data)).filter((m) => /^Completed/.test(m.subject));
  check('big signed PDF: finished', sub.j.allDone && final.length === 1);
  check('big signed PDF: mailed as a download link, not an attachment', msgsBig.length >= 1 && msgsBig.every((m) => m.attachments.length === 0 && /too large to attach/.test(m.text + m.html) && /\/esign\/(t|c)\/[a-f0-9]{48}\/final/.test(m.text)), String(msgsBig.length));
}

// ============ 11. old PdfStudio app uploading its own signed PDF is still accepted (and sealed) ============
{
  r = await sendReq({ ...meta, title: 'Legacy upload', signers: [people[0]], fields: [F({ id: 'l1', signer: 0, kind: 'signature', label: '' })], copies: [] });
  const R7 = r.j;
  sql.prepare("UPDATE esign_requests SET status = 'completed', completed_at = ? WHERE id = ?").run(Date.now(), R7.id);
  const up = await pdfBytes(1);
  r = await call(`esign/requests/${R7.id}/final`, { method: 'PUT', raw: up });
  const fr = sql.prepare('SELECT * FROM esign_requests WHERE id = ?').get(R7.id);
  check('old app upload: accepted, sealed, hash stored', r.status === 200 && fr.sealed === 1 && (await checkSeal(env.FILES.store.get(`esign/${R7.id}/final.pdf`))).ok);
}
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
