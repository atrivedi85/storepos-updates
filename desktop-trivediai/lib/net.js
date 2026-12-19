'use strict';
// Talks to the TrivediAI server with the same sign-in as the chat on the left (same Electron session).
function makeNet(ses, kind) {
  const BASE = 'https://trivedipos.com/api/tai/' + (kind || 'agent');
  async function call(method, url, body, signal) {
    let res;
    try {
      res = await ses.fetch(url, { method, signal, credentials: 'include', headers: Object.assign({ 'x-ld': '1' }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    } catch (e) { if (signal && signal.aborted) throw e; const err = new Error('Could not reach TrivediAI. Check the internet.'); throw err; }
    let data = null; try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) {
      const err = new Error(res.status === 401 ? 'You are signed out. Sign in on the left, then try again.' : (data && data.error) || 'TrivediAI answered with an error (' + res.status + ').');
      err.fatal = true; throw err;
    }
    return data || {};
  }
  return {
    async step(body, signal) { const r = await call('POST', BASE + '/step', body, signal); if (!r.id) { const e = new Error('The server did not accept the task.'); e.fatal = true; throw e; } return r.id; },
    read(id, signal) { return call('GET', BASE + '/read?id=' + encodeURIComponent(id), null, signal); },
  };
}
module.exports = { makeNet };
