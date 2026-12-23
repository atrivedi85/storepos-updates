'use strict';

/**
 * A stand-in for the device part of the website (trivedipos.com/api/rest/device) for tests. It
 * follows the contract: start, poll (the token is handed over once), heartbeat, totals, unlink.
 * `approve()` is the person pressing Connect on the web page. `next` scripts the next answers:
 *   { raw: { status, body, type } }  exactly this answer
 *   { drop: true }                   the connection is cut without an answer
 */
const http = require('node:http');
const { createHash, randomBytes } = require('node:crypto');

const hash = (value) => createHash('sha256').update(value).digest('hex');

async function startMockTrivediAccount() {
  const place = { id: 'a1b2c3d4e5f6a7b8c9d0', name: 'Sample Diner' };
  const account = { name: 'Sample Owner', email: 'owner@example.com' };
  const state = {
    /** Every request: { route, body, token }. */
    requests: [],
    next: [],
    links: new Map(),
    /** Hash of the one valid token, or null when no PC is linked. */
    linked: null,
    placeStatus: 'active',
    linkUrl: null,
  };
  const send = (res, status, body, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const route = String(req.url).replace('/api/rest/device/', '');
      const token = req.headers['x-rest-device'] ?? null;
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      state.requests.push({ route, body, token, cookie: req.headers.cookie ?? null });
      const scripted = state.next.shift();
      if (scripted?.drop) return req.socket.destroy();
      if (scripted?.raw) {
        return send(res, scripted.raw.status, scripted.raw.body ?? '', scripted.raw.type);
      }
      if (route === 'start') {
        const poll = randomBytes(32).toString('hex');
        const code = randomBytes(4)
          .toString('hex')
          .toUpperCase()
          .replace(/^(.{4})/, '$1-');
        state.links.set(hash(poll), { code, status: 'waiting' });
        return send(res, 200, {
          code,
          poll,
          url: state.linkUrl ?? `${mock.origin}/restaurant/link?c=${code}`,
          exp: Date.now() + 900_000,
        });
      }
      if (route === 'poll') {
        const link = state.links.get(hash(String(body.poll)));
        if (!link || link.status === 'expired') return send(res, 200, { status: 'expired' });
        if (link.status === 'waiting') return send(res, 200, { status: 'waiting' });
        state.links.delete(hash(String(body.poll)));
        const fresh = randomBytes(32).toString('hex');
        state.linked = hash(fresh);
        return send(res, 200, { status: 'linked', token: fresh, place, account });
      }
      if (!token || hash(String(token)) !== state.linked) {
        return send(res, 401, { error: 'This PC is not connected.', code: 'unlinked' });
      }
      if (route === 'heartbeat') {
        return send(res, 200, { status: state.placeStatus, place, now: Date.now() });
      }
      if (route === 'totals') return send(res, 200, { ok: true });
      if (route === 'unlink') {
        state.linked = null;
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const setAll = (status) => state.links.forEach((link) => (link.status = status));
  const mock = {
    origin: `http://127.0.0.1:${server.address().port}`,
    state,
    place,
    account,
    approve: () => setAll('approved'),
    expire: () => setAll('expired'),
    count: (route) => state.requests.filter((request) => request.route === route).length,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
  return mock;
}

module.exports = { startMockTrivediAccount };

if (require.main === module) {
  // For looking at the screens by hand: prints its address and says yes to every code at once
  // when a line is typed.
  void startMockTrivediAccount().then((mock) => {
    console.log(mock.origin);
    process.stdin.on('data', () => mock.approve());
  });
}
