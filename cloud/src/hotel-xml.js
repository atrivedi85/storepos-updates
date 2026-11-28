// Hotel Desk: a very small XML reader and writer helpers for the channel messages. No Cloudflare code.
// parseXml(text) -> { name, attrs, kids, text }  (prefixes such as "ota:" are dropped; entities &amp; &lt; &gt; &quot; &apos; &#n; are decoded)
// This is not a full XML parser: it reads the plain element/attribute messages the channels send. A message over 2 MB or with a DOCTYPE is refused.
export const xe = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dec = s => String(s).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const strip = n => String(n).replace(/^.*:/, '');
export function parseXml(text) {
  text = String(text || ''); if (text.length > 2e6) throw new Error('That message is too big.');
  if (/<!DOCTYPE/i.test(text)) throw new Error('That message has a DOCTYPE, which is not allowed.');
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s\/>!?]+)((?:\s+[^\s=\/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  const root = { name: '#root', attrs: {}, kids: [], text: '' }, stack = [root]; let m;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m[1] != null) top.text += m[1];
    else if (m[2] != null) { if (stack.length < 2 || strip(m[2]) !== top.name) throw new Error('The XML is not well formed (unexpected </' + m[2] + '>).'); stack.pop(); }
    else if (m[3] != null) {
      const n = { name: strip(m[3]), attrs: {}, kids: [], text: '' }; const ar = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let a;
      while ((a = ar.exec(m[4] || ''))) { if (/^xmlns(:|$)/.test(a[1])) continue; n.attrs[strip(a[1])] = dec(a[2] != null ? a[2] : a[3]); }
      top.kids.push(n); if (!m[5]) stack.push(n);
    } else if (m[6] != null) top.text += dec(m[6]);
    if (stack.length > 60) throw new Error('The XML is nested too deeply.');
  }
  if (stack.length !== 1) throw new Error('The XML is not well formed (a tag is not closed).');
  if (!root.kids.length) throw new Error('The message is empty.');
  return root.kids[0];
}
export const kids = (n, name) => n ? n.kids.filter(k => k.name === name) : [];
export const kid = (n, name) => kids(n, name)[0] || null;
export function deepAll(n, name, out = []) { if (!n) return out; for (const k of n.kids) { if (k.name === name) out.push(k); deepAll(k, name, out); } return out; }
export const deep = (n, name) => deepAll(n, name)[0] || null;
export const text = n => n ? n.text.trim() : '';
// a value that may be an attribute (guest="x") or a child element (<guest>x</guest>)
export const val = (n, name) => n ? (n.attrs[name] != null ? n.attrs[name] : (kid(n, name) ? text(kid(n, name)) : '')) : '';
export const cents = (v, places) => { const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? Math.round(places ? n * Math.pow(10, 2 - places) : n * 100) : 0; };
// Dates from the channel messages: YYYY-MM-DD, with or without a time after it.
export const day = v => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v || '').trim()); return m ? m[1] : ''; };
// Only the last 4 digits of a card are ever kept. A card of all zeros means "not given".
export const last4 = v => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 4 && !/^0+$/.test(d) ? d.slice(-4) : ''; };
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
// Cuts a date range into pieces that each stay inside one calendar month (Booking.com takes one month per message).
export function splitMonths(from, to) { const out = []; let a = from; while (a <= to) { const eom = addDays(a.slice(0, 7) + '-28', 4).slice(0, 8) + '01'; const last = addDays(eom, -1), b = last < to ? last : to; out.push([a, b]); a = addDays(b, 1); } return out; }
// A day-of-week list for the "Mon..Sun" flags: every day on.
export const money2 = c => (c / 100).toFixed(2);
