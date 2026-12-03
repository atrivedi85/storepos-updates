// Local test server: the real Hotel Desk rules on node's SQLite, plus the screens. E-mails are not sent: GET /_mails lists them.
//   OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8791
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = process.argv[2], port = +process.argv[3] || 8791, site = await makeSite(repo);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
// A stand-in AI PC for AI Check-in (made-up ID fields, no real guest). The words OFFLINE in the instruction act as "the AI PC is off".
site.ai = async (kind, b) => {
  if (kind === 'vision') return { title: 'Sample Driver License', summary: '', review: '', fields: [{ label: 'Last Name', value: 'SAMPLEFIELD' }, { label: 'First Name', value: 'ALEXA' }, { label: 'Address', value: '100 TEST STREET, EXAMPLEVILLE, KY 40000' }, { label: 'DOB', value: '01/02/1990' }, { label: 'DLN', value: 'T123-456-789' }, { label: 'Exp', value: '12/31/2029' }] };
  if (/A hotel employee asked/.test(b.question)) {   // Ask Hotel Desk: the stand-in picks a lookup from the words
    const today = (/TODAY: (\d{4}-\d{2}-\d{2})/.exec(b.context) || [])[1] || '';
    if (/OFFLINE/.test(b.question)) { const e = new Error('off'); e.off = true; throw e; }
    if (/dirty|housekeep/i.test(b.question)) return { answer: JSON.stringify({ tool: 'housekeeping', params: { kind: 'dirty' } }) };
    if (/report|flash/i.test(b.question)) return { answer: JSON.stringify({ tool: 'run_report', params: { report: 'flash', from: today } }) };
    if (/numbers|sold/i.test(b.question)) return { answer: JSON.stringify({ tool: 'hotel_numbers', params: { from: today, to: today } }) };
    if (/arriv/i.test(b.question)) return { answer: JSON.stringify({ tool: 'day_list', params: { kind: 'arrivals', date: today } }) };
    return { answer: JSON.stringify({ tool: 'nothing_like_this' }) };
  }
  if (/OFFLINE/.test(b.question)) { const e = new Error('off'); e.off = true; throw e; }
  return { answer: JSON.stringify({ roomType: 'NK', nights: 7, adults: 2, children: 0 }) };
};
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/_mails') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(site.mails)); }
  if (u.pathname.startsWith('/hotel/book/') || u.pathname.startsWith('/hotel/ical/')) {   // the public booking page and calendar links
    let t = ''; for await (const c of req) t += c; const r = await site.pub(u.pathname + u.search, { method: req.method, body: t ? JSON.parse(t) : null, ip: req.socket.remoteAddress });
    if (r.html) { res.writeHead(r.status, r.headers); return res.end(r.html); } if (r.raw) { res.writeHead(r.status, { 'Content-Type': r.raw.type }); return res.end(r.raw.bytes || r.raw.body); }
    res.writeHead(r.status, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(r.json));
  }
  if (u.pathname.startsWith('/hotel/api/')) {
    let t = ''; for await (const c of req) t += c;
    const r = await site.handle({ method: req.method, path: u.pathname.replace('/hotel/api', ''), query: Object.fromEntries(u.searchParams), body: t ? JSON.parse(t) : null, cookie: req.headers.cookie || '', owner: process.env.OWNER === '1' });
    const h = { 'Content-Type': 'application/json' }; if (r.cookie) h['Set-Cookie'] = r.cookie; res.writeHead(r.status, h); return res.end(JSON.stringify(r.json));
  }
  let f = u.pathname.replace(/^\/hotel\/?/, '') || 'index.html'; f = path.join(repo, 'hotel/app', path.normalize(f));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('no'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); res.end(fs.readFileSync(f));
}).listen(port, () => console.log('ready', port));
