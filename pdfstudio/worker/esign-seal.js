// The digital seal on a finished signed PDF (PAdES-style: CMS "ETSI.CAdES.detached" signature over the whole file).
// PDF readers such as Adobe Reader then show "Document has not been modified since it was signed".
// Because the certificate is made by PdfStudio itself (self-signed), Adobe says the signer's identity is unknown - that is expected.
//
// No libraries: the certificate and the CMS structure are built by hand (DER) and signed with the Worker's built-in WebCrypto,
// so it also runs in Cloudflare Workers. The seal key is made once, kept in the D1 table esign_settings (key "seal"),
// and its private part is encrypted at rest (see esign-mail.js encryptSecret). It is never in the repo.
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFArray, PDFDict, PDFNumber } from 'pdf-lib';
import { encryptSecret, decryptSecret, getSetting, b64, unb64 } from './esign-mail.js';
import { hex } from './esign-core.js';

const te = new TextEncoder();

// ---------- DER ----------
const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0); const o = new Uint8Array(n); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const lenBytes = (n) => { if (n < 128) return [n]; const b = []; while (n > 0) { b.unshift(n & 255); n >>>= 8; } return [0x80 | b.length, ...b]; };
const tlv = (tag, ...parts) => { const body = cat(...parts); return cat(Uint8Array.of(tag, ...lenBytes(body.length)), body); };
const seq = (...p) => tlv(0x30, ...p);
const setOf = (...p) => tlv(0x31, ...p);
const octets = (b) => tlv(0x04, b);
const nul = () => Uint8Array.of(5, 0);
const ctx = (n, ...p) => tlv(0xa0 | n, ...p);
const utf8 = (s) => tlv(0x0c, te.encode(s));
const bool = (v) => Uint8Array.of(1, 1, v ? 255 : 0);
const bitStr = (bytes, unused = 0) => tlv(0x03, Uint8Array.of(unused), bytes);
function oid(s) {
  const p = s.split('.').map(Number);
  const out = [p[0] * 40 + p[1]];
  for (const n of p.slice(2)) { const t = [n & 127]; let v = n >>> 7; while (v > 0) { t.unshift((v & 127) | 128); v >>>= 7; } out.push(...t); }
  return tlv(0x06, Uint8Array.of(...out));
}
function int(bytes) {   // positive big-endian integer
  let i = 0; while (i < bytes.length - 1 && bytes[i] === 0) i++;
  const b = bytes.subarray(i);
  return tlv(0x02, b[0] & 0x80 ? cat(Uint8Array.of(0), b) : b);
}
const smallInt = (n) => tlv(0x02, Uint8Array.of(n));
const two = (n) => String(n).padStart(2, '0');
function derTime(d) {
  const y = d.getUTCFullYear();
  const rest = `${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}Z`;
  return y < 2050 ? tlv(0x17, te.encode(String(y).slice(2) + rest)) : tlv(0x18, te.encode(String(y) + rest));
}
export function readTlv(buf, pos = 0) {   // minimal reader: { tag, start, hdr, len, end }
  const tag = buf[pos]; let l = buf[pos + 1], hdr = 2;
  if (l & 0x80) { const n = l & 0x7f; l = 0; for (let i = 0; i < n; i++) l = l * 256 + buf[pos + 2 + i]; hdr = 2 + n; }
  return { tag, start: pos, hdr, len: l, end: pos + hdr + l };
}
const kids = (buf, t) => { const out = []; let p = t.start + t.hdr; while (p < t.end) { const k = readTlv(buf, p); out.push(k); p = k.end; } return out; };

const OID = {
  cn: '2.5.4.3', org: '2.5.4.10', sha256: '2.16.840.1.101.3.4.2.1', sha256Rsa: '1.2.840.113549.1.1.11',
  data: '1.2.840.113549.1.7.1', signedData: '1.2.840.113549.1.7.2', contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4', signingCertV2: '1.2.840.113549.1.9.16.2.47',
  basic: '2.5.29.19', keyUsage: '2.5.29.15', skid: '2.5.29.14',
};
const algId = (o) => seq(oid(o), nul());
const sha256 = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

// ---------- the seal identity (certificate + key), made once ----------
// Returns { certDer, pkcs8 } - both Uint8Array
export async function createSealCertificate(orgName = '') {
  const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) }, true, ['sign', 'verify']);
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const nameParts = [setOf(seq(oid(OID.cn), utf8('PdfStudio e-signature seal')))];
  if (orgName) nameParts.unshift(setOf(seq(oid(OID.org), utf8(orgName.slice(0, 60)))));
  const name = seq(...nameParts);
  const serial = crypto.getRandomValues(new Uint8Array(16)); serial[0] = (serial[0] & 0x7f) || 1;
  const now = new Date();
  const from = new Date(now.getTime() - 86400000), to = new Date(now.getTime() + 25 * 365 * 86400000);
  const skid = (await sha256(spki)).subarray(0, 20);
  const ext = (o, critical, val) => seq(oid(o), ...(critical ? [bool(true)] : []), octets(val));
  const tbs = seq(
    ctx(0, smallInt(2)), int(serial), algId(OID.sha256Rsa), name, seq(derTime(from), derTime(to)), name, spki,
    ctx(3, seq(
      ext(OID.basic, true, seq()),
      ext(OID.keyUsage, true, bitStr(Uint8Array.of(0xc0), 6)),   // digital signature + non-repudiation
      ext(OID.skid, false, octets(skid)),
    )),
  );
  const sig = new Uint8Array(await crypto.subtle.sign(RSA, pair.privateKey, tbs));
  return { certDer: seq(tbs, algId(OID.sha256Rsa), bitStr(sig)), pkcs8 };
}

function certInfo(certDer) {
  const top = readTlv(certDer, 0), tbs = kids(certDer, top)[0], f = kids(certDer, tbs);
  const o = f[0].tag === 0xa0 ? 1 : 0;
  const slice = (t) => certDer.subarray(t.start, t.end);
  const nameT = f[o + 2], subj = f[o + 4];
  const names = []; for (const rdn of kids(certDer, subj)) for (const atv of kids(certDer, rdn)) { const k = kids(certDer, atv); names.push(new TextDecoder().decode(certDer.subarray(k[1].start + k[1].hdr, k[1].end))); }
  const serialT = f[o];
  return { serialDer: slice(serialT), issuerDer: slice(nameT), subject: names.join(', ') };
}

// -> { certDer, key: CryptoKey, fingerprint, subject, createdAt }; makes the seal on first use and keeps it in D1
export async function getSealIdentity(env, orgName = '') {
  let row = await getSetting(env, 'seal');
  if (!row) {
    const { certDer, pkcs8 } = await createSealCertificate(orgName);
    const rec = { cert: b64(certDer), keyEnc: await encryptSecret(env, b64(pkcs8)), createdAt: Date.now() };
    // two requests at the same moment must end up with the SAME seal: the first insert wins
    await env.DB.prepare("INSERT INTO esign_settings (key, value, updated_at) VALUES ('seal', ?, ?) ON CONFLICT(key) DO NOTHING").bind(JSON.stringify(rec), Date.now()).run();
    row = await getSetting(env, 'seal');
  }
  const certDer = unb64(row.cert);
  const raw = await decryptSecret(env, row.keyEnc);
  if (!raw) throw new Error('The seal key cannot be opened (the server secret changed).');
  const key = await crypto.subtle.importKey('pkcs8', unb64(raw), RSA, false, ['sign']);
  return { certDer, key, fingerprint: hex(await sha256(certDer)), subject: certInfo(certDer).subject, createdAt: row.createdAt };
}
// Settings screen: what the seal is, without making one
export async function sealSummary(env) {
  const row = await getSetting(env, 'seal');
  if (!row) return { ready: false };
  const certDer = unb64(row.cert);
  return { ready: true, createdAt: row.createdAt, fingerprint: hex(await sha256(certDer)), subject: certInfo(certDer).subject };
}

// ---------- CMS (detached SignedData, as PAdES uses) ----------
export async function buildCms(identity, contentDigest) {
  const { certDer, key } = identity;
  const info = certInfo(certDer);
  const attr = (t, v) => seq(oid(t), setOf(v));
  const attrs = [
    attr(OID.contentType, oid(OID.data)),
    attr(OID.messageDigest, octets(contentDigest)),
    attr(OID.signingCertV2, seq(seq(seq(octets(await sha256(certDer)))))),
  ].sort((a, b) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; });
  const signedAttrs = setOf(...attrs);                       // this is what gets signed (SET tag)
  const sig = new Uint8Array(await crypto.subtle.sign(RSA, key, signedAttrs));
  const attrsImplicit = cat(Uint8Array.of(0xa0), signedAttrs.subarray(1));   // in SignerInfo it carries tag [0]
  const signerInfo = seq(smallInt(1), seq(info.issuerDer, info.serialDer), algId(OID.sha256), attrsImplicit, algId(OID.sha256Rsa), octets(sig));
  const signedData = seq(smallInt(1), setOf(algId(OID.sha256)), seq(oid(OID.data)), ctx(0, certDer), setOf(signerInfo));
  return seq(oid(OID.signedData), ctx(0, signedData));
}

// ---------- put the seal into a PDF ----------
const SIG_BYTES = 8192;   // room for the CMS (about 1.7 KB with our certificate)
const SIG_HEX = SIG_BYTES * 2;
const ascii = (b, from = 0) => new TextDecoder('latin1').decode(b.subarray(from));
function find(buf, pattern, from = 0) {
  const p = te.encode(pattern);
  for (let i = buf.indexOf(p[0], from); i >= 0 && i <= buf.length - p.length; i = buf.indexOf(p[0], i + 1)) {
    let ok = true; for (let j = 1; j < p.length; j++) if (buf[i + j] !== p[j]) { ok = false; break; }
    if (ok) return i;
  }
  return -1;
}

// doc: a pdf-lib PDFDocument that is finished (nothing may change after this). Returns the sealed PDF bytes.
export async function sealDocument(doc, identity, { reason = 'Signed by everyone and sealed by PdfStudio', name = 'PdfStudio e-signature seal', contact = '', when = new Date() } = {}) {
  const c = doc.context;
  const sigRef = c.nextRef();
  const star = () => PDFName.of('**********');
  const dict = { Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'ETSI.CAdES.detached', ByteRange: [0, star(), star(), star()],
    Contents: PDFHexString.of('0'.repeat(SIG_HEX)), Reason: PDFString.of(reason), M: PDFString.fromDate(when), Name: PDFString.of(name) };
  if (contact) dict.ContactInfo = PDFString.of(contact);
  c.assign(sigRef, c.obj(dict));
  const page = doc.getPage(0);
  const widgetRef = c.register(c.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: [0, 0, 0, 0], V: sigRef, T: PDFString.of('Signature1'), F: 132, P: page.ref }));
  page.node.addAnnot(widgetRef);
  let acro = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (!acro) { acro = c.obj({ Fields: [] }); doc.catalog.set(PDFName.of('AcroForm'), c.register(acro)); }
  let fields = acro.lookupMaybe(PDFName.of('Fields'), PDFArray);
  if (!fields) { fields = c.obj([]); acro.set(PDFName.of('Fields'), fields); }
  fields.push(widgetRef);
  acro.set(PDFName.of('SigFlags'), PDFNumber.of(3));   // signatures exist + the file is append-only

  const bytes = await doc.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false });

  // find the ByteRange and Contents placeholders we just wrote
  const brAt = find(bytes, '/ByteRange');
  const open = bytes.indexOf(0x5b, brAt), close = bytes.indexOf(0x5d, open);
  const cAt = find(bytes, '/Contents <' + '0'.repeat(32));
  if (brAt < 0 || cAt < 0 || !/^\[\s*0\s+\/\*{10}\s+\/\*{10}\s+\/\*{10}\s*\]$/.test(ascii(bytes.subarray(open, close + 1)))) throw new Error('Could not place the seal in this PDF.');
  const start = cAt + '/Contents '.length;      // the '<'
  const end = start + 1 + SIG_HEX + 1;          // just after the '>'
  if (bytes[end - 1] !== 0x3e) throw new Error('Could not place the seal in this PDF.');
  const total = bytes.length;
  const range = [0, start, end, total - end];
  let br = `[0 ${range[1]} ${range[2]} ${range[3]}`;
  br = br.padEnd(close - open, ' ') + ']';
  if (br.length !== close + 1 - open) throw new Error('Could not place the seal in this PDF.');
  bytes.set(te.encode(br), open);
  const digest = await sha256(cat(bytes.subarray(0, start), bytes.subarray(end)));
  const cms = await buildCms(identity, digest);
  if (cms.length > SIG_BYTES) throw new Error('The seal does not fit.');
  bytes.set(te.encode(hex(cms).toUpperCase().padEnd(SIG_HEX, '0')), start + 1);
  return bytes;
}
export async function sealBytes(pdf, identity, opts) {
  return sealDocument(await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false }), identity, opts);
}

// Reads back the seal of a PDF and checks it: the bytes it covers match its digest and the CMS signature verifies.
// Used by tests and by "is this still sealed?" checks. Returns { ok, why? }
export async function checkSeal(pdf) {
  const brAt = find(pdf, '/ByteRange');
  if (brAt < 0) return { ok: false, why: 'No seal found.' };
  const m = /\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(ascii(pdf.subarray(brAt, brAt + 120)));
  if (!m) return { ok: false, why: 'The seal is damaged.' };
  const [a, b, c, d] = m.slice(1).map(Number);
  if (a !== 0 || b > pdf.length || c + d !== pdf.length) return { ok: false, why: 'The file was changed after it was sealed.' };
  const hexStr = ascii(pdf.subarray(b + 1, c - 1)).replace(/0+$/, '');
  const sig = new Uint8Array((hexStr.length + (hexStr.length % 2)) / 2);
  for (let i = 0; i < sig.length; i++) sig[i] = parseInt((hexStr + '0').slice(i * 2, i * 2 + 2), 16);
  const digest = await sha256(cat(pdf.subarray(0, b), pdf.subarray(c)));
  const top = readTlv(sig, 0), sd = kids(sig, kids(sig, top)[1])[0], sdk = kids(sig, sd);
  const certT = kids(sig, sdk.find((x) => x.tag === 0xa0))[0];
  const certDer = sig.subarray(certT.start, certT.end);
  const si = kids(sig, kids(sig, sdk[sdk.length - 1])[0]);
  const attrsT = si.find((x) => x.tag === 0xa0);
  const signedAttrs = cat(Uint8Array.of(0x31), sig.subarray(attrsT.start + 1, attrsT.end));
  const sigValue = sig.subarray(si[si.length - 1].start + si[si.length - 1].hdr, si[si.length - 1].end);
  // the signed digest attribute must equal the hash of the covered bytes
  let md = null;
  for (const at of kids(sig, attrsT)) { const k = kids(sig, at); const o = sig.subarray(k[0].start + k[0].hdr, k[0].end); if (hex(o) === hex(oidBody(OID.messageDigest))) { md = sig.subarray(kids(sig, k[1])[0].start + 2, kids(sig, k[1])[0].end); } }
  if (!md || hex(md) !== hex(digest)) return { ok: false, why: 'The file was changed after it was sealed.' };
  // public key from the certificate
  const top2 = readTlv(certDer, 0), tbs = kids(certDer, top2)[0], f = kids(certDer, tbs), o2 = f[0].tag === 0xa0 ? 1 : 0;
  const spki = certDer.subarray(f[o2 + 5].start, f[o2 + 5].end);
  const pub = await crypto.subtle.importKey('spki', spki, RSA, false, ['verify']);
  const good = await crypto.subtle.verify(RSA, pub, sigValue, signedAttrs);
  return good ? { ok: true, fingerprint: hex(await sha256(certDer)) } : { ok: false, why: 'The seal signature does not match.' };
}
const oidBody = (s) => { const t = oid(s); return t.subarray(2); };
