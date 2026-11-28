// Unit tests for the e-signature rules (worker/esign-core.js): signing order, field checks, deadlines, reminders, the hash-chained history.
// Run:  node scripts/t-esign-core.mjs
import * as C from '../worker/esign-core.js';
let fails = 0; const check = (n, ok, i = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i ? '  ' + i : '')); if (!ok) fails++; };
const DAY = C.DAY;

// ---- signing order ----
const mk = (...st) => st.map((status, idx) => ({ idx, status }));
let sg = mk('sent', 'waiting', 'waiting');
check('order: only first is invited at the start', C.initialSignerStatus(0, true) === 'sent' && C.initialSignerStatus(1, true) === 'waiting' && C.initialSignerStatus(2, false) === 'sent');
check('order: nobody to invite while first is unsigned', C.nextToInvite(sg, true).length === 0);
sg = mk('signed', 'waiting', 'waiting');
check('order: after first signs, only the second is next', C.nextToInvite(sg, true).map((s) => s.idx).join() === '1');
sg = mk('signed', 'sent', 'waiting');
check('order: third still waits for the second', C.nextToInvite(sg, true).length === 0 && !C.isTurn(sg, sg[2], true) && C.isTurn(sg, sg[1], true));
check('parallel: everyone may sign any time', C.isTurn(mk('sent', 'sent', 'sent'), { idx: 2 }, false));
check('waiting on = invited, unsigned', C.waitingOn(mk('signed', 'viewed', 'waiting', 'declined')).map((s) => s.idx).join() === '1');

// ---- people ----
check('people: bad email refused', !!C.cleanPeople([{ name: 'A', email: 'nope' }], 10, 'signer').error);
check('people: placeholder address refused', !!C.cleanPeople([{ name: 'A', email: 'a@ledger.invalid' }], 10, 'signer').error);
check('people: duplicate signer email refused', !!C.cleanPeople([{ name: 'A', email: 'a@x.com' }, { name: 'B', email: 'A@x.com' }], 10, 'signer').error);
check('people: 11 signers refused', !!C.cleanPeople(Array.from({ length: 11 }, (_, i) => ({ name: 'N' + i, email: `n${i}@x.com` })), 10, 'signer').error);
check('people: 10 signers fine', C.cleanPeople(Array.from({ length: 10 }, (_, i) => ({ name: 'N' + i, email: `n${i}@x.com` })), 10, 'signer').people.length === 10);

// ---- fields ----
const F = (o) => ({ id: 'f' + Math.random().toString(36).slice(2, 6), page: 0, signer: 0, kind: 'text', x: 10, y: 10, w: 100, h: 20, ...o });
check('fields: all 8 kinds accepted', C.cleanFields(['signature', 'initials', 'date', 'text', 'number', 'checkbox'].map((kind) => F({ kind })).concat([F({ kind: 'dropdown', options: ['a', 'b'] }), F({ kind: 'radio', options: ['x', 'y', 'z'] })]), 1).fields?.length === 8);
check('fields: dropdown needs 2+ choices', !!C.cleanFields([F({ kind: 'dropdown', options: ['only'] })], 1).error);
check('fields: unknown kind refused', !!C.cleanFields([F({ kind: 'laser' })], 1).error);
check('fields: signer out of range refused', !!C.cleanFields([F({ signer: 3 })], 2).error);
check('fields: tiny box refused', !!C.cleanFields([F({ w: 1 })], 1).error);
check('fields: required defaults to true, optional kept', C.cleanFields([F({}), F({ required: false })], 1).fields.map((f) => f.required).join() === 'true,false');
check('fields: date is always required', C.cleanFields([F({ kind: 'date', required: false })], 1).fields[0].required === true);

// ---- what a signer sends ----
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const fl = (kind, extra = {}) => ({ id: kind + (extra.id || ''), kind, label: kind, required: true, ...extra });
const v = (fields, vals) => C.validateSubmission(fields, vals, Date.UTC(2026, 10, 28, 12));
check('submit: signature required', !!v([fl('signature')], {}).error);
check('submit: optional signature may be blank', !v([fl('signature', { required: false })], {}).error);
check('submit: signature must be a png data url', !!v([fl('signature')], { signature: 'http://evil' }).error && !v([fl('signature')], { signature: PNG }).error);
check('submit: date is the server date', v([fl('date')], {}).clean.date === '2026-11-28T12:00:00.000Z');
check('submit: text required / trimmed', !!v([fl('text')], { text: '  ' }).error && v([fl('text')], { text: '  Hi  ' }).clean.text === 'Hi');
check('submit: number accepts 1,250.50', v([fl('number')], { number: '1,250.50' }).clean.number === '1250.50');
check('submit: number rejects words', !!v([fl('number')], { number: 'abc' }).error && !!v([fl('number')], { number: '1e5' }).error);
check('submit: required checkbox must be ticked', !!v([fl('checkbox')], { checkbox: false }).error && v([fl('checkbox')], { checkbox: true }).clean.checkbox === 'true');
check('submit: optional checkbox unticked = false', v([fl('checkbox', { required: false })], {}).clean.checkbox === 'false');
check('submit: dropdown must be a listed choice', !!v([fl('dropdown', { options: ['a', 'b'] })], { dropdown: 'c' }).error && v([fl('dropdown', { options: ['a', 'b'] })], { dropdown: 'b' }).clean.dropdown === 'b');
check('submit: radio required', !!v([fl('radio', { options: ['a', 'b'] })], {}).error && !v([fl('radio', { options: ['a', 'b'], required: false })], {}).error);

// ---- deadline + reminders ----
check('deadline: 3..90 only', C.parseDeadlineDays(2) === null && C.parseDeadlineDays(3) === 3 && C.parseDeadlineDays('90') === 90 && C.parseDeadlineDays(91) === null);
check('reminders: off/1/2/3/7 only', [0, 1, 2, 3, 7].every((n) => C.parseReminderDays(n) === n) && C.parseReminderDays(5) === null);
const now = 1_800_000_000_000;
const rq = { status: 'sent', reminder_days: 3, expires_at: now + 10 * DAY };
const s0 = { status: 'sent', emailed_at: now, invited_at: now };
check('reminder: not due before the interval', !C.reminderDue(rq, s0, now + 2 * DAY));
check('reminder: due after the interval', C.reminderDue(rq, s0, now + 3 * DAY));
check('reminder: not for waiting / signed signers', !C.reminderDue(rq, { ...s0, status: 'waiting' }, now + 9 * DAY) && !C.reminderDue(rq, { ...s0, status: 'signed' }, now + 9 * DAY));
check('reminder: off means never', !C.reminderDue({ ...rq, reminder_days: 0 }, s0, now + 9 * DAY));
check('reminder: not after expiry', !C.reminderDue(rq, s0, now + 11 * DAY));
check('reminder: counts from the last reminder', !C.reminderDue(rq, { ...s0, reminded_at: now + 3 * DAY }, now + 5 * DAY) && C.reminderDue(rq, { ...s0, reminded_at: now + 3 * DAY }, now + 6 * DAY));
check('status: expired computed from the deadline', C.effectiveStatus(rq, now + 11 * DAY) === 'expired' && C.effectiveStatus(rq, now) === 'sent');
check('status: old canceled = voided', C.effectiveStatus({ status: 'canceled' }) === 'voided');
check('status: completed never expires', C.effectiveStatus({ status: 'completed', expires_at: 1 }) === 'completed');
check('remind now: throttled for 5 minutes', !C.manualRemindOk({ emailed_at: now }, now + 60000) && C.manualRemindOk({ emailed_at: now }, now + 6 * 60000));

// ---- identity ----
check('id method wording', C.idMethod({}) === 'Email link only' && C.idMethod({ access_code_hash: 'x' }).includes('Access code') && C.idMethod({ email_code: 1 }).includes('Emailed') && C.idMethod({ access_code_hash: 'x', email_code: 1 }).includes('+'));
check('access code hash depends on salt and code', (await C.hashAccessCode('1234', 'a')) !== (await C.hashAccessCode('1234', 'b')) && (await C.hashAccessCode(' 1234 ', 'a')) === (await C.hashAccessCode('1234', 'a')));
check('one-time code is 6 digits', /^\d{6}$/.test(C.makeOtp()));
check('safeEqual', C.safeEqual('abc', 'abc') && !C.safeEqual('abc', 'abd') && !C.safeEqual('abc', 'ab'));

// ---- hash chain ----
async function chain(n) {
  const out = []; let prev = C.GENESIS;
  for (let i = 1; i <= n; i++) { const e = { seq: i, at: 1000 + i, who: 'w' + i, what: 'did ' + i, ip: '1.1.1.' + i, detail: '' }; const hash = await C.eventHash(prev, e); out.push({ ...e, prev_hash: prev, hash }); prev = hash; }
  return out;
}
let ev = await chain(5);
let r = await C.verifyChain(ev, ev[4].hash);
check('chain: good chain verifies', r.ok && r.count === 5 && r.head === ev[4].hash);
check('chain: order of rows does not matter', (await C.verifyChain([...ev].reverse(), ev[4].hash)).ok);
let t = ev.map((e) => ({ ...e })); t[2].what = 'did something else';
r = await C.verifyChain(t, ev[4].hash); check('chain: edited text is caught', !r.ok && r.brokenAt === 3, r.why);
t = ev.map((e) => ({ ...e })); t[2].who = 'someone else';
check('chain: edited name is caught', !(await C.verifyChain(t)).ok);
t = ev.filter((e) => e.seq !== 3);
r = await C.verifyChain(t, ev[4].hash); check('chain: removed middle entry is caught', !r.ok, r.why);
r = await C.verifyChain(ev.slice(0, 4), ev[4].hash); check('chain: removed last entry is caught (head)', !r.ok, r.why);
r = await C.verifyChain(ev.slice(1)); check('chain: removed first entry is caught', !r.ok, r.why);
t = ev.map((e) => ({ ...e })); t[3].at = 5;
check('chain: changed time is caught', !(await C.verifyChain(t)).ok);
t = ev.map((e) => ({ ...e })); [t[1], t[2]] = [{ ...t[2], seq: 2 }, { ...t[1], seq: 3 }];
check('chain: swapped entries are caught', !(await C.verifyChain(t)).ok);
check('chain: old entries without hashes are skipped', (await C.verifyChain([{ seq: null, at: 1, what: 'old' }, ...ev], ev[4].hash)).ok);
check('chain: empty is fine', (await C.verifyChain([])).ok);
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
