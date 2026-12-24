// The made-up hotel the chat tests talk about (chatmore.test.mjs): rooms from the 55-room starter, invented guests, nothing real.
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs';
export async function makeHotel(repo, opt) {
  const site = await makeSite(repo, opt); const { addDays } = site;
  const MORE = await import(path.join(repo, 'cloud/src/hotel-actmore.js'));
  const ACT = await import(path.join(repo, 'cloud/src/hotel-act.js'));
  const H = { site, addDays, MORE, cookie: '' };
  const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
  H.call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? H.cookie, owner: !!opt.owner, ip: opt.ip }); if (r.cookie) { r.token = tokOf(r); if (!opt.keep) H.cookie = r.token; } return r; };
  H.ok = async (p, body, opt) => { const r = await H.call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json).slice(0, 400)); return r; };
  H.op = (name, a, opt) => H.call('POST', '/op', { op: name, a }, opt);
  H.okOp = async (name, a, opt) => { const r = await H.op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
  const link = l => /[?&]t=([a-f0-9]{64})/.exec(l)[1];
  H.master = null;
  await H.ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); H.master = (await H.call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await H.ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: H.master });
  let r = await H.ok('/master/hotelSave', { name: 'Birch Inn', ownerName: 'Bea Owner', ownerEmail: 'bea@birch.example', template: 'ky55' }, { cookie: H.master }); H.hotel = r.json.id;
  H.owner = (await H.ok('/auth/reset', { token: link(r.json.link || [...site.mails].reverse().find(m => m.to === 'bea@birch.example' && /[?&]t=/.test(m.text)).text), password: 'beaowner12345' }, { keep: true })).token; H.cookie = H.owner;
  const mk = async (email, name, role) => { const x = await H.ok('/account/userSave', { email, name, role }, { cookie: H.owner }); return (await H.ok('/auth/reset', { token: link(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  H.gm = await mk('gm@birch.example', 'Gus GM', 'manager'); H.desk = await mk('desk@birch.example', 'Dot Desk', 'desk'); H.night = await mk('night@birch.example', 'Nan Night', 'night'); H.hk = await mk('maid@birch.example', 'Mo Maid', 'hk');
  H.core = () => site.coreOf(H.hotel);
  H.me = (role = 'owner') => ({ username: { owner: 'bea@birch.example', manager: 'gm@birch.example', desk: 'desk@birch.example', night: 'night@birch.example', hk: 'maid@birch.example' }[role], name: role, role, master: false, email: '' });
  H.state = async () => (await H.call('GET', '/state', null, { cookie: H.owner })).json;
  H.D = (await H.state()).config.bdate;
  H.res = id => H.core().getRes(id);
  H.find = last => H.core().rows('SELECT data FROM res ORDER BY id DESC').map(x => JSON.parse(x.data)).find(x => x.last === last);
  H.add = async (last, first, o = {}) => (await H.okOp('resSave', { last, first, arrive: o.arrive || H.D, depart: o.depart || addDays(o.arrive || H.D, 2), type: o.type || 'NK', ...(o.room ? { room: o.room } : {}), ...(o.rate ? { rate: o.rate } : {}) }, { cookie: H.owner })).id;
  // the chat, asked directly (no rate limit): the same function the two routes call
  H.ask = (q, ctx, role) => {   // the same order of steps as hotel-assist.js run(): the new orders first, then the older ones; a question is never an older order
    const core = H.core(), c = core.cfg(), me = H.me(role || 'owner'), o = H.MORE.handle(core, c, me, q, ctx || {}); if (o) return o;
    if (/^\s*(who|which|what|whats|is|are|was|were|how|does|did|do|when|where|show|list|find|any|has|have|had|why|should|if)\b/i.test(q) || /\?\s*$/.test(q)) return null;
    const need = ctx && ctx.need ? ACT.fromAi(ctx.need, c) : null, px = ACT.parseLocal(q, c) || (need && ACT.fill(q, need, c)); if (!px) return null;
    const out = H.MORE.actCard(core, c, me, px); return px.action === 'check_in' && !px.room && out.problem ? null : out;
  };
  // press Confirm on a card: exactly what the screen does (card.op + card.args, or card.ops one after the other)
  H.confirm = async (card, cookie) => { const list = card.ops || (card.op ? [[card.op, card.args]] : []); let out; for (const [i, [o, a0]] of list.entries()) { const a = card.seen && card.seen[i] ? { ...a0, chatSeen: card.seen[i] } : a0; let x = await H.op(o, a, { cookie: cookie || H.owner }); if (x.status === 412) x = await H.op(o, { ...a, dirtyOk: true }, { cookie: cookie || H.owner }); assert.equal(x.status, 200, o + ' ' + JSON.stringify(a).slice(0, 300) + ' -> ' + JSON.stringify(x.json).slice(0, 300)); out = x.json; } return out; };
  return H;
}
// the guests every sentence can name
export async function seed(H) {
  const { D, addDays } = H;
  H.ids = {};
  const inh = async (k, last, first, room, o = {}) => { H.ids[k] = await H.add(last, first, { room, type: H.core().cfg().rooms.find(x => x.no === room).type, ...o }); await H.okOp('checkIn', { id: H.ids[k], room, dirtyOk: true }, { cookie: H.owner }); };
  const rooms = H.core().cfg().rooms; const of = t => rooms.filter(x => x.type === t).map(x => x.no);
  H.K = of('NK'); H.Q = of('NQQ').length ? of('NQQ') : rooms.filter(x => x.type !== 'NK').map(x => x.no);
  await inh('smith', 'Smith', 'John', H.K[0]);
  await inh('jones', 'Jones', 'Mary', H.K[1]);
  await inh('patel', 'Patel', 'Ravi', H.K[2], { depart: addDays(D, 1) });
  H.ids.garcia = await H.add('Garcia', 'Ana', { depart: addDays(D, 3) });
  H.ids.lee = await H.add('Lee', 'Kim', { arrive: addDays(D, 2) });
  H.ids.brown1 = await H.add('Brown', 'Bob');
  H.ids.brown2 = await H.add('Brown', 'Betty', { arrive: addDays(D, 1) });
}
