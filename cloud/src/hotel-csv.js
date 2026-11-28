// Hotel Desk: small CSV reader and writer, and a store-only ZIP writer (used by the backup download). Our own code, no libraries.

/* ---------- CSV ---------- */
// Quotes every cell that needs it. A cell that starts with = + - @ gets a leading apostrophe so a spreadsheet never runs it as a formula.
export function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) && !/^\+?[\d\s()-]{6,}$/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export function csvOut(cols, rows) { return '﻿' + [cols.map(csvCell).join(',')].concat(rows.map(r => cols.map(c => csvCell(r[c])).join(','))).join('\r\n') + '\r\n'; }

// Reads CSV text (comma, semicolon or tab separated; quotes; CR/LF) into { headers, rows } where rows are arrays of strings. Blank lines are skipped.
export function csvParse(text) {
  let s = String(text == null ? '' : text); if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  const first = s.split(/\r?\n/)[0] || '', count = ch => { let n = 0, q = false; for (const x of first) { if (x === '"') q = !q; else if (!q && x === ch) n++; } return n; };
  const delim = [[',', count(',')], [';', count(';')], ['\t', count('\t')]].sort((a, b) => b[1] - a[1])[0][0];
  const out = []; let row = [], cell = '', q = false, i = 0, any = false;
  const endRow = () => { row.push(cell); cell = ''; if (row.some(x => x.trim() !== '')) out.push(row); row = []; any = false; };
  for (; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"' && cell === '') { q = true; any = true; }
    else if (ch === delim) { row.push(cell); cell = ''; any = true; }
    else if (ch === '\r') { if (s[i + 1] === '\n') i++; endRow(); }
    else if (ch === '\n') endRow();
    else { cell += ch; any = true; }
  }
  if (cell !== '' || any || row.length) endRow();
  if (!out.length) return { headers: [], rows: [] };
  const headers = out[0].map(h => h.trim()); return { headers, rows: out.slice(1) };
}

/* ---------- ZIP (no compression: every file is stored as it is) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
// files: [{ name, text }] -> Uint8Array of a .zip file
export function zipStore(files, when) {
  const enc = new TextEncoder(), d = new Date(when || Date.now()), time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1), date = (Math.max(0, d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  const parts = [], central = []; let off = 0;
  const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name), data = f.bytes || enc.encode(f.text), crc = crc32(data);
    const head = Uint8Array.from([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(time), ...u16(date), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
    parts.push(head, name, data);
    central.push(Uint8Array.from([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(time), ...u16(date), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
    off += head.length + name.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = Uint8Array.from([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]);
  const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}
