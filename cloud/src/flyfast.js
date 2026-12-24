// FlyFast (trivedipos.com/flyfast): a transport / parcel booking system (LR = lorry receipt), web only. Started Dec 13 2026.
// Works like the LR systems Indian transport companies use: book an LR at a branch, load it on a truck (loading sheet + truck hire),
// receive it at the other branch, deliver it to the customer, bill TBB parties. Every rupee that moves is a line in the branch cash book.
// Runs inside the Ledger Durable Object, so people use their Trivedi account (app switch: apps.fly; a member of a FlyFast company can always open it).
//
// Words: PAID = consignor paid at booking. TO PAY = consignee pays at delivery. TBB = "to be billed": the party gets a monthly invoice. FOC = free.
//        LS = loading sheet (the LRs on one truck). LHPV = the truck hire slip (hire, advance paid at loading, balance paid at arrival).
// Roles: owner (everything), manager (every branch), clerk (only their own branch).
// LR status: booked -> dispatched (on an LS) -> received (at the other branch) -> delivered.   cancelled only while booked.
// Tables: ff_co, ff_member, ff_branch, ff_party, ff_lr, ff_ls, ff_inv, ff_cash, ff_seq, ff_log.

import { ffAsk } from './flyfast-ask.js';
import { voiceRoute, onceSeen, onceDone } from './ask-kit.js';

export function ffInit(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS ff_co(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, owner TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ff_member(co INTEGER NOT NULL, user TEXT NOT NULL, role TEXT NOT NULL, branch INTEGER, at INTEGER NOT NULL, PRIMARY KEY(co, user));
    CREATE TABLE IF NOT EXISTS ff_branch(id INTEGER PRIMARY KEY AUTOINCREMENT, co INTEGER NOT NULL, name TEXT NOT NULL, code TEXT NOT NULL, city TEXT, data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS ff_party(id INTEGER PRIMARY KEY AUTOINCREMENT, co INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT, city TEXT, tbb INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS ff_lr(id INTEGER PRIMARY KEY AUTOINCREMENT, co INTEGER NOT NULL, no TEXT NOT NULL, day TEXT NOT NULL, frm INTEGER NOT NULL, dest INTEGER NOT NULL, pay TEXT NOT NULL,
      cnor INTEGER, cnee INTEGER, cnorName TEXT, cneeName TEXT, pkgs INTEGER NOT NULL, total REAL NOT NULL, status TEXT NOT NULL, ls INTEGER, inv INTEGER, data TEXT NOT NULL, by TEXT, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS ff_lr_co ON ff_lr(co, status);
    CREATE INDEX IF NOT EXISTS ff_lr_day ON ff_lr(co, day);
    CREATE INDEX IF NOT EXISTS ff_lr_no ON ff_lr(co, no);
    CREATE TABLE IF NOT EXISTS ff_ls(id INTEGER PRIMARY KEY AUTOINCREMENT, co INTEGER NOT NULL, no TEXT NOT NULL, day TEXT NOT NULL, frm INTEGER NOT NULL, dest INTEGER NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, by TEXT, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ff_inv(id INTEGER PRIMARY KEY AUTOINCREMENT, co INTEGER NOT NULL, no TEXT NOT NULL, day TEXT NOT NULL, party INTEGER NOT NULL, branch INTEGER NOT NULL, total REAL NOT NULL, paid REAL NOT NULL DEFAULT 0, data TEXT NOT NULL, by TEXT, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ff_cash(id INTEGER PRIMARY KEY AUTOINCREMENT, co INTEGER NOT NULL, branch INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, head TEXT NOT NULL, amount REAL NOT NULL, mode TEXT, ref TEXT, note TEXT, by TEXT, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS ff_cash_b ON ff_cash(co, branch, day);
    CREATE TABLE IF NOT EXISTS ff_seq(co INTEGER NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(co, k));
    CREATE TABLE IF NOT EXISTS ff_log(id INTEGER PRIMARY KEY AUTOINCREMENT, co INTEGER NOT NULL, at INTEGER NOT NULL, by TEXT, what TEXT NOT NULL)`);
}

export const PAY = ['PAID', 'TOPAY', 'TBB', 'FOC'];
export const CHARGES = [['freight', 'Freight'], ['crossing', 'Crossing'], ['builty', 'Builty charge'], ['hamali', 'Hamali'], ['ddc', 'Door delivery'], ['other', 'Other']];   // same boxes as the owner's old system
const PACKING = ['Box', 'Bag', 'Bundle', 'Carton', 'Drum', 'Parcel', 'Bora', 'Roll', 'Loose', 'Other'];
const EXP_HEADS = ['Hamali', 'Diesel', 'Rent', 'Salary', 'Electricity', 'Phone', 'Office', 'Repair', 'Truck hire', 'Other'];
const INC_HEADS = ['Commission', 'Other income'];

const r2 = x => Math.round((Number(x) || 0) * 100) / 100;
const money = x => { const n = r2(x); return n >= 0 && n <= 1e8 ? n : NaN; };
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const parse = s => { try { return JSON.parse(s || '{}') || {}; } catch (e) { return {}; } };
export const dayIST = t => new Date(t + 5.5 * 36e5).toISOString().slice(0, 10);   // the business is in India: days are Indian days
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

/* ---------------- helpers on the Ledger object L ---------------- */
function nextNo(L, co, k) {
  const r = L.one('SELECT n FROM ff_seq WHERE co=? AND k=?', co, k), n = (r ? r.n : 0) + 1;
  L.sql.exec('INSERT INTO ff_seq(co,k,n) VALUES(?,?,?) ON CONFLICT(co,k) DO UPDATE SET n=excluded.n', co, k, n); return n;
}
const log = (L, co, by, what) => { L.sql.exec('INSERT INTO ff_log(co,at,by,what) VALUES(?,?,?,?)', co, Date.now(), by, clip(what, 400)); };
function cash(L, co, branch, kind, head, amount, o = {}) {
  if (!amount) return;
  L.sql.exec('INSERT INTO ff_cash(co,branch,day,kind,head,amount,mode,ref,note,by,at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    co, branch, o.day || dayIST(Date.now()), kind, head, r2(amount), o.mode || 'Cash', o.ref || '', clip(o.note, 200), o.by || '', Date.now());
}
const branchOf = (L, co, id) => L.one('SELECT * FROM ff_branch WHERE co=? AND id=?', co, Number(id));
const partyOf = (L, co, id) => L.one('SELECT * FROM ff_party WHERE co=? AND id=?', co, Number(id));
function lrView(L, r, names) {
  const d = parse(r.data); names = names || {};
  return { id: r.id, no: r.no, day: r.day, frm: r.frm, dest: r.dest, frmName: names[r.frm] || '', destName: names[r.dest] || '', pay: r.pay, cnor: r.cnor, cnee: r.cnee,
    cnorName: r.cnorName, cneeName: r.cneeName, pkgs: r.pkgs, total: r.total, status: r.status, ls: r.ls, inv: r.inv, by: r.by, at: r.at, ...d };
}
const branchNames = (L, co) => Object.fromEntries(L.rows('SELECT id, name FROM ff_branch WHERE co=?', co).map(b => [b.id, b.name]));
function partyFrom(L, co, x, kind) {   // a party picked from the list, or a new name typed at the counter (saved as a party so it is there next time)
  x = x || {};
  if (x.id) { const p = partyOf(L, co, x.id); if (!p) return { error: 'That ' + kind + ' is not in the list any more.' }; return { id: p.id, name: p.name, phone: p.phone || '', tbb: !!p.tbb, gst: parse(p.data).gst || '' }; }
  const name = clip(x.name, 80); if (name.length < 2) return { error: 'Type the ' + kind + ' name.' };
  const phone = clip(x.phone, 20).replace(/[^0-9+ ]/g, '');
  const old = L.one('SELECT * FROM ff_party WHERE co=? AND lower(name)=lower(?) AND ifnull(phone,\'\')=?', co, name, phone);
  if (old) return { id: old.id, name: old.name, phone: old.phone || '', tbb: !!old.tbb, gst: parse(old.data).gst || '' };
  L.sql.exec('INSERT INTO ff_party(co,name,phone,city,tbb,data) VALUES(?,?,?,?,0,?)', co, name, phone, clip(x.city, 40), JSON.stringify({ gst: clip(x.gst, 20), address: clip(x.address, 160) }));
  return { id: L.one('SELECT MAX(id) id FROM ff_party WHERE co=?', co).id, name, phone, tbb: false, gst: clip(x.gst, 20) };
}

/* what one LR's form gives (booking and edit) */
function lrForm(L, co, b, ctx) {
  const pay = String(b.pay || '').toUpperCase(); if (!PAY.includes(pay)) return { error: 'Pick Paid, To Pay, TBB or FOC.' };
  const frm = ctx.role === 'clerk' ? ctx.branch : Number(b.frm), dest = Number(b.dest);
  if (!branchOf(L, co, frm)) return { error: 'Pick the booking branch.' };
  const db = branchOf(L, co, dest); if (!db || !db.active) return { error: 'Pick where it is going (destination branch).' };
  if (frm === dest) return { error: 'The destination must be another branch.' };
  const cnor = partyFrom(L, co, b.cnor, 'consignor (sender)'); if (cnor.error) return cnor;
  const cnee = partyFrom(L, co, b.cnee, 'consignee (receiver)'); if (cnee.error) return cnee;
  if (pay === 'TBB' && !cnor.tbb && !cnee.tbb) return { error: 'TBB is only for parties marked "TBB (monthly bill)" in Masters → Parties.' };
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 10).map(it => ({ qty: Math.max(0, Math.min(99999, Math.round(Number(it.qty) || 0))), packing: PACKING.includes(it.packing) ? it.packing : 'Box', said: clip(it.said, 60) })).filter(it => it.qty > 0);
  if (!items.length) return { error: 'Type how many packages (at least one line).' };
  const pkgs = items.reduce((a, it) => a + it.qty, 0);
  const ch = {}; for (const [k] of CHARGES) { const v = money((b.charges || {})[k]); if (Number.isNaN(v)) return { error: 'A charge is not a number.' }; ch[k] = v; }
  const gstPct = [0, 5, 12, 18].includes(Number(b.gstPct)) ? Number(b.gstPct) : 0;
  const sub = r2(Object.values(ch).reduce((a, v) => a + v, 0)), gst = r2(sub * gstPct / 100), total = pay === 'FOC' ? 0 : r2(sub + gst);
  const weight = money(b.weight), value = money(b.value);
  if (Number.isNaN(weight) || Number.isNaN(value)) return { error: 'Weight and goods value must be numbers.' };
  return { pay, frm, dest, cnor, cnee, pkgs, total, data: { items, charges: ch, sub, gstPct, gst, weight, chWeight: money(b.chWeight) || weight, wtRate: money(b.wtRate) || 0, value, invNo: clip(b.invNo, 40), ewb: clip(b.ewb, 20), privateMark: clip(b.privateMark, 40), remarks: clip(b.remarks, 200), cnorPhone: cnor.phone, cneePhone: cnee.phone, cnorGst: cnor.gst, cneeGst: cnee.gst } };
}

/* dashboard numbers for one branch (or all, for owner / manager: branch 0) */
function dash(L, co, branch) {
  const today = dayIST(Date.now()), bf = branch ? ' AND frm=' + Number(branch) : '', bd = branch ? ' AND dest=' + Number(branch) : '';
  const book = L.rows("SELECT pay, COUNT(*) n, SUM(total) t FROM ff_lr WHERE co=? AND day=? AND status<>'cancelled'" + bf + ' GROUP BY pay', co, today);
  const by = Object.fromEntries(PAY.map(p => [p, { n: 0, t: 0 }])); for (const r of book) by[r.pay] = { n: r.n, t: r2(r.t) };
  const cashToday = L.rows("SELECT kind, SUM(amount) t FROM ff_cash WHERE co=? AND day=?" + (branch ? ' AND branch=' + Number(branch) : '') + ' GROUP BY kind', co, today);
  const ci = Object.fromEntries(cashToday.map(r => [r.kind, r2(r.t)]));
  const delCash = L.one("SELECT SUM(amount) t FROM ff_cash WHERE co=? AND day=? AND head='To Pay collected'" + (branch ? ' AND branch=' + Number(branch) : ''), co, today);
  const tbbOut = L.one('SELECT SUM(total) t FROM ff_lr WHERE co=? AND pay=\'TBB\' AND status<>\'cancelled\' AND inv IS NULL' + bf, co);
  const invOut = L.one('SELECT SUM(total-paid) t FROM ff_inv WHERE co=?' + (branch ? ' AND branch=' + Number(branch) : ''), co);
  const n = (q, ...a) => L.one('SELECT COUNT(*) n FROM ff_lr WHERE co=? AND ' + q, co, ...a).n;
  return { today, booking: by, bookingTotal: r2(PAY.reduce((a, p) => a + by[p].t, 0)), deliveredCash: r2(delCash && delCash.t), income: ci.in || 0, expense: ci.out || 0,
    tbbUnbilled: r2(tbbOut && tbbOut.t), tbbBilledDue: r2(invOut && invOut.t),
    pendingDispatch: n("status='booked'" + bf), incoming: n("status='dispatched'" + bd), pendingDelivery: n("status='received'" + bd) };
}

/* ---------------- the API ---------------- */
export async function ffUser(L, req, p, me, H) {
  if (!p.startsWith('/api/ff/')) return null;
  const j = H.json, url = new URL(req.url), q = k => url.searchParams.get(k);
  const memberOf = L.rows('SELECT m.co, m.role, m.branch, c.name FROM ff_member m JOIN ff_co c ON c.id=m.co WHERE m.user=? ORDER BY c.name', me.username);
  if (!H.appOn(me, 'fly') && !memberOf.length) return j(403, { error: 'FlyFast is turned off for this login. Ask the owner to turn it on.' });
  const by = me.username;

  if (p === '/api/ff/me' && req.method === 'GET') return j(200, { me: { name: me.name || me.username, user: me.username, admin: !!me.admin }, companies: memberOf, canCreate: H.appOn(me, 'fly'),
    pay: PAY, charges: CHARGES, packing: PACKING, expHeads: EXP_HEADS, incHeads: INC_HEADS });
  if (p === '/api/ff/co' && req.method === 'POST') {   // make a new transport company; the maker is its owner
    if (!H.appOn(me, 'fly')) return j(403, { error: 'Only the site owner or a login with FlyFast turned on can make a company.' });
    const b = await H.jbody(4000), name = clip(b.name, 80); if (name.length < 2) return j(400, { error: 'Type the company name.' });
    if (L.one('SELECT COUNT(*) n FROM ff_co WHERE owner=?', by).n >= 10) return j(400, { error: 'This login already has 10 companies.' });
    L.sql.exec('INSERT INTO ff_co(name,owner,data,at) VALUES(?,?,?,?)', name, by, JSON.stringify({ phone: clip(b.phone, 30), address: clip(b.address, 200), gst: clip(b.gst, 20) }), Date.now());
    const co = L.one('SELECT MAX(id) id FROM ff_co WHERE owner=?', by).id;
    L.sql.exec('INSERT INTO ff_member(co,user,role,branch,at) VALUES(?,?,?,?,?)', co, by, 'owner', null, Date.now());
    const bn = clip(b.branch, 40), bc = clip(b.code, 6).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (bn && bc) L.sql.exec('INSERT INTO ff_branch(co,name,code,city,data) VALUES(?,?,?,?,?)', co, bn, bc, clip(b.city, 40), '{}');
    log(L, co, by, 'made the company ' + name); return j(200, { ok: true, co });
  }

  // everything else is inside one company the person belongs to
  const coId = Number(q('co') || req.headers.get('x-ff-co') || 0), m = memberOf.find(x => x.co === coId);
  if (!m) return j(403, { error: 'Pick your company first.' });
  const co = coId, ctx = { role: m.role, branch: m.branch }, boss = m.role === 'owner' || m.role === 'manager';
  const myBranch = b => boss || Number(b) === ctx.branch;
  const c = L.one('SELECT * FROM ff_co WHERE id=?', co);

  // "✨ Ask" (flyfast-ask.js): it looks things up through the GET routes below, as this same person
  if (p === '/api/ff/ask/voice') return voiceRoute(L, req, by, H);
  if (p === '/api/ff/ask') {
    const get = async path => { const r = await ffUser(L, new Request('https://trivedipos.com/api/ff/' + path, { headers: { 'x-ff-co': String(co) } }), '/api/ff/' + path.split('?')[0], me, H), d = await r.json(); if (!r.ok) throw Object.assign(new Error(d.error), { code: r.status }); return d; };
    return ffAsk(L, req, by, H, co, get, dayIST);
  }

  if (p === '/api/ff/boot' && req.method === 'GET') {
    const branches = L.rows('SELECT id, name, code, city, data, active FROM ff_branch WHERE co=? ORDER BY name', co).map(b => ({ ...b, ...parse(b.data), data: undefined }));
    const parties = L.rows('SELECT id, name, phone, city, tbb, data, active FROM ff_party WHERE co=? ORDER BY name LIMIT 20000', co).map(x => ({ ...x, ...parse(x.data), data: undefined, tbb: !!x.tbb }));
    const members = boss ? L.rows('SELECT user, role, branch FROM ff_member WHERE co=? ORDER BY role, user', co).map(x => { const u = L.findUser(x.user); return { ...x, name: u ? (u.name || u.username) : x.user, email: u ? u.email || '' : '' }; }) : [];
    const nextLr = Object.fromEntries(branches.map(b => [b.id, b.code + '-' + (((L.one('SELECT n FROM ff_seq WHERE co=? AND k=?', co, 'lr:' + b.id) || {}).n || 0) + 1)]));
    return j(200, { co: { id: c.id, name: c.name, owner: c.owner, ...parse(c.data) }, role: m.role, branch: m.branch, branches, parties, members, nextLr });
  }
  if (p === '/api/ff/dash' && req.method === 'GET') { const b = boss ? Number(q('branch') || 0) : ctx.branch; return j(200, dash(L, co, b)); }

  /* ---- masters ---- */
  if (p === '/api/ff/co/save' && req.method === 'POST') {
    if (m.role !== 'owner') return j(403, { error: 'Only the owner can change the company details.' });
    const b = await H.jbody(4000), name = clip(b.name, 80); if (name.length < 2) return j(400, { error: 'Type the company name.' });
    L.sql.exec('UPDATE ff_co SET name=?, data=? WHERE id=?', name, JSON.stringify({ ...parse(c.data), phone: clip(b.phone, 30), address: clip(b.address, 200), gst: clip(b.gst, 20), terms: clip(b.terms, 600) }), co);
    log(L, co, by, 'changed company details'); return j(200, { ok: true });
  }
  if (p === '/api/ff/branch' && req.method === 'POST') {
    if (!boss) return j(403, { error: 'Only the owner or a manager can change branches.' });
    const b = await H.jbody(4000), name = clip(b.name, 40), code = clip(b.code, 6).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (name.length < 2) return j(400, { error: 'Type the branch name.' }); if (code.length < 2) return j(400, { error: 'Type a short branch code (2 to 6 letters), like JND.' });
    const dup = L.one('SELECT id FROM ff_branch WHERE co=? AND (upper(code)=? OR lower(name)=lower(?)) AND id<>?', co, code, name, Number(b.id) || 0);
    if (dup) return j(400, { error: 'Another branch already has that name or code.' });
    const data = JSON.stringify({ phone: clip(b.phone, 30), address: clip(b.address, 200) });
    if (b.id) { const old = branchOf(L, co, b.id); if (!old) return j(404, { error: 'No such branch.' }); L.sql.exec('UPDATE ff_branch SET name=?, code=?, city=?, data=?, active=? WHERE id=?', name, code, clip(b.city, 40), data, b.active === false ? 0 : 1, old.id); }
    else L.sql.exec('INSERT INTO ff_branch(co,name,code,city,data) VALUES(?,?,?,?,?)', co, name, code, clip(b.city, 40), data);
    log(L, co, by, (b.id ? 'changed' : 'added') + ' branch ' + name); return j(200, { ok: true });
  }
  if (p === '/api/ff/party' && req.method === 'POST') {
    const b = await H.jbody(4000), name = clip(b.name, 80); if (name.length < 2) return j(400, { error: 'Type the party name.' });
    if (b.tbb && !boss) return j(403, { error: 'Only the owner or a manager can make a party TBB.' });
    const data = JSON.stringify({ gst: clip(b.gst, 20), address: clip(b.address, 200), contact: clip(b.contact, 60), rate: money(b.rate) || 0 });
    if (b.id) { const old = partyOf(L, co, b.id); if (!old) return j(404, { error: 'No such party.' }); if (!boss && !!old.tbb !== !!b.tbb) return j(403, { error: 'Only the owner or a manager can change TBB.' });
      L.sql.exec('UPDATE ff_party SET name=?, phone=?, city=?, tbb=?, data=?, active=? WHERE id=?', name, clip(b.phone, 20), clip(b.city, 40), b.tbb ? 1 : 0, data, b.active === false ? 0 : 1, old.id); }
    else L.sql.exec('INSERT INTO ff_party(co,name,phone,city,tbb,data) VALUES(?,?,?,?,?,?)', co, name, clip(b.phone, 20), clip(b.city, 40), b.tbb ? 1 : 0, data);
    return j(200, { ok: true, id: b.id || L.one('SELECT MAX(id) id FROM ff_party WHERE co=?', co).id });
  }
  if (p === '/api/ff/member' && req.method === 'POST') {   // add / change / remove a person (by their Trivedi account email or sign-in name)
    if (!boss) return j(403, { error: 'Only the owner or a manager can add people.' });
    const b = await H.jbody(2000), id = clip(b.user, 120);
    let u = L.findUser(id); if (!u && id.includes('@')) { const list = L.usersWithEmail(id); if (list.length === 1) u = list[0]; }
    if (!u) return j(404, { error: 'No Trivedi account with that email. Ask them to sign up at trivedipos.com first.' });
    if (u.username === c.owner) return j(400, { error: 'The owner cannot be changed here.' });
    const old = L.one('SELECT role FROM ff_member WHERE co=? AND user=?', co, u.username);
    if (b.remove) { if (!old) return j(404, { error: 'Not a member.' }); if (old.role === 'manager' && m.role !== 'owner') return j(403, { error: 'Only the owner can remove a manager.' });
      L.sql.exec('DELETE FROM ff_member WHERE co=? AND user=?', co, u.username); log(L, co, by, 'removed ' + u.username); return j(200, { ok: true }); }
    const role = ['manager', 'clerk'].includes(b.role) ? b.role : 'clerk';
    if ((role === 'manager' || (old && old.role === 'manager')) && m.role !== 'owner') return j(403, { error: 'Only the owner can add or change a manager.' });
    const br = role === 'clerk' ? Number(b.branch) : null; if (role === 'clerk' && !branchOf(L, co, br)) return j(400, { error: 'Pick the branch this person works at.' });
    L.sql.exec('INSERT INTO ff_member(co,user,role,branch,at) VALUES(?,?,?,?,?) ON CONFLICT(co,user) DO UPDATE SET role=excluded.role, branch=excluded.branch', co, u.username, role, br, Date.now());
    log(L, co, by, (old ? 'changed ' : 'added ') + u.username + ' as ' + role); return j(200, { ok: true });
  }

  /* ---- LR booking ---- */
  if (p === '/api/ff/lr' && req.method === 'POST') {
    const b = await H.jbody(20000), f = lrForm(L, co, b, ctx); if (f.error) return j(400, { error: f.error });
    if (!myBranch(f.frm)) return j(403, { error: 'You can only book at your own branch.' });
    const br = branchOf(L, co, f.frm), no = br.code + '-' + nextNo(L, co, 'lr:' + br.id), day = dayIST(Date.now());
    L.sql.exec('INSERT INTO ff_lr(co,no,day,frm,dest,pay,cnor,cnee,cnorName,cneeName,pkgs,total,status,data,by,at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      co, no, day, f.frm, f.dest, f.pay, f.cnor.id, f.cnee.id, f.cnor.name, f.cnee.name, f.pkgs, f.total, 'booked', JSON.stringify({ ...f.data, hist: [{ at: Date.now(), by, what: 'Booked' }] }), by, Date.now());
    const id = L.one('SELECT MAX(id) id FROM ff_lr WHERE co=?', co).id;
    if (f.pay === 'PAID' && f.total) cash(L, co, f.frm, 'in', 'Paid booking', f.total, { ref: 'LR ' + no, by, mode: b.mode === 'UPI' ? 'UPI' : 'Cash' });
    log(L, co, by, 'booked LR ' + no); return j(200, { ok: true, id, no });
  }
  if (p === '/api/ff/lr/edit' && req.method === 'POST') {   // only while it has not left the branch
    const b = await H.jbody(20000), old = L.one('SELECT * FROM ff_lr WHERE co=? AND id=?', co, Number(b.id));
    if (!old) return j(404, { error: 'No such LR.' }); if (old.status !== 'booked') return j(400, { error: 'This LR is already on a truck. It can only be changed before loading.' });
    if (!myBranch(old.frm)) return j(403, { error: 'This LR belongs to another branch.' });
    const f = lrForm(L, co, { ...b, frm: old.frm }, { ...ctx, role: 'clerk', branch: old.frm }); if (f.error) return j(400, { error: f.error });
    const od = parse(old.data), hist = (od.hist || []).concat([{ at: Date.now(), by, what: 'Changed (was ' + old.pay + ' ₹' + old.total + ')' }]);
    if (old.pay === 'PAID' && old.total) cash(L, co, old.frm, 'out', 'LR changed (old amount back)', old.total, { ref: 'LR ' + old.no, by });
    if (f.pay === 'PAID' && f.total) cash(L, co, old.frm, 'in', 'Paid booking', f.total, { ref: 'LR ' + old.no, by });
    L.sql.exec('UPDATE ff_lr SET dest=?, pay=?, cnor=?, cnee=?, cnorName=?, cneeName=?, pkgs=?, total=?, data=? WHERE id=?', f.dest, f.pay, f.cnor.id, f.cnee.id, f.cnor.name, f.cnee.name, f.pkgs, f.total, JSON.stringify({ ...f.data, hist }), old.id);
    log(L, co, by, 'changed LR ' + old.no); return j(200, { ok: true, id: old.id, no: old.no });
  }
  if (p === '/api/ff/lr/cancel' && req.method === 'POST') {
    const b = await H.jbody(2000), old = L.one('SELECT * FROM ff_lr WHERE co=? AND id=?', co, Number(b.id)), why = clip(b.reason, 120);
    if (!old) return j(404, { error: 'No such LR.' }); if (old.status !== 'booked') return j(400, { error: 'Only an LR that is not loaded yet can be cancelled.' });
    if (!myBranch(old.frm)) return j(403, { error: 'This LR belongs to another branch.' }); if (why.length < 3) return j(400, { error: 'Type why it is cancelled.' });
    const d = parse(old.data); d.hist = (d.hist || []).concat([{ at: Date.now(), by, what: 'Cancelled: ' + why }]); d.cancelReason = why;
    if (old.pay === 'PAID' && old.total) cash(L, co, old.frm, 'out', 'LR cancelled (money back)', old.total, { ref: 'LR ' + old.no, by });
    L.sql.exec("UPDATE ff_lr SET status='cancelled', data=? WHERE id=?", JSON.stringify(d), old.id);
    log(L, co, by, 'cancelled LR ' + old.no + ': ' + why); return j(200, { ok: true });
  }
  if (p === '/api/ff/lr/get' && req.method === 'GET') {
    const no = clip(q('no'), 30).toUpperCase(), r = no ? L.one('SELECT * FROM ff_lr WHERE co=? AND upper(no)=?', co, no) : L.one('SELECT * FROM ff_lr WHERE co=? AND id=?', co, Number(q('id')));
    if (!r) return j(404, { error: 'No LR with that number.' });
    const names = branchNames(L, co), v = lrView(L, r, names), ls = r.ls ? L.one('SELECT no, data FROM ff_ls WHERE id=?', r.ls) : null;
    if (ls) { v.lsNo = ls.no; v.vehicle = parse(ls.data).vehicle; }
    if (r.inv) v.invNo = (L.one('SELECT no FROM ff_inv WHERE id=?', r.inv) || {}).no;
    return j(200, { lr: v });
  }
  if (p === '/api/ff/lrs' && req.method === 'GET') {   // lists: by status, branch, dates, party, pay type
    const w = ['co=?'], a = [co], st = q('status'), from = q('from'), to = q('to'), pay = q('pay');
    if (st && ['booked', 'dispatched', 'received', 'delivered', 'cancelled'].includes(st)) { w.push('status=?'); a.push(st); } else if (!q('all')) w.push("status<>'cancelled'");
    if (q('frm')) { w.push('frm=?'); a.push(Number(q('frm'))); } if (q('dest')) { w.push('dest=?'); a.push(Number(q('dest'))); }
    if (isDay(from)) { w.push('day>=?'); a.push(from); } if (isDay(to)) { w.push('day<=?'); a.push(to); }
    if (pay && PAY.includes(pay)) { w.push('pay=?'); a.push(pay); }
    if (q('party')) { w.push('(cnor=? OR cnee=?)'); a.push(Number(q('party')), Number(q('party'))); }
    if (q('unbilled')) w.push('inv IS NULL');
    if (q('ls')) { w.push('ls=?'); a.push(Number(q('ls'))); }
    const names = branchNames(L, co), rows = L.rows('SELECT * FROM ff_lr WHERE ' + w.join(' AND ') + ' ORDER BY id DESC LIMIT 2000', ...a);
    return j(200, { lrs: rows.map(r => lrView(L, r, names)) });
  }

  /* ---- loading sheet + truck hire (LHPV) ---- */
  if (p === '/api/ff/ls' && req.method === 'POST') {
    const b = await H.jbody(60000), frm = boss ? Number(b.frm) : ctx.branch, dest = Number(b.dest);
    if (!branchOf(L, co, frm) || !branchOf(L, co, dest) || frm === dest) return j(400, { error: 'Pick from and to branches.' });
    if (!myBranch(frm)) return j(403, { error: 'You can only load at your own branch.' });
    const vehicle = clip(b.vehicle, 20).toUpperCase(); if (vehicle.length < 4) return j(400, { error: 'Type the truck number.' });
    const ids = [...new Set((Array.isArray(b.lrs) ? b.lrs : []).map(Number))].slice(0, 500); if (!ids.length) return j(400, { error: 'Tick the LRs that go on this truck.' });
    const lrs = ids.map(id => L.one('SELECT * FROM ff_lr WHERE co=? AND id=?', co, id));
    const bad = lrs.find(r => !r || r.status !== 'booked' || r.frm !== frm); if (bad !== undefined) return j(400, { error: 'LR ' + (bad ? bad.no : '?') + ' is not waiting at this branch any more. Reload and try again.' });
    const hire = money(b.hire), adv = money(b.advance); if (Number.isNaN(hire) || Number.isNaN(adv) || adv > hire) return j(400, { error: 'Advance can not be more than the hire.' });
    const br = branchOf(L, co, frm), no = 'LS-' + br.code + '-' + nextNo(L, co, 'ls:' + frm), day = dayIST(Date.now());
    const data = { vehicle, driver: clip(b.driver, 60), driverPhone: clip(b.driverPhone, 20), owner: clip(b.truckOwner, 60), hire, advance: adv, balance: r2(hire - adv), balancePaid: 0, remarks: clip(b.remarks, 200),
      lrCount: lrs.length, pkgs: lrs.reduce((s, r) => s + r.pkgs, 0), toPay: r2(lrs.filter(r => r.pay === 'TOPAY').reduce((s, r) => s + r.total, 0)) };
    L.sql.exec('INSERT INTO ff_ls(co,no,day,frm,dest,status,data,by,at) VALUES(?,?,?,?,?,?,?,?,?)', co, no, day, frm, dest, 'dispatched', JSON.stringify(data), by, Date.now());
    const lsId = L.one('SELECT MAX(id) id FROM ff_ls WHERE co=?', co).id;
    for (const r of lrs) { const d = parse(r.data); d.hist = (d.hist || []).concat([{ at: Date.now(), by, what: 'Loaded on ' + no + ' (' + vehicle + ')' }]); L.sql.exec("UPDATE ff_lr SET status='dispatched', ls=?, data=? WHERE id=?", lsId, JSON.stringify(d), r.id); }
    if (adv) cash(L, co, frm, 'out', 'Truck hire advance', adv, { ref: no + ' ' + vehicle, by });
    log(L, co, by, 'dispatched ' + no + ' with ' + lrs.length + ' LRs'); return j(200, { ok: true, id: lsId, no });
  }
  if (p === '/api/ff/ls/list' && req.method === 'GET') {
    const w = ['co=?'], a = [co]; if (q('status')) { w.push('status=?'); a.push(q('status')); } if (q('dest')) { w.push('dest=?'); a.push(Number(q('dest'))); } if (q('frm')) { w.push('frm=?'); a.push(Number(q('frm'))); }
    if (isDay(q('from'))) { w.push('day>=?'); a.push(q('from')); } if (isDay(q('to'))) { w.push('day<=?'); a.push(q('to')); }
    const names = branchNames(L, co);
    return j(200, { ls: L.rows('SELECT * FROM ff_ls WHERE ' + w.join(' AND ') + ' ORDER BY id DESC LIMIT 1000', ...a).map(s => ({ id: s.id, no: s.no, day: s.day, frm: s.frm, dest: s.dest, frmName: names[s.frm], destName: names[s.dest], status: s.status, by: s.by, ...parse(s.data) })) });
  }
  if (p === '/api/ff/ls/get' && req.method === 'GET') {
    const s = L.one('SELECT * FROM ff_ls WHERE co=? AND (id=? OR upper(no)=?)', co, Number(q('id')) || 0, clip(q('no'), 30).toUpperCase()); if (!s) return j(404, { error: 'No such loading sheet.' });
    const names = branchNames(L, co);
    return j(200, { ls: { id: s.id, no: s.no, day: s.day, frm: s.frm, dest: s.dest, frmName: names[s.frm], destName: names[s.dest], status: s.status, by: s.by, ...parse(s.data) },
      lrs: L.rows('SELECT * FROM ff_lr WHERE co=? AND ls=? ORDER BY no', co, s.id).map(r => lrView(L, r, names)) });
  }
  if (p === '/api/ff/ls/receive' && req.method === 'POST') {   // the truck arrived: tick what came; pay the hire balance
    const b = await H.jbody(60000), s = L.one('SELECT * FROM ff_ls WHERE co=? AND id=?', co, Number(b.id)); if (!s) return j(404, { error: 'No such loading sheet.' });
    if (s.status !== 'dispatched') return j(400, { error: 'This truck is already received.' }); if (!myBranch(s.dest)) return j(403, { error: 'Only the destination branch can receive this truck.' });
    const got = new Set((Array.isArray(b.lrs) ? b.lrs : []).map(Number)), d = parse(s.data), paid = money(b.balancePaid);
    if (Number.isNaN(paid) || paid > d.balance) return j(400, { error: 'Balance paid can not be more than the balance (₹' + d.balance + ').' });
    const lrs = L.rows("SELECT * FROM ff_lr WHERE co=? AND ls=? AND status='dispatched'", co, s.id); let short = 0;
    for (const r of lrs) {
      const ld = parse(r.data);
      if (got.has(r.id)) { ld.hist = (ld.hist || []).concat([{ at: Date.now(), by, what: 'Received at destination' }]); L.sql.exec("UPDATE ff_lr SET status='received', data=? WHERE id=?", JSON.stringify(ld), r.id); }
      else { short++; ld.short = true; ld.hist = (ld.hist || []).concat([{ at: Date.now(), by, what: 'SHORT: not on the truck when it arrived' }]); L.sql.exec('UPDATE ff_lr SET data=? WHERE id=?', JSON.stringify(ld), r.id); }
    }
    d.balancePaid = paid; d.receivedAt = Date.now(); d.receivedBy = by; d.short = short; d.recvRemarks = clip(b.remarks, 200);
    L.sql.exec("UPDATE ff_ls SET status=?, data=? WHERE id=?", short ? 'short' : 'received', JSON.stringify(d), s.id);
    if (paid) cash(L, co, s.dest, 'out', 'Truck hire balance', paid, { ref: s.no + ' ' + d.vehicle, by });
    log(L, co, by, 'received ' + s.no + (short ? ' (' + short + ' short)' : '')); return j(200, { ok: true, short });
  }
  if (p === '/api/ff/lr/found' && req.method === 'POST') {   // a SHORT LR turned up later
    const b = await H.jbody(1000), r = L.one("SELECT * FROM ff_lr WHERE co=? AND id=? AND status='dispatched'", co, Number(b.id)); if (!r) return j(404, { error: 'No such LR on the way.' });
    if (!myBranch(r.dest)) return j(403, { error: 'Only the destination branch can receive it.' });
    const d = parse(r.data); delete d.short; d.hist = (d.hist || []).concat([{ at: Date.now(), by, what: 'Received (came later)' }]);
    L.sql.exec("UPDATE ff_lr SET status='received', data=? WHERE id=?", JSON.stringify(d), r.id);
    if (!L.one("SELECT COUNT(*) n FROM ff_lr WHERE ls=? AND status='dispatched'", r.ls).n) L.sql.exec("UPDATE ff_ls SET status='received' WHERE id=?", r.ls);
    return j(200, { ok: true });
  }

  /* ---- delivery ---- */
  if (p === '/api/ff/deliver' && req.method === 'POST') {
    const b = await H.jbody(4000), r = L.one('SELECT * FROM ff_lr WHERE co=? AND id=?', co, Number(b.id)); if (!r) return j(404, { error: 'No such LR.' });
    const again = onceSeen(L, by, b.ask); if (again) return j(200, again);   // Yes pressed twice on an Ask card
    if (r.status !== 'received') return j(400, { error: r.status === 'delivered' ? 'Already delivered.' : 'This LR has not arrived at the branch yet.' });
    if (!myBranch(r.dest)) return j(403, { error: 'Only the destination branch can deliver it.' });
    const who = clip(b.receiver, 60); if (who.length < 2) return j(400, { error: 'Type who took the goods.' });
    const extra = money(b.extra), disc = money(b.discount); if (Number.isNaN(extra) || Number.isNaN(disc)) return j(400, { error: 'Amounts must be numbers.' });
    const due = r.pay === 'TOPAY' ? r2(r.total + extra - disc) : r2(extra - disc);
    if (due < 0) return j(400, { error: 'Discount is more than the amount.' });
    const d = parse(r.data); d.delivery = { at: Date.now(), day: dayIST(Date.now()), receiver: who, phone: clip(b.phone, 20), idProof: clip(b.idProof, 40), extra, discount: disc, collected: due, mode: b.mode === 'UPI' ? 'UPI' : 'Cash', by, door: !!b.door };
    d.hist = (d.hist || []).concat([{ at: Date.now(), by, what: 'Delivered to ' + who + (due ? ' (₹' + due + ' collected)' : '') }]);
    L.sql.exec("UPDATE ff_lr SET status='delivered', data=? WHERE id=?", JSON.stringify(d), r.id);
    if (due) cash(L, co, r.dest, 'in', r.pay === 'TOPAY' ? 'To Pay collected' : 'Delivery charges', due, { ref: 'LR ' + r.no, by, mode: d.delivery.mode });
    log(L, co, by, 'delivered LR ' + r.no); return j(200, onceDone(L, by, b.ask, { ok: true, collected: due }));
  }

  /* ---- TBB bills ---- */
  if (p === '/api/ff/inv' && req.method === 'POST') {
    if (!boss) return j(403, { error: 'Only the owner or a manager can make bills.' });
    const b = await H.jbody(60000), party = partyOf(L, co, b.party); if (!party) return j(400, { error: 'Pick the party.' });
    const ids = [...new Set((Array.isArray(b.lrs) ? b.lrs : []).map(Number))].slice(0, 1000); if (!ids.length) return j(400, { error: 'Tick the LRs to bill.' });
    const lrs = ids.map(id => L.one("SELECT * FROM ff_lr WHERE co=? AND id=? AND pay='TBB' AND status<>'cancelled' AND inv IS NULL", co, id));
    if (lrs.some(r => !r || (r.cnor !== party.id && r.cnee !== party.id))) return j(400, { error: 'One of the LRs is already billed or is not for this party. Reload and try again.' });
    const total = r2(lrs.reduce((s, r) => s + r.total, 0)), no = 'INV-' + nextNo(L, co, 'inv'), branch = Number(b.branch) || lrs[0].frm;
    L.sql.exec('INSERT INTO ff_inv(co,no,day,party,branch,total,paid,data,by,at) VALUES(?,?,?,?,?,?,0,?,?,?)', co, no, dayIST(Date.now()), party.id, branch, total, JSON.stringify({ lrs: lrs.map(r => r.id), pays: [], note: clip(b.note, 200) }), by, Date.now());
    const invId = L.one('SELECT MAX(id) id FROM ff_inv WHERE co=?', co).id; for (const r of lrs) L.sql.exec('UPDATE ff_lr SET inv=? WHERE id=?', invId, r.id);
    log(L, co, by, 'made bill ' + no + ' for ' + party.name); return j(200, { ok: true, id: invId, no, total });
  }
  if (p === '/api/ff/inv/list' && req.method === 'GET') {
    const w = ['i.co=?'], a = [co]; if (q('party')) { w.push('i.party=?'); a.push(Number(q('party'))); } if (q('due')) w.push('i.total>i.paid');
    return j(200, { invs: L.rows('SELECT i.*, p.name partyName FROM ff_inv i JOIN ff_party p ON p.id=i.party WHERE ' + w.join(' AND ') + ' ORDER BY i.id DESC LIMIT 1000', ...a).map(i => ({ ...i, ...parse(i.data), data: undefined })) });
  }
  if (p === '/api/ff/inv/get' && req.method === 'GET') {
    const i = L.one('SELECT i.*, p.name partyName, p.phone partyPhone, p.city partyCity, p.data pdata FROM ff_inv i JOIN ff_party p ON p.id=i.party WHERE i.co=? AND i.id=?', co, Number(q('id'))); if (!i) return j(404, { error: 'No such bill.' });
    const names = branchNames(L, co);
    return j(200, { inv: { ...i, ...parse(i.data), party: { name: i.partyName, phone: i.partyPhone, city: i.partyCity, ...parse(i.pdata) }, data: undefined, pdata: undefined },
      lrs: L.rows('SELECT * FROM ff_lr WHERE co=? AND inv=? ORDER BY day, no', co, i.id).map(r => lrView(L, r, names)) });
  }
  if (p === '/api/ff/inv/pay' && req.method === 'POST') {
    const b = await H.jbody(2000), i = L.one('SELECT * FROM ff_inv WHERE co=? AND id=?', co, Number(b.id)); if (!i) return j(404, { error: 'No such bill.' });
    const again = onceSeen(L, by, b.ask); if (again) return j(200, again);   // Yes pressed twice on an Ask card
    const amt = money(b.amount); if (!(amt > 0)) return j(400, { error: 'Type the amount received.' }); if (amt > r2(i.total - i.paid)) return j(400, { error: 'That is more than what is due (₹' + r2(i.total - i.paid) + ').' });
    const branch = boss ? (Number(b.branch) || i.branch) : ctx.branch; if (!branchOf(L, co, branch)) return j(400, { error: 'Pick the branch that got the money.' });
    const d = parse(i.data), mode = ['Cash', 'UPI', 'Cheque', 'Bank'].includes(b.mode) ? b.mode : 'Cash';
    d.pays = (d.pays || []).concat([{ at: Date.now(), day: dayIST(Date.now()), amount: amt, mode, ref: clip(b.ref, 40), branch, by }]);
    L.sql.exec('UPDATE ff_inv SET paid=?, data=? WHERE id=?', r2(i.paid + amt), JSON.stringify(d), i.id);
    cash(L, co, branch, 'in', 'TBB bill payment', amt, { ref: i.no, by, mode, note: clip(b.ref, 40) });
    log(L, co, by, 'got ₹' + amt + ' on ' + i.no); return j(200, onceDone(L, by, b.ask, { ok: true }));
  }

  /* ---- branch cash book ---- */
  if (p === '/api/ff/cash' && req.method === 'POST') {   // a hand-written income or expense
    const b = await H.jbody(2000), branch = boss ? Number(b.branch) : ctx.branch; if (!branchOf(L, co, branch)) return j(400, { error: 'Pick the branch.' });
    const kind = b.kind === 'in' ? 'in' : 'out', head = clip(b.head, 40), amt = money(b.amount);
    if (!(amt > 0)) return j(400, { error: 'Type the amount.' }); if (head.length < 2) return j(400, { error: 'Pick what it was for.' });
    cash(L, co, branch, kind, head, amt, { by, note: b.note, mode: ['Cash', 'UPI', 'Bank'].includes(b.mode) ? b.mode : 'Cash' });
    return j(200, { ok: true });
  }
  if (p === '/api/ff/cashbook' && req.method === 'GET') {
    const branch = boss ? Number(q('branch')) : ctx.branch, from = isDay(q('from')) ? q('from') : dayIST(Date.now()), to = isDay(q('to')) ? q('to') : from;
    if (!branchOf(L, co, branch)) return j(400, { error: 'Pick the branch.' });
    const before = L.one("SELECT SUM(CASE WHEN kind='in' THEN amount ELSE -amount END) t FROM ff_cash WHERE co=? AND branch=? AND day<? AND mode='Cash'", co, branch, from);
    const rows = L.rows('SELECT * FROM ff_cash WHERE co=? AND branch=? AND day>=? AND day<=? ORDER BY id', co, branch, from, to);
    return j(200, { opening: r2(before && before.t), rows });
  }

  /* ---- reports ---- */
  if (p === '/api/ff/report' && req.method === 'GET') {
    const kind = q('kind'), from = isDay(q('from')) ? q('from') : dayIST(Date.now()), to = isDay(q('to')) ? q('to') : from, br = boss ? Number(q('branch') || 0) : ctx.branch, names = branchNames(L, co);
    if (kind === 'booking') {
      const rows = L.rows('SELECT * FROM ff_lr WHERE co=? AND day>=? AND day<=?' + (br ? ' AND frm=' + br : '') + ' ORDER BY day, id', co, from, to).map(r => lrView(L, r, names));
      return j(200, { rows });
    }
    if (kind === 'delivery') {
      const rows = L.rows("SELECT * FROM ff_lr WHERE co=? AND status='delivered'" + (br ? ' AND dest=' + br : '') + ' ORDER BY id', co).map(r => lrView(L, r, names)).filter(r => r.delivery && r.delivery.day >= from && r.delivery.day <= to);
      return j(200, { rows });
    }
    if (kind === 'stock') {   // goods lying at a branch: booked not loaded, and arrived not delivered
      const rows = L.rows("SELECT * FROM ff_lr WHERE co=? AND (status='booked'" + (br ? ' AND frm=' + br : '') + " OR status='received'" + (br ? ' AND dest=' + br : '') + ') ORDER BY day, id', co).map(r => lrView(L, r, names));
      return j(200, { rows });
    }
    if (kind === 'tbb') {   // TBB outstanding per party: not billed yet + billed and not paid
      const out = {}, tbb = new Set(L.rows('SELECT id FROM ff_party WHERE co=? AND tbb=1', co).map(x => x.id));
      for (const r of L.rows("SELECT * FROM ff_lr WHERE co=? AND pay='TBB' AND status<>'cancelled' AND inv IS NULL", co)) {
        const pid = tbb.has(r.cnor) ? r.cnor : r.cnee, name = pid === r.cnor ? r.cnorName : r.cneeName;
        const o = out[pid] = out[pid] || { party: pid, name, unbilled: 0, lrs: 0, billedDue: 0 }; o.unbilled = r2(o.unbilled + r.total); o.lrs++;
      }
      for (const i of L.rows('SELECT i.party, p.name, SUM(i.total-i.paid) due FROM ff_inv i JOIN ff_party p ON p.id=i.party WHERE i.co=? GROUP BY i.party', co)) { const o = out[i.party] = out[i.party] || { party: i.party, name: i.name, unbilled: 0, lrs: 0, billedDue: 0 }; o.billedDue = r2(i.due); }
      return j(200, { rows: Object.values(out).filter(o => o.unbilled || o.billedDue).sort((a, b) => (b.unbilled + b.billedDue) - (a.unbilled + a.billedDue)) });
    }
    if (kind === 'summary') {   // per branch: booking by type, delivery collections, income, expense
      const rows = L.rows('SELECT id, name FROM ff_branch WHERE co=? ORDER BY name', co).filter(b => !br || b.id === br).map(b => {
        const bk = L.rows("SELECT pay, COUNT(*) n, SUM(total) t, SUM(pkgs) k FROM ff_lr WHERE co=? AND frm=? AND day>=? AND day<=? AND status<>'cancelled' GROUP BY pay", co, b.id, from, to);
        const o = { branch: b.name, lrs: 0, pkgs: 0, PAID: 0, TOPAY: 0, TBB: 0, FOC: 0 }; for (const x of bk) { o.lrs += x.n; o.pkgs += x.k; o[x.pay] = r2(x.t); }
        const cs = L.rows('SELECT kind, SUM(amount) t FROM ff_cash WHERE co=? AND branch=? AND day>=? AND day<=? GROUP BY kind', co, b.id, from, to);
        o.income = r2((cs.find(x => x.kind === 'in') || {}).t); o.expense = r2((cs.find(x => x.kind === 'out') || {}).t); o.net = r2(o.income - o.expense); return o;
      });
      return j(200, { rows });
    }
    return j(400, { error: 'Unknown report.' });
  }
  if (p === '/api/ff/log' && req.method === 'GET') { if (!boss) return j(403, { error: 'Only the owner or a manager can see the log.' }); return j(200, { log: L.rows('SELECT at, by, what FROM ff_log WHERE co=? ORDER BY id DESC LIMIT 300', co) }); }
  return j(404, { error: 'Not found' });
}
