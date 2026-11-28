// Builds the finished signed PDF on the server: the signers' answers drawn on the original, then a "certificate of completion"
// page with who signed, how they were checked, IP, browser, and the history with its audit fingerprint.
// (Runs in the Worker with pdf-lib. Fonts are the PDF standard ones, so letters outside Western European print as "?".)
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { unb64 } from './esign-mail.js';
import { idMethod } from './esign-core.js';
import { browserOf } from './esign-db.js';

class Mapper {
  constructor(page) {
    const cb = page.getCropBox();
    this.W = cb.width; this.H = cb.height; this.ox = cb.x; this.oy = cb.y;
    this.rot = ((page.getRotation().angle % 360) + 360) % 360;
  }
  pt(vx, vy) {
    const { W, H } = this; let ux, uy;
    switch (this.rot) { case 90: ux = vy; uy = vx; break; case 180: ux = W - vx; uy = vy; break; case 270: ux = W - vy; uy = H - vx; break; default: ux = vx; uy = H - vy; }
    return [ux + this.ox, uy + this.oy];
  }
}
const asciiOf = (font, s) => { const ok = new Set(font.getCharacterSet()); let o = ''; for (const ch of String(s)) o += ok.has(ch.codePointAt(0)) ? ch : '?'; return o; };
const utc = (t) => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '-');
const dataUrlBytes = (u) => unb64(u.slice(u.indexOf(',') + 1));
const STATUS = { waiting: 'Waiting', sent: 'Waiting', viewed: 'Opened', signed: 'Signed', declined: 'Declined' };

// values: { [signerId]: { values: {fieldId: value}, tz, signedAt } }
// returns a pdf-lib PDFDocument (not yet saved)
export async function buildSignedDocument({ original, rq, fields, signers, copies = [], values, events = [], brand = {}, chain = {} }) {
  const doc = await PDFDocument.load(original, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  for (const f of fields) {
    const s = signers.find((x) => x.idx === f.signer); const sv = s && values[s.id];
    const v = sv?.values?.[f.id]; const page = pages[f.page];
    if (v === undefined || v === '' || !page) continue;
    const m = new Mapper(page);
    if (f.kind === 'signature' || f.kind === 'initials') {
      const img = await doc.embedPng(dataUrlBytes(v));
      const k = Math.min(f.w / img.width, f.h / img.height);
      const dw = img.width * k, dh = img.height * k, ox = (f.w - dw) / 2, oy = (f.h - dh) / 2;
      const [x, y] = m.pt(f.x + ox, f.y + oy + dh);
      page.drawImage(img, { x, y, width: dw, height: dh, rotate: degrees(m.rot) });
    } else if (f.kind === 'checkbox') {
      if (v !== 'true') continue;
      const sz = Math.min(f.w, f.h);
      const a = m.pt(f.x + sz * 0.2, f.y + sz * 0.55), b = m.pt(f.x + sz * 0.42, f.y + sz * 0.8), c = m.pt(f.x + sz * 0.85, f.y + sz * 0.2);
      const o = { thickness: Math.max(1, sz * 0.12), color: rgb(0.07, 0.09, 0.15) };
      page.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, ...o });
      page.drawLine({ start: { x: b[0], y: b[1] }, end: { x: c[0], y: c[1] }, ...o });
    } else {
      let text = v;
      if (f.kind === 'date') {
        try { text = new Date(v).toLocaleDateString('en-US', { timeZone: sv?.tz || undefined, year: 'numeric', month: 'short', day: 'numeric' }); }
        catch { text = new Date(v).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }); }
      }
      if (f.kind === 'radio') text = `(x) ${v}`;
      text = asciiOf(font, text);
      let size = Math.min(12, f.h * 0.7);
      while (size > 5 && font.widthOfTextAtSize(text, size) > f.w - 4) size -= 0.5;
      const [x, y] = m.pt(f.x + 2, f.y + f.h / 2 + size * 0.35);
      page.drawText(text, { x, y, size, font, color: rgb(0.07, 0.09, 0.15), rotate: degrees(m.rot) });
    }
  }

  // ---- certificate of completion ----
  const lines = [];
  const L = (t, f = font, s = 9.5) => lines.push([t, f, s]);
  if (brand.orgName) L(brand.orgName, bold, 12);
  L('Certificate of completion', bold, 16); L('');
  L(`Document: ${rq.title}`, bold, 11); L(`File: ${rq.file_name || ''}`); L(`Request ID: ${rq.id}`);
  L(`Original document SHA-256: ${rq.doc_hash || '-'}`);
  L(`Sent: ${utc(rq.created_at)}    Completed: ${utc(rq.completed_at)}${rq.expires_at ? `    Deadline: ${utc(rq.expires_at)}` : ''}`);
  L(`Signing order: ${rq.ordered ? 'one after another' : 'everyone at the same time'}`);
  L('Signed electronically through PdfStudio (trivedipos.com). Each signer agreed to sign electronically before signing.'); L('');
  for (const s of signers) {
    L(`${s.idx + 1}. ${s.name} <${s.email}>`, bold, 11);
    L(`Status: ${STATUS[s.status] || s.status}    Opened: ${utc(s.viewed_at)}    Signed: ${utc(s.signed_at)}`);
    L(`Identity check: ${idMethod(s)}${s.id_verified_at ? ` (verified ${utc(s.id_verified_at)})` : ''}`);
    L(`IP address: ${s.ip || '-'}    Browser: ${browserOf(s.ua) || '-'}`);
    L(`Device details: ${(s.ua || '-').slice(0, 160)}`); L('');
  }
  if (copies.length) { L('Copy recipients (received the finished document)', bold, 11); for (const c of copies) if (c.kind !== 'sender') L(`${c.name} <${c.email}>`); L(''); }
  L('History', bold, 11);
  for (const e of events) L(`${utc(e.at)}  ${e.who ? e.who + ': ' : ''}${e.what}${e.ip ? `  (IP ${e.ip})` : ''}${e.hash ? `  [${e.hash.slice(0, 8)}]` : ''}`, font, 8.5);
  L('');
  if (chain.head) { L('Audit trail fingerprint', bold, 11); L(`${chain.count} entries, each locked to the one before it. Last entry hash: ${chain.head}`, font, 8.5); }
  L('This document is digitally sealed by PdfStudio. A PDF reader shows whether anything was changed after sealing.', font, 8.5);
  let page = doc.addPage([612, 792]); let y = 750;
  for (const [t, f, s] of lines) {
    const words = asciiOf(f, t).split(' '); let cur = '';
    const flush = () => { if (y < 50) { page = doc.addPage([612, 792]); y = 750; } page.drawText(cur, { x: 50, y, size: s, font: f, color: rgb(0.1, 0.12, 0.18) }); y -= s * 1.45; cur = ''; };
    if (!t) { y -= 6; continue; }
    for (const w of words) { const nx = cur ? `${cur} ${w}` : w; if (f.widthOfTextAtSize(nx, s) > 512 && cur) { flush(); cur = w; } else cur = nx; }
    if (cur) flush();
  }
  doc.setTitle(`${rq.title} (signed)`); doc.setProducer('PdfStudio'); doc.setCreator('PdfStudio e-signature');
  return doc;
}
