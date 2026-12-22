// A tiny fake e-mail server for tests: answers every SMTP step and keeps each message in `sent`.
import { Buffer } from 'node:buffer';
export const sent = [];
export const mailBox = { down: false };
export function connectFake() {
  if (mailBox.down) throw new Error('mail server is down');
  let ctl, inData = false, data = '';
  const readable = new ReadableStream({ start(c) { ctl = c; c.enqueue(new TextEncoder().encode('220 fake\r\n')); } });
  const say = s => ctl.enqueue(new TextEncoder().encode(s + '\r\n'));
  const writable = new WritableStream({ write(chunk) {
    const t = new TextDecoder().decode(chunk);
    if (inData) { data += t; if (/\r\n\.\r\n$|^\.\r\n$|\.$/.test(data.replace(/\r\n$/, ''))) { inData = false; sent.push(data); say('250 ok'); } return; }
    if (/^EHLO/.test(t)) say('250-fake\r\n250 AUTH PLAIN LOGIN'); else if (/^AUTH/.test(t)) say('235 ok'); else if (/^DATA/.test(t)) { inData = true; data = ''; say('354 go'); } else if (/^QUIT/.test(t)) say('221 bye'); else say('250 ok');
  } });
  return { readable, writable, close: async () => {}, startTls() { return this; } };
}
export const body = m => Buffer.from(m.split('\r\n\r\n').slice(1).join('').replace(/[\r\n.]/g, ''), 'base64').toString('utf8');
export const to = m => (/^To: (.*)$/m.exec(m) || [])[1] || '';
// Turns on the website's e-mail for a running test server.
export function useFakeMail(L) {
  globalThis.testSmtpConnect = connectFake;
  const c = L.cfg(); c.mail = { host: 'smtp.gmail.com', port: 465, user: 'site@example.com', pass: 'x', from: 'site@example.com' }; L.setCfg(c);
}
