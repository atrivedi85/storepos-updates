'use strict';
// A small pure-JS reader for the text in a PDF (no add-ons). It handles the common case: text in compressed or plain page streams.
// PDFs made from scans (pictures) or with unusual fonts give little or nothing: the caller says so.
const zlib = require('zlib');

function unescapePdf(s) {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (m, c) => {
    if (c === 'n') return '\n'; if (c === 'r') return '\r'; if (c === 't') return '\t'; if (c === 'b' || c === 'f') return ' ';
    if (c === '(' || c === ')' || c === '\\') return c;
    if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8) & 255);
    return '';
  });
}
function hexString(h) {
  const x = h.replace(/\s+/g, ''); let out = '';
  for (let i = 0; i + 1 < x.length; i += 2) { const c = parseInt(x.slice(i, i + 2), 16); out += c >= 32 && c < 127 ? String.fromCharCode(c) : ' '; }
  return out;
}
function fromStream(txt) {
  let out = '';
  const re = /\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*Tj|(T\*|ET|Td|TD|Tm)/g;
  let m;
  while ((m = re.exec(txt))) {
    if (m[1] !== undefined) {
      const part = /\(((?:[^()\\]|\\.)*)\)|(-?\d+(?:\.\d+)?)/g; let q;
      while ((q = part.exec(m[1]))) { if (q[1] !== undefined) out += unescapePdf(q[1]); else if (Number(q[2]) < -250) out += ' '; }
    } else if (m[2] !== undefined) out += unescapePdf(m[2]);
    else if (m[3] !== undefined) out += hexString(m[3]);
    else if (m[4] === 'ET' || m[4] === 'T*') out += '\n';
    else if (m[4] === 'Td' || m[4] === 'TD') out += out.endsWith('\n') || out.endsWith(' ') ? '' : ' ';
  }
  return out;
}
// buf: Buffer of the PDF. Returns the text (may be empty).
function pdfText(buf, maxChars) {
  maxChars = maxChars || 200000;
  const s = buf.toString('latin1'); let out = '';
  const re = /stream\r?\n/g; let m;
  while ((m = re.exec(s)) && out.length < maxChars) {
    const start = m.index + m[0].length, end = s.indexOf('endstream', start); if (end < 0) break;
    const head = s.slice(Math.max(0, m.index - 300), m.index);
    let data = Buffer.from(s.slice(start, end), 'latin1');
    if (/FlateDecode/.test(head.slice(head.lastIndexOf('obj') >= 0 ? head.lastIndexOf('obj') : 0))) { try { data = zlib.inflateSync(data); } catch (e) { try { data = zlib.inflateSync(data.subarray(0, Math.max(0, data.length - 1))); } catch (x) { re.lastIndex = end; continue; } } }
    const t = data.toString('latin1');
    if (t.length < 2000000 && /\bBT\b/.test(t) && /T[jJ]/.test(t)) { const piece = fromStream(t); if (piece.trim()) out += piece + '\n'; }
    re.lastIndex = end;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim().slice(0, maxChars);
}
module.exports = { pdfText };
