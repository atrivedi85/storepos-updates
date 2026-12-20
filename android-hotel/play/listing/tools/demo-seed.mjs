// Fills a brand-new "Demo Inn" on the LOCAL test server with made-up guests so the store pictures look like a real, busy hotel.
// Used by make-shots.mjs. Touches only the local test server (never a real hotel). All names and phone numbers are invented ((555) 010-xxxx).
import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); export const { chromium } = require('playwright');

export async function createDemoHotel(b, base) {
  const mctx = await b.newContext({ viewport: { width: 1400, height: 900 } }), m = await mctx.newPage(); m.on('dialog', d => d.accept(''));
  await m.goto(base); await m.fill('#ln', 'Arpit'); await m.fill('#lu', 'seller@example.com'); await m.fill('#lp', 'masterpassword1'); await m.click('button[type=submit]'); await m.waitForSelector('[data-act=mHotelNew]');
  await m.click('[data-act=mMail]'); await m.fill('#mm_user', 'sender@example.com'); await m.fill('#mm_pass', 'app pass word'); await m.click('[data-act=mMailSave]'); await m.waitForSelector('#toast:has-text("Saved")');
  await m.click('[data-act=mHotelNew]'); await m.fill('#mh_name', 'Demo Inn'); await m.fill('#mh_ownerName', 'Olive Owner'); await m.fill('#mh_ownerEmail', 'olive@demo.com'); await m.selectOption('#mh_template', 'ky55'); await m.click('[data-act=mHotelSave]'); await m.waitForSelector('#linkTxt');
  const link = (await m.inputValue('#linkTxt')).replace(/^https?:\/\/[^/]+\/hotel\//, base); await mctx.close(); return link;
}
export async function ownerSignup(p, link) {
  await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', 'ownerpassword1'); await p.fill('#lp2', 'ownerpassword1'); await p.click('button[type=submit]'); await p.waitForSelector('#rcCode');
  await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('.phgrid, [data-nav=tape], [data-nav=home]');
}
// Runs inside the Hotel Desk page (uses its own op / B / addDays / S helpers).
export async function seedBusyHotel(p) {
  return p.evaluate(async () => {
    const G = [['Abernathy', 'Kim'], ['Bellweather', 'Jonas'], ['Castellano', 'Joe'], ['Dunmore', 'Ellis'], ['Everhart', 'Nora'], ['Fairbanks', 'Theo'], ['Galloway', 'Mina'], ['Hargrove', 'Luca'], ['Ingram', 'Faye'], ['Jessamine', 'Cole'],
      ['Kettering', 'Ada'], ['Lindqvist', 'Rowan'], ['Marlowe', 'Dana'], ['Nightingale', 'Owen'], ['Okonkwo', 'Sam'], ['Pemberton', 'Iris'], ['Quillfeather', 'Hugo'], ['Rosenthal', 'June'], ['Sandoval', 'Mateo'], ['Thistlewood', 'Pearl'],
      ['Underhill', 'Gus'], ['Vandermeer', 'Tess'], ['Whitfield', 'Priya'], ['Yarrow', 'Basil'], ['Zimmerman', 'Leah'], ['Ashgrove', 'Milo'], ['Brightwater', 'Cleo'], ['Calloway', 'Reid'], ['Dellinger', 'Wren'], ['Eastwood', 'Arlo'],
      ['Fenwick', 'Hazel'], ['Greaves', 'Noel'], ['Holloway', 'Skye'], ['Ironwood', 'Beck'], ['Juniper', 'Lola'], ['Kingsley', 'Dev'], ['Larkspur', 'Maeve'], ['Moorefield', 'Ravi'], ['Northcott', 'Elsa'], ['Oakhurst', 'Finn']];
    let gi = 0; const nm = () => G[gi++ % G.length], ph = i => '(555) 010-' + String(100 + i).padStart(4, '0');
    const src = ['Phone', 'Walk-In', 'Booking.com', 'Expedia', 'Website'];
    const mk = async (arriveOff, nights, type, i) => { const [last, first] = nm();
      for (const t of [type, 'NK', 'NQQ', 'NK1', 'SNK']) { try { return await mk1(arriveOff, nights, t, i, last, first); } catch (e) { if (!/left for those dates/.test(String(e.message))) throw e; } } return 0; };
    const mk1 = async (arriveOff, nights, type, i, last, first) => {
      return (await op('resSave', { last, first, type, arrive: addDays(B(), arriveOff), depart: addDays(B(), arriveOff + nights), adults: type.includes('QQ') ? 2 : 1 + (i % 2), children: type.includes('QQ') && i % 3 === 0 ? 1 : 0, phone: ph(i), email: first.toLowerCase() + '.' + last.toLowerCase() + '@example.com',
        source: src[i % 5], guarantee: 'Credit card', payType: 'CC', cardType: ['VISA', 'MC', 'AMEX'][i % 3], cardLast4: '4242' })).id; };
    const types = ['NK', 'NQQ', 'NK', 'NQQ', 'NK', 'NQQ', 'NK1', 'NQQ'];   // the room types with many rooms
    const pick = i => types[i % types.length];
    const used = new Set(); const free = (type, id) => { const r = S.res.find(x => x.id === id); return S.config.rooms.find(x => x.type === r.type && roomFree(x.no, r.arrive, r.depart) && !inRoom(x.no) && !used.has(x.no)); };
    // Day 1 (today before the audit): 30 stays arrive and are checked in; nights 1 to 5.
    const day1 = []; for (let i = 0; i < 30; i++) day1.push(await mk(0, 1 + (i % 5), pick(i), i));
    await refresh();
    for (const id of day1.filter(Boolean)) { const rm = free(null, id); if (!rm) continue; await op('checkIn', { id, room: rm.no }); used.add(rm.no); }
    await refresh(); used.clear();
    // payments on the stays (card for most, cash for a few)
    for (const [k, id] of day1.entries()) { const r = S.res.find(x => x.id === id); if (r && r.status === 'inhouse' && k % 3 === 0) await op('post', { res: id, kind: 'charge', code: 'PET', amount: 2000, comment: 'Pet fee' }); }
    await op('nightAudit', { date: B() }); await refresh();
    // each guest pays exactly what the folio shows after the audit, so the balance is zero (later nights are still to come)
    for (const [k, id] of day1.entries()) { const r = S.res.find(x => x.id === id); if (!r || r.status !== 'inhouse' || !(S.bal[id] > 0)) continue;
      await op('post', { res: id, kind: 'payment', code: k % 6 === 0 ? 'CA' : ['VI', 'MC', 'AX'][k % 3], amount: S.bal[id], comment: 'Payment' }); }
    await refresh();
    // Day 2 (today): arrivals not yet in, a few already checked in, future bookings.
    const arrivals = []; for (let i = 0; i < 9; i++) arrivals.push(await mk(0, 1 + (i % 4), pick(i + 3), 40 + i));
    const ntypes = S.config.types.map(t => t.code);
    for (let i = 0; i < 3; i++) arrivals.push(await mk(0, 2, 'SNK', 60 + i));
    const future = []; for (let d = 1; d <= 7; d++) for (let i = 0; i < 2 + (d % 3); i++) future.push(await mk(d, 1 + ((d + i) % 4), pick(d + i), 70 + d * 4 + i));
    await refresh();
    for (const id of arrivals.filter(Boolean).slice(0, 3)) { const rm = free(null, id); if (rm) { await op('checkIn', { id, room: rm.no }); used.add(rm.no); } }
    await refresh();
    // room conditions: about a third dirty (needs cleaning), the rest clean
    const all = S.config.rooms.map(r => r.no);
    await op('roomCond', { rooms: all.filter((_, i) => i % 3 === 0), cond: 'D' });
    await op('roomCond', { rooms: all.filter((_, i) => i % 3 !== 0), cond: 'C' });
    // special rates by date (made-up seasons) for the Rates by Date screen
    await op('configSave', { config: { rateRules: [
      { name: 'Weekend', from: '2026-12-01', to: '2027-03-31', days: [5, 6], type: 'NK', rate: 9500 },
      { name: 'Weekend', from: '2026-12-01', to: '2027-03-31', days: [5, 6], type: 'NQQ', rate: 10000 },
      { name: 'Holiday week', from: '2026-12-24', to: '2027-01-02', days: [], type: '*', rate: 11500 },
      { name: 'Winter weekdays', from: '2027-01-05', to: '2027-02-26', days: [0, 1, 2, 3, 4], type: '*', rate: 7200 },
      { name: 'Spring special', from: '2027-03-01', to: '2027-03-31', days: [], type: 'SNK', rate: 9900 }] } });
    await refresh();
    return { today: B(), inhouse: S.res.filter(r => r.status === 'inhouse').length, rooms: S.config.rooms.length };
  });
}
