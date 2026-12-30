// Hotel Desk: "Check Out & Re-Check In" (owner, Dec 13 2026). A guest who stays on gets a brand-new reservation (new confirmation number, new folio) in one step.
// One op, two modes:
//   { id, preview: true }  -> what the card shows: the old folio's balance, the rate the guest has, the dates. Changes nothing.
//   { id, nights, damage, damageNote, move }  -> does it, all or nothing:
//     1. `damage` (dollars, optional): a Damages charge on the OLD folio first (so a deposit pays for it).
//     2. the old stay is checked out today. No early-departure fee and no weekly-price correction: the guest is not leaving.
//     3. a new reservation with the same guest details, room and RATE (owner: "keep the same rate the guest had"), checked in at once.
//        The ID photo(s) and signature are copied. The once-per-stay fees (cleaning, pet, security hold) are not charged again. The room is not marked dirty.
//     4. `move` true: whatever is left on the old folio (a credit = deposit, or money owed) moves to the new folio with one line on each folio (code TRF, type ADMIN:
//        not revenue, not a payment; the two lines cancel out). `move` false: a credit stays on the old folio; money owed must be paid first.
//     5. Out of order on the same room (owner, Dec 27 2026): a block that starts today or later and would be in the way of the new stay moves back to
//        start on the new check-out date, the same way it follows a guest whose stay is extended (core.slideBlocks). It is never removed: when the
//        new stay passes the block's end, the block becomes that one day. A block that started before today is still refused (the room IS out of order).
// Any front desk login may do it (owner's choice).
import { addDays, clip, now, err, usd } from './hotel-rules.js';

const COPY = ['first', 'last', 'addr1', 'addr2', 'city', 'state', 'zip', 'country', 'phone', 'email', 'guestId', 'vehicle', 'company', 'bookedBy', 'notes', 'requests', 'market', 'guarantee', 'payType', 'cardType',
  'dob', 'cardLast4', 'vip', 'taxExempt', 'noPost', 'crib', 'rollaway', 'suppressRate', 'late', 'connect', 'pets', 'childAges', 'guestType', 'exemptCert', 'adults', 'children', 'companyId', 'pkg'];
const toCents = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) && n > 0 && n <= 2000000 ? n : 0; };

export function recheck(core, c, me, a) {
  const old = core.getRes(a.id); if (old.status !== 'inhouse') throw err(400, 'This guest is not checked in.');
  if (old.dayUse) throw err(400, 'A day-use stay cannot be re-checked in. Make a new reservation instead.');
  const last = addDays(c.bdate > old.arrive ? c.bdate : addDays(old.arrive, 1), -1), rate = core.nightRate(old, last < old.depart ? last : addDays(old.depart, -1)) ?? old.rate;
  const bal0 = core.balance(old.id), stayed = Math.max(1, Math.round((Date.parse(old.depart) - Date.parse(old.arrive)) / 864e5));
  const dmgCode = (c.codes.find(k => k.code === 'DAMG') || c.codes.find(k => k.type === 'MISC' && /damag/i.test(k.name)) || {}).code || '';
  const ooo = () => core.blocks().filter(b => b.room === old.room && b.start >= c.bdate);   // out-of-order blocks a new stay from today could push back
  if (a.preview) return { ok: true, conf: old.conf, room: old.room, name: (old.last || '') + (old.first ? ', ' + old.first : ''), balance: bal0, rate, arrive: c.bdate, nights: Math.min(30, stayed), canDamage: !!dmgCode,
    blocks: ooo().map(b => ({ start: b.start, end: b.end, reason: b.reason || '' })),
    hasId: !!(old.aiId || (old.pc && old.pc.idPhoto) || old.guestId), signed: !!old.signed };

  const nights = Math.round(Number(a.nights)); if (!(nights >= 1 && nights <= 365)) throw err(400, 'Type how many nights the new stay is (1 to 365).');
  const damage = a.damage === '' || a.damage == null ? 0 : toCents(a.damage); if (!damage && String(a.damage || '').trim() && Number(a.damage) !== 0) throw err(400, 'Check the damage amount.');
  if (damage && !dmgCode) throw err(400, 'This hotel has no "Damages" charge. Post the charge on the folio first, then re-check in.');
  const user = me.username, snap = JSON.stringify(old), conf0 = c.nextConf, line0 = core.one('SELECT COALESCE(MAX(id),0) n FROM lines').n; let nu = null;
  const blk0 = core.blocks().filter(b => b.room === old.room).map(b => ({ id: b.id, start: b.start, end: b.end })), pushed = [];   // as they are now, to put back if anything fails
  try {
    if (damage) core.postCharge(old, c, dmgCode, damage, clip(a.damageNote, 120) || 'Damages (before re-check in)', user);
    const bal = core.balance(old.id), move = !!a.move;
    if (bal > 0 && !move) throw err(412, 'The old folio still owes ' + usd(bal) + '. Take the payment first, or choose to move the balance to the new folio.');
    // 2. old stay out (no fees: the guest stays)
    old.status = 'out'; old.coAt = now(); old.coBy = user; if (old.depart > c.bdate) { old.origDepart = old.depart; old.depart = c.bdate > old.arrive ? c.bdate : addDays(old.arrive, 1); }
    core.putRes(old);
    // 3. the new reservation: same guest, same room, same rate
    const na = { id: 0, arrive: c.bdate, depart: addDays(c.bdate, nights), type: old.type, room: old.room, rate, source: 'Re-check in', _walk: true };
    for (const b of ooo().filter(b => b.start < na.depart)) {   // 5. the out of order follows the guest
      const en = b.end < na.depart ? na.depart : b.end; core.sql.exec('UPDATE blocks SET start=?, end=? WHERE id=?', na.depart, en, b.id); core.touchRoom(c, b.room, b.start, en); pushed.push(b);
    }
    for (const k of COPY) if (old[k] !== undefined && old[k] !== null) na[k] = old[k];
    if (old.companyId && !core.company(old.companyId)) delete na.companyId; if (na.pkg && !c.packages.some(x => x.code === na.pkg)) delete na.pkg;
    nu = core.resSave(na, { ...me, internal: true }, c);
    if (old.memberId) { try { core.linkMember(nu, old.memberId, me, c); } catch (e) { /* the member is gone: the stay goes on without it */ } }
    for (const f of core.rows('SELECT kind, mime, data FROM pcfiles WHERE res=?', old.id)) core.sql.exec('INSERT OR REPLACE INTO pcfiles(res,kind,mime,data,at) VALUES(?,?,?,?,?)', nu.id, f.kind, f.mime, f.data, now());
    if (old.aiId) nu.aiId = true; if (old.pc) nu.pc = { ...old.pc }; if (old.signed) nu.signed = true;
    if (old.secHold) nu.secHold = old.secHold; nu.cleaningPosted = true; if (old.petPosted || old.pets > 0) nu.petPosted = true;
    nu.status = 'inhouse'; nu.ciAt = now(); nu.ciBy = user; nu.recheckFrom = old.conf;
    nu.history.push({ at: now(), by: user, what: 'Re-check in: continued from ' + old.conf + ', checked in to ' + nu.room + ' at the same rate ' + usd(rate) });
    if (pushed.length) { const what = 'Out of order on room ' + nu.room + ' moved to start ' + nu.depart + ' (re-check in)'; nu.history.push({ at: now(), by: 'system', what }); core.log('system', what + ', ' + nu.last); core.note('changes', 'Room ' + nu.room, 'res:' + nu.id, what); }
    // 4. the balance
    if (bal !== 0 && move) {
      if (!c.codes.some(k => k.code === 'TRF')) { c.codes.push({ code: 'TRF', name: 'Folio Transfer', type: 'ADMIN', tax: [] }); core.setKv('config', c); }
      const what = bal < 0 ? 'Deposit / credit' : 'Balance owed';
      core.addLine(old.id, c, 'TRF', -bal, what + ' moved to folio ' + nu.conf, user);
      core.addLine(nu.id, c, 'TRF', bal, what + ' moved from folio ' + old.conf, user);
      nu.history.push({ at: now(), by: user, what: what + ' of ' + usd(Math.abs(bal)) + ' moved from folio ' + old.conf });
    }
    const left = core.balance(old.id); old.recheckTo = nu.conf;
    old.history.push({ at: now(), by: user, what: 'Checked out and re-checked in as ' + nu.conf + (damage ? ', damages ' + usd(damage) : '') + (bal !== 0 && move ? ', ' + usd(Math.abs(bal)) + (bal < 0 ? ' credit' : ' owed') + ' moved to the new folio' : '') + ', balance ' + (left / 100).toFixed(2) });
    old.history = old.history.slice(-60);
    core.rwEarn(old, me, c); core.putRes(old); core.putRes(nu);
    core.log(user, 're-check in ' + old.conf + ' -> ' + nu.conf + ' room ' + nu.room);
    return { ok: true, id: nu.id, conf: nu.conf, oldConf: old.conf, moved: bal !== 0 && move ? bal : 0, oldBalance: left, newBalance: core.balance(nu.id), blockMoved: pushed.length ? nu.depart : '' };
  } catch (e) {   // nothing is left half done
    core.sql.exec('DELETE FROM lines WHERE id>?', line0);
    if (nu && nu.id) { core.sql.exec('DELETE FROM res WHERE id=?', nu.id); core.sql.exec('DELETE FROM pcfiles WHERE res=?', nu.id); }
    const cc = core.kv('config', null); if (cc) { cc.nextConf = conf0; core.setKv('config', cc); } c.nextConf = conf0;
    core.putRes(JSON.parse(snap));
    for (const b of blk0) { const cur = core.one('SELECT start, end FROM blocks WHERE id=?', b.id); if (cur && (cur.start !== b.start || cur.end !== b.end)) { core.sql.exec('UPDATE blocks SET start=?, end=? WHERE id=?', b.start, b.end, b.id); core.touchRoom(c, old.room, b.start < cur.start ? b.start : cur.start, b.end > cur.end ? b.end : cur.end); } }
    throw e;
  }
}
