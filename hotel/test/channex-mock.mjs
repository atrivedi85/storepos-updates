// A stand-in for Channex (staging.channex.io/api/v1) for the tests: no network. It keeps what it was told (properties, room types, rate plans, availability, restrictions),
// enforces what the real one enforces that matters here (the API key, no past dates, 10 availability/restriction requests a minute per property, pages of 10, and MASKED guest details
// after a booking revision was acknowledged) and keeps a list of every call. Every name and number in it is made up.
export function makeMock(key = 'chx_test_key') {
  const M = { key, base: 'https://staging.channex.io/api/v1', calls: [], props: new Map(), rts: new Map(), rps: new Map(), avail: new Map(), restr: new Map(), revs: [], hooks: [], threads: new Map(), msgs: new Map(), sent: [], times: new Map(), clock: () => Date.now(), failNext: null, n: 0 };
  const id = () => '00000000-0000-4000-8000-' + String(++M.n).padStart(12, '0');
  const J = (status, body, headers) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...(headers || {}) } });
  M.minDate = ''; M.today = () => M.minDate || new Date(M.clock()).toISOString().slice(0, 10);   // tests set minDate to the hotel's business date: older dates are refused
  M.reqs = (path, method = 'POST') => M.calls.filter(c => c.path.split('?')[0] === path && c.method === method);
  M.reset = () => { M.calls.length = 0; };
  // a booking revision as Channex would give it (fully filled in; the mock masks it after the ack)
  M.addRevision = o => {
    const rid = 'rev-' + (++M.n), bid = o.bookingId || 'bk-' + M.n, rt = o.roomTypeId, nts = Math.round((Date.parse(o.depart) - Date.parse(o.arrive)) / 864e5), days = {}; const each = o.each || 9000;
    for (let i = 0; i < nts; i++) days[new Date(Date.parse(o.arrive) + i * 864e5).toISOString().slice(0, 10)] = (each / 100).toFixed(2);
    const a = { booking_id: bid, status: o.status || 'new', property_id: o.propertyId, ota_name: o.ota || 'Booking.com', ota_reservation_code: o.code || '4' + M.n + '55', arrival_date: o.arrive, departure_date: o.depart, amount: ((each * nts) / 100).toFixed(2), currency: 'USD', payment_collect: o.payment || 'ota',
      customer: { name: o.first || 'Tess', surname: o.last || 'Testington', mail: o.mail || 'tess.t@example.com', phone: o.phone || '+15025550123', country: 'US', address: '1 Test Way', city: 'Testville', zip: '40000' }, notes: o.notes || 'Late arrival please',
      rooms: [{ room_type_id: rt, rate_plan_id: o.ratePlanId || '', checkin_date: o.arrive, checkout_date: o.depart, amount: ((each * nts) / 100).toFixed(2), occupancy: { adults: o.adults || 2, children: o.children || 0, infants: 0 }, days, guests: [{ name: o.first || 'Tess', surname: o.last || 'Testington' }] }],
      guarantee: o.card === false ? null : { card_number: '4111111111111111', card_type: 'VI', cardholder_name: 'TESS TESTINGTON', cvv: '737', expiration_date: '12/2030', is_virtual: true }, ota_commission: o.commission || '10.00', inserted_at: o.insertedAt || new Date(M.clock()).toISOString().replace('T', ' ').slice(0, 19) };
    const rev = { id: rid, type: 'booking_revision', attributes: a, acked: false, failBooking: !!o.fail }; M.revs.push(rev); return rev;
  };
  const mask = r => { const a = JSON.parse(JSON.stringify(r.attributes)); if (r.acked) { a.customer = { ...a.customer, mail: '***', phone: '***', address: '***', city: '***', zip: '***' }; a.notes = '***'; if (a.guarantee) a.guarantee.card_number = '***'; } return { id: r.id, type: r.type, attributes: a }; };
  const page = (list, q) => { const lim = Math.min(100, Number(q.get('pagination[limit]')) || 10), p = Number(q.get('pagination[page]')) || 1; return { data: list.slice((p - 1) * lim, p * lim), meta: { total: list.length, limit: lim, page: p } }; };
  M.fetch = async (url, init = {}) => {
    const u = new URL(url), path = u.pathname.replace(/^\/api\/v1/, ''), method = init.method || 'GET', q = u.searchParams, body = init.body ? JSON.parse(init.body) : null, hdr = init.headers || {};
    M.calls.push({ method, path: path + u.search, body, at: M.clock() });
    if (hdr['user-api-key'] !== M.key) return J(401, { errors: { code: 'unauthorized', title: 'Unauthorized' } });
    if (M.failNext && M.failNext.test(method + ' ' + path)) { const f = M.failNext; M.failNext = null; return J(f.status || 500, { errors: { code: 'boom', title: f.title || 'Server error', details: f.details } }); }
    let m;
    if (path === '/properties' && method === 'POST') { const i = id(); M.props.set(i, { id: i, attributes: { ...body.property, id: i } }); return J(201, { data: { id: i, attributes: { ...body.property } } }); }
    if ((m = /^\/properties\/([^/]+)$/.exec(path)) && method === 'PUT') { const p = M.props.get(m[1]); if (!p) return J(404, { errors: { code: 'not_found', title: 'Not found' } }); Object.assign(p.attributes, body.property); return J(200, { data: { id: p.id, attributes: p.attributes } }); }
    if (path === '/room_types' && method === 'POST') { const i = id(); M.rts.set(i, { id: i, attributes: { ...body.room_type } }); return J(201, { data: { id: i, attributes: body.room_type } }); }
    if ((m = /^\/room_types\/([^/]+)$/.exec(path)) && method === 'PUT') { const r = M.rts.get(m[1]); if (!r) return J(404, { errors: { code: 'not_found', title: 'Not found' } }); Object.assign(r.attributes, body.room_type); return J(200, { data: { id: r.id, attributes: r.attributes } }); }
    if (path === '/rate_plans' && method === 'POST') { const i = id(); M.rps.set(i, { id: i, attributes: { ...body.rate_plan } }); return J(201, { data: { id: i, attributes: body.rate_plan } }); }
    if ((m = /^\/rate_plans\/([^/]+)$/.exec(path)) && method === 'PUT') { const r = M.rps.get(m[1]); if (!r) return J(404, { errors: { code: 'not_found', title: 'Not found' } }); Object.assign(r.attributes, body.rate_plan); return J(200, { data: { id: r.id, attributes: r.attributes } }); }
    if ((path === '/availability' || path === '/restrictions') && method === 'POST') {
      const pid = body.values[0] && body.values[0].property_id, now = M.clock(), t = (M.times.get(pid) || []).filter(x => now - x < 60000);
      if (t.length >= 10) return J(429, { errors: { code: 'http_too_many_requests', title: 'Too many requests' }, retry_after: 45, property_id: pid }, { 'retry-after': '45' });
      t.push(now); M.times.set(pid, t); const warnings = [];
      for (const v of body.values) {
        const from = v.date || v.date_from, to = v.date || v.date_to; if (from < M.today()) { warnings.push({ ...v, warning: { date: ['is in the past'] } }); continue; }
        for (let d = from; d <= to; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) {
          if (path === '/availability') M.avail.set(v.room_type_id + '|' + d, v.availability);
          else { const k = v.rate_plan_id + '|' + d, o = M.restr.get(k) || {}; for (const f of ['rate', 'min_stay_arrival', 'max_stay', 'closed_to_arrival', 'closed_to_departure', 'stop_sell']) if (f in v) o[f] = v[f]; M.restr.set(k, o); }
        }
      }
      return J(200, { data: warnings.length ? [] : [{ id: id(), type: 'task' }], meta: warnings.length ? { warnings } : { message: 'Success' } });
    }
    if (path === '/booking_revisions/feed') { const r = page(M.revs.filter(x => !x.acked && !x.dropped), q); return J(200, { data: r.data.map(mask), meta: r.meta }); }
    if ((m = /^\/booking_revisions\/([^/]+)\/ack$/.exec(path)) && method === 'POST') { const r = M.revs.find(x => x.id === m[1]); if (!r) return J(404, { errors: { code: 'not_found', title: 'Not found' } }); r.acked = true; return J(200, { data: { id: r.id } }); }
    if ((m = /^\/booking_revisions\/([^/]+)$/.exec(path)) && method === 'GET') { const r = M.revs.find(x => x.id === m[1]); return r ? J(200, { data: mask(r) }) : J(404, { errors: { code: 'not_found', title: 'Not found' } }); }
    if (path === '/bookings' && method === 'GET') {
      const since = q.get('filter[inserted_at][gte]') || '', pid = q.get('filter[property_id]'), last = new Map(); for (const r of M.revs) last.set(r.attributes.booking_id, r);
      const list = [...last.values()].filter(r => (!pid || r.attributes.property_id === pid) && (!since || r.attributes.inserted_at >= since)).reverse().map(r => { const x = mask(r); return { id: r.attributes.booking_id, type: 'booking', attributes: { ...x.attributes, revision_id: r.id } }; });
      const r = page(list, q); return J(200, { data: r.data, meta: r.meta });
    }
    if (path === '/webhooks' && method === 'GET') return J(200, { data: M.hooks.map(h => ({ id: h.id, type: 'webhook', attributes: h })), meta: { total: M.hooks.length } });
    if (path === '/webhooks' && method === 'POST') { const h = { id: id(), ...body.webhook }; M.hooks.push(h); return J(201, { data: { id: h.id, attributes: h } }); }
    if ((m = /^\/webhooks\/([^/]+)$/.exec(path)) && method === 'PUT') { const h = M.hooks.find(x => x.id === m[1]); Object.assign(h, body.webhook); return J(200, { data: { id: h.id, attributes: h } }); }
    if (path === '/message_threads' && method === 'GET') { const list = [...M.threads.values()]; const r = page(list, q); return J(200, { data: r.data, meta: r.meta }); }
    if ((m = /^\/message_threads\/([^/]+)\/messages$/.exec(path))) {
      if (method === 'GET') { const r = page((M.msgs.get(m[1]) || []).slice().reverse(), q); return J(200, { data: r.data, meta: r.meta }); }
      if (M.sendFail) return J(422, { errors: { code: 'not_supported', title: 'Not supported by this site' } });
      const mm = { id: 'm-' + (++M.n), type: 'message', attributes: { message: body.message.message, sender: 'property', inserted_at: new Date(M.clock()).toISOString(), attachments: [] } }; (M.msgs.get(m[1]) || M.msgs.set(m[1], []).get(m[1])).push(mm); M.sent.push({ thread: m[1], text: body.message.message }); return J(201, { data: mm });
    }
    if ((m = /^\/message_threads\/([^/]+)$/.exec(path)) && method === 'GET') { const t = M.threads.get(m[1]); return t ? J(200, { data: t }) : J(404, { errors: { code: 'resource_not_found', title: 'Not found' } }); }
    return J(404, { errors: { code: 'not_found', title: 'No such call in the mock: ' + method + ' ' + path } });
  };
  M.addThread = (o) => { const t = { id: o.id || 'th-' + (++M.n), type: 'message_thread', attributes: { title: o.title || 'Guest', provider: o.provider || 'BookingCom', is_closed: false, message_count: 0, last_message_received_at: o.last || new Date(M.clock()).toISOString() }, relationships: { booking: { data: o.booking ? { id: o.booking, type: 'booking' } : null } } }; M.threads.set(t.id, t); return t; };
  return M;
}
