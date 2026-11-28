// "Send for signature" (e-signature), owner side.
// 1. The owner lists the signers (up to 10, in order) and people who only get a copy, then places boxes for each signer on the document.
// 2. The server emails each signer a link (no account) in turn. They sign on the web page /pdfstudio/s/<token>.
// 3. When the last person signs, the SERVER builds the signed PDF with a certificate page, seals it, and emails it to everyone.
// This file: the send dialogs, the dashboard (cards), request details, templates and the owner's e-signature settings.
import type { App } from './app';
import type { SignFieldObj } from './types';
import { buildPdf } from './pdfops';
import { SIGNER_COLORS, type EsignDraft } from './editor';
import { el, esc, modal, toast, download } from './util';
import { loadProfile, saveProfile, loadContacts, recordUsed, attachSuggest, contactsPanel, getSavePref, setSavePref, EMAIL_OK, type Contact } from './contacts';

interface Signer {
  id: string; idx: number; name: string; email: string; status: string; link: string;
  emailedAt?: number; emailError?: string; viewedAt?: number; signedAt?: number; declinedAt?: number; declineReason?: string; ip?: string; ua?: string; browser?: string;
  idMethod?: string; hasAccessCode?: boolean; emailCode?: boolean; idVerifiedAt?: number; invitedAt?: number; remindedAt?: number;
}
interface Field { id: string; page: number; signer: number; kind: SignFieldObj['kind']; x: number; y: number; w: number; h: number; label: string; required?: boolean; options?: string[] }
interface Req {
  id: string; title: string; message: string; fileName: string; status: string; createdAt: number; completedAt?: number; finalizedAt?: number;
  notifyEmail: string; docHash: string; finalHash?: string; fields: Field[]; signers: Signer[];
  ordered: boolean; expiresAt: number | null; reminderDays: number; hasThumb: boolean; voidedAt?: number | null; voidReason?: string; sealed?: boolean; finalizeError?: string;
  waitingOn: string[]; copies?: { id: string; name: string; email: string; emailedAt?: number; emailError?: string }[];
  events?: { seq?: number; at: number; who: string; what: string; ip: string; detail?: string; hash?: string }[];
  deadlineDays?: number;
}
interface Tpl { id: string; name: string; title: string; message: string; fileName: string; roles: { name: string }[]; fields: Field[]; ordered: boolean; deadlineDays: number; reminderDays: number; hasThumb: boolean; createdAt: number }

const cleanErr = (e: any) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const when = (t?: number | null) => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const day = (t?: number | null) => (t ? new Date(t).toLocaleDateString([], { dateStyle: 'medium' }) : '');
const api = () => window.api;

export function setupEsign(app: App) {
  app.editor.onEsign = {
    send: () => { void send(app); },
    editSigners: () => { void editSigners(app, false); },
    cancel: () => cancelDraft(app),
  };
}

// ---------------- step 1: who signs ----------------
interface Row { name: HTMLInputElement; email: HTMLInputElement; code: HTMLInputElement; otp: HTMLInputElement; orig: number; el: HTMLElement; num: HTMLElement; dot: HTMLElement }
async function editSigners(app: App, first: boolean): Promise<boolean> {
  const ed = app.editor;
  const d: EsignDraft = ed.esign || { title: (app.active?.name || 'Document').replace(/\.pdf$/i, ''), message: '', signers: [{ name: '', email: '' }], cur: 0, kind: 'signature', ordered: true };
  const box = el('div');
  box.style.cssText = 'display:flex;flex-direction:column;gap:8px;width:min(620px,88vw);max-height:70vh;overflow:auto';
  const list = el('div'); list.style.cssText = 'display:flex;flex-direction:column;gap:8px';
  const rows: Row[] = [];
  let contacts: Contact[] = [];
  const taken = (except?: Row) => new Set(rows.filter((x) => x !== except).map((x) => x.email.value.trim().toLowerCase()).filter(Boolean));
  const fillRow = (ent: Row, c: Contact) => { ent.name.value = c.name; ent.email.value = c.email; };
  const hooks: ReturnType<typeof attachSuggest>[] = [];
  const renumber = () => rows.forEach((r, i) => { r.num.textContent = ordered.checked ? `${i + 1}.` : ''; r.dot.style.background = SIGNER_COLORS[i % SIGNER_COLORS.length]; });
  const orderRow = el('div'); orderRow.style.cssText = 'display:flex;flex-direction:column;gap:4px;background:var(--panel2);border-radius:8px;padding:8px 10px';
  const ordered = el('input', '', { type: 'checkbox', id: 'esOrdered' }) as HTMLInputElement; ordered.checked = d.ordered !== false;
  const ordLbl = el('label'); ordLbl.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;color:var(--text)';
  ordLbl.append(ordered, el('span', '', {}, 'People sign one after another, in the order listed'));
  const ordHint = el('div', 'hint', {}, ''); const setHint = () => { ordHint.textContent = ordered.checked ? 'The next person is emailed only after the one before them has signed.' : 'Everyone is emailed at the same time and can sign in any order.'; renumber(); };
  ordered.onchange = setHint; orderRow.append(ordLbl, ordHint);
  const addRow = (n = '', e = '', orig = -1, code = '', otp = false) => {
    const r = el('div'); r.style.cssText = 'border:1px solid var(--line);border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:6px';
    const top = el('div', 'row'); top.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap';
    const dot = el('span'); dot.style.cssText = 'width:12px;height:12px;border-radius:50%;flex:none';
    const num = el('b'); num.style.cssText = 'min-width:20px;color:var(--text)';
    const name = el('input', '', { placeholder: 'Full name', value: n }) as HTMLInputElement; name.style.cssText = 'flex:1;min-width:130px';
    const email = el('input', '', { placeholder: 'Email', type: 'email', value: e }) as HTMLInputElement; email.style.cssText = 'flex:1.4;min-width:170px';
    const up = el('button', 'btn', { title: 'Move up' }, '▲'), dn = el('button', 'btn', { title: 'Move down' }, '▼'), rm = el('button', 'btn', { title: 'Remove' }, '×');
    for (const b of [up, dn, rm]) b.style.padding = '4px 9px';
    const det = el('details'); det.style.cssText = 'font-size:13px';
    det.innerHTML = '<summary style="cursor:pointer;color:var(--accent)">Extra check that this is really them (optional)</summary>';
    const code2 = el('input', '', { placeholder: 'Access code you tell them yourself (4+ characters)', value: code, maxlength: '40' }) as HTMLInputElement; code2.style.cssText = 'width:100%;margin-top:6px';
    const otpL = el('label'); otpL.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:6px;cursor:pointer;color:var(--text)';
    const otp2 = el('input', '', { type: 'checkbox' }) as HTMLInputElement; otp2.checked = otp;
    otpL.append(otp2, el('span', '', {}, 'Email them a one-time code when they open the link'));
    det.append(code2, otpL); if (code || otp) det.open = true;
    const ent: Row = { name, email, code: code2, otp: otp2, orig, el: r, num, dot };
    rm.onclick = () => { if (rows.length > 1) { rows.splice(rows.indexOf(ent), 1); r.remove(); renumber(); } };
    up.onclick = () => { const k = rows.indexOf(ent); if (k > 0) { rows.splice(k - 1, 0, rows.splice(k, 1)[0]); list.insertBefore(r, rows[k].el); renumber(); } };
    dn.onclick = () => { const k = rows.indexOf(ent); if (k < rows.length - 1) { rows.splice(k + 1, 0, rows.splice(k, 1)[0]); list.insertBefore(rows[k].el, r); renumber(); } };
    top.append(dot, num, name, email, up, dn, rm); r.append(top, det); list.appendChild(r); rows.push(ent);
    for (const inp of [name, email]) hooks.push(attachSuggest([inp], () => contacts, () => taken(ent), (c) => fillRow(ent, c)));
    renumber();
    return ent;
  };
  d.signers.forEach((s, i) => addRow(s.name, s.email, i, s.accessCode || '', !!s.emailCode));
  const more = el('button', 'btn', {}, '+ Add another signer');
  more.onclick = () => { if (rows.length < 10) addRow(); else toast('You can add up to 10 signers', true); };
  const panel = contactsPanel(() => contacts, () => taken(), (picked) => {
    for (const c of picked) {
      if (rows.length >= 10) { toast('You can add up to 10 signers', true); break; }
      const empty = rows.find((x) => !x.name.value.trim() && !x.email.value.trim());
      if (empty) fillRow(empty, c); else addRow(c.name, c.email);
    }
  }, (email) => { contacts = contacts.filter((c) => c.email !== email); });
  const fromContacts = el('button', 'btn', {}, '\u{1F465} Add from contacts');
  fromContacts.onclick = () => panel.toggle();
  const btns = el('div', 'row'); btns.append(more, fromContacts);
  // people who only get the finished copy
  const copyBox = el('div'); copyBox.style.cssText = 'display:flex;flex-direction:column;gap:6px';
  const copyRows: { name: HTMLInputElement; email: HTMLInputElement; el: HTMLElement }[] = [];
  const addCopy = (n = '', e = '') => {
    const r = el('div', 'row'); r.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap';
    const name = el('input', '', { placeholder: 'Name', value: n }) as HTMLInputElement; name.style.cssText = 'flex:1;min-width:120px';
    const email = el('input', '', { placeholder: 'Email', type: 'email', value: e }) as HTMLInputElement; email.style.cssText = 'flex:1.4;min-width:160px';
    const rm = el('button', 'btn', { title: 'Remove' }, '×'); rm.style.padding = '4px 9px';
    const ent = { name, email, el: r };
    rm.onclick = () => { copyRows.splice(copyRows.indexOf(ent), 1); r.remove(); };
    r.append(name, email, rm); copyBox.appendChild(r); copyRows.push(ent);
    hooks.push(attachSuggest([name, email], () => contacts, () => new Set(), (c) => { name.value = c.name; email.value = c.email; }));
  };
  (d.copies || []).forEach((c) => addCopy(c.name, c.email));
  const addCopyBtn = el('button', 'btn', {}, '+ Add someone who only gets a copy');
  addCopyBtn.onclick = () => { if (copyRows.length < 10) addCopy(); else toast('Up to 10 copy recipients', true); };
  const saveBox = el('input', '', { type: 'checkbox', id: 'saveContacts' }) as HTMLInputElement;
  saveBox.checked = getSavePref(); saveBox.onchange = () => setSavePref(saveBox.checked);
  const saveRow = el('label'); saveRow.style.cssText = 'display:flex;align-items:center;justify-content:flex-start;gap:8px;cursor:pointer;color:var(--text)';
  saveRow.append(saveBox, el('span', '', {}, 'Save new people to my contacts'));
  void loadContacts().then((l) => { contacts = l; });
  const title = el('input', '', { value: d.title }) as HTMLInputElement;
  const msg = el('textarea', '', { rows: '3', placeholder: 'Message to the signers (optional)' }) as HTMLTextAreaElement; msg.value = d.message;
  const tRow = el('div', 'row'); tRow.append(el('label', '', {}, 'Subject'), title);
  const h3 = (t: string) => { const x = el('div', '', {}, esc(t)); x.style.cssText = 'font-weight:600;color:var(--text);margin-top:4px'; return x; };
  box.append(el('div', '', {}, 'Who needs to sign? They get an email link and do not need an account.'), orderRow, list, btns, panel.el, h3('Only get a copy'), el('div', 'hint', {}, 'These people get the finished, signed PDF but do not sign.'), copyBox, addCopyBtn, saveRow, tRow, msg);
  setHint();
  const r = await modal(first ? 'Send for signature' : 'Signers', box, [{ label: 'Cancel', value: 'cancel' }, { label: first ? 'Next: place boxes' : 'Save', kind: 'primary', value: 'ok' }]);
  hooks.forEach((h) => h.destroy()); panel.destroy();
  if (r !== 'ok') return false;
  const signers = rows.map((x) => ({ name: x.name.value.trim(), email: x.email.value.trim().toLowerCase(), accessCode: x.code.value.trim(), emailCode: x.otp.checked, orig: x.orig })).filter((x) => x.name || x.email);
  const bad = signers.find((x) => !x.name || !EMAIL_OK.test(x.email));
  if (!signers.length || bad) { toast(bad ? `Check the name and email for ${bad.name || bad.email}` : 'Add at least one signer', true); ed.esign = { ...d, ordered: ordered.checked, signers: signers.length ? signers : d.signers }; return editSigners(app, first); }
  const dup = signers.find((x, i) => signers.findIndex((y) => y.email === x.email) !== i);
  if (dup) { toast(`${dup.email} is listed twice. Each signer needs their own email address.`, true); ed.esign = { ...d, ordered: ordered.checked, signers }; return editSigners(app, first); }
  const shortCode = signers.find((x) => x.accessCode && x.accessCode.length < 4);
  if (shortCode) { toast(`The access code for ${shortCode.name} must be at least 4 characters`, true); ed.esign = { ...d, ordered: ordered.checked, signers }; return editSigners(app, first); }
  const copies = copyRows.map((x) => ({ name: x.name.value.trim(), email: x.email.value.trim().toLowerCase() })).filter((x) => x.name || x.email);
  const badCopy = copies.find((x) => !x.name || !EMAIL_OK.test(x.email));
  if (badCopy) { toast(`Check the name and email for ${badCopy.name || badCopy.email}`, true); ed.esign = { ...d, ordered: ordered.checked, signers, copies }; return editSigners(app, first); }
  // boxes follow their person when people are moved; boxes of removed people go to the first signer
  const map = new Map<number, number>(); signers.forEach((s, i) => { if (s.orig >= 0) map.set(s.orig, i); });
  const t = app.active;
  if (t) for (const list2 of Object.values(t.objects)) for (const o of list2 || []) if (o.type === 'signfield') o.signer = map.has(o.signer) ? map.get(o.signer)! : 0;
  ed.esign = { ...d, signers: signers.map(({ orig, ...s }) => s), copies, ordered: ordered.checked, title: title.value.trim() || d.title, message: msg.value.trim(), cur: Math.min(d.cur, signers.length - 1) };
  ed.refresh(); ed.buildOptions();
  return true;
}

export async function startSend(app: App) {
  if (!app.active) { toast('Open the PDF you want signed first', true); return; }
  if (!app.editor.esign && !(await editSigners(app, true))) return;
  app.editor.setTool('signfield');
  toast('Pick a signer and box type above, then click on the page where they should fill in');
}

function cancelDraft(app: App) {
  const t = app.active;
  if (t) {
    const has = Object.values(t.objects).some((l) => (l || []).some((o) => o.type === 'signfield'));
    if (has) { t.push(); for (const k of Object.keys(t.objects)) t.objects[Number(k)] = (t.objects[Number(k)] || []).filter((o) => o.type !== 'signfield'); }
  }
  app.editor.esign = null;
  app.editor.setTool('select');
  app.editor.refresh();
}

// A small picture of page 1 for the dashboard card
const assetUrl = (d: string) => new URL(`./${d}/`, location.href).href;
async function thumbOf(bytes: Uint8Array): Promise<string | null> {
  try {
    const { pdfjsLib } = await import('./doc');
    const pdf = await pdfjsLib.getDocument({ data: bytes.slice(), cMapUrl: assetUrl('cmaps'), cMapPacked: true, standardFontDataUrl: assetUrl('standard_fonts'), iccUrl: assetUrl('iccs'), wasmUrl: assetUrl('wasm') } as any).promise;
    const page = await pdf.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 240 / vp1.width });
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, canvasContext: g, viewport: vp } as any).promise;
    (pdf as any).destroy?.();
    for (const q of [0.72, 0.55, 0.4]) { const u = c.toDataURL('image/jpeg', q); if (u.length < 150000) return u; }
    return null;
  } catch { return null; }
}

// ---------------- step 2: send ----------------
async function send(app: App) {
  const t = app.active, d = app.editor.esign;
  if (!t || !d) return;
  const fields: Field[] = [];
  for (const [p, list] of Object.entries(t.objects)) for (const o of list || []) if (o.type === 'signfield')
    fields.push({ id: o.id, page: Number(p), signer: o.signer, kind: o.kind, x: o.x, y: o.y, w: o.w, h: o.h, label: o.label, required: o.required !== false, options: o.options });
  if (!fields.length) { toast('Click on the page to add at least one box first', true); return; }
  const missing = d.signers.filter((_, i) => !fields.some((f) => f.signer === i));
  if (missing.length) { toast(`${missing.map((m) => m.name).join(', ')} ${missing.length > 1 ? 'have' : 'has'} no boxes yet. Add one, or remove them in Edit signers.`, true); return; }
  const badChoice = fields.find((f) => (f.kind === 'dropdown' || f.kind === 'radio') && (f.options?.length || 0) < 2);
  if (badChoice) { toast('A dropdown or choose-one box needs at least two choices. Click it and type them.', true); return; }
  let emailReady = true;
  try { emailReady = (await api().esign('GET', 'settings')).emailReady; } catch { /* the server will say */ }
  const body = el('div');
  body.style.cssText = 'width:min(560px,88vw);display:flex;flex-direction:column;gap:8px;max-height:70vh;overflow:auto';
  body.innerHTML = `<p style="margin:0">PdfStudio will email a signing link ${d.ordered !== false ? 'to each person <b>in this order</b>' : 'to everyone <b>at the same time</b>'}:</p>
    <ol style="margin:6px 0;padding-left:22px">${d.signers.map((s, i) => `<li><b>${esc(s.name)}</b> &lt;${esc(s.email)}&gt;: ${fields.filter((f) => f.signer === i).length} box(es)${s.accessCode ? ' · access code' : ''}${s.emailCode ? ' · emailed code' : ''}</li>`).join('')}</ol>
    ${d.copies?.length ? `<p style="margin:0">Copy of the finished PDF to: ${d.copies.map((c) => esc(c.name)).join(', ')}</p>` : ''}
    ${emailReady ? '' : '<div class="hint" style="background:var(--panel2);padding:8px 10px;border-radius:8px">Email is not set up yet, so nothing will be emailed. After sending, open Signing requests and use Copy link to send each person their link yourself. (The owner can set up email under Sign, E-signature settings.)</div>'}
    <div class="row"><label class="wide">Your name (shown to signers)</label><input id="frm" placeholder="Your name or company"></div>
    <div class="row"><label class="wide">Email me when everyone has signed</label><input id="ntf" type="email" placeholder="your email"></div>
    <div class="row"><label class="wide">Deadline (days from today)</label><input id="dl" type="number" min="3" max="90" value="${d.deadlineDays || 30}" style="max-width:90px"><span class="hint">3 to 90</span></div>
    <div class="row"><label class="wide">Automatic reminders</label><select id="rm">${[[0, 'Off'], [1, 'Every day'], [2, 'Every 2 days'], [3, 'Every 3 days'], [7, 'Every week']].map(([v, n]) => `<option value="${v}" ${v === (d.reminderDays ?? 3) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
  const ntf = body.querySelector('#ntf') as HTMLInputElement, frm = body.querySelector('#frm') as HTMLInputElement, dl = body.querySelector('#dl') as HTMLInputElement, rmd = body.querySelector('#rm') as HTMLSelectElement;
  const me = await api().authStatus().catch(() => ({} as any));
  { const pr = await loadProfile(me.username || '', me.email || ''); ntf.value = pr.notifyEmail; frm.value = pr.fromName; }
  const ok = await modal(`Send "${d.title}"?`, body, [{ label: 'Back', value: 'cancel' }, { label: 'Send now', kind: 'primary', value: 'ok' }]);
  if (ok !== 'ok') return;
  const notifyEmail = ntf.value.trim().toLowerCase();
  const days = Math.trunc(Number(dl.value));
  d.deadlineDays = days; d.reminderDays = Number(rmd.value);
  try { localStorage.setItem('pdfstudio.esignFrom', frm.value.trim()); if (EMAIL_OK.test(notifyEmail)) localStorage.setItem('pdfstudio.esignNotify', notifyEmail); } catch { /* none */ }
  if (!EMAIL_OK.test(notifyEmail)) { toast('Type your real email address, so you are told when everyone has signed', true); return send(app); }
  if (!(days >= 3 && days <= 90)) { toast('The deadline must be between 3 and 90 days', true); return send(app); }
  const fromName = frm.value.trim();
  if (!fromName) { toast('Type your name, so the signers know who sent it', true); return send(app); }
  void saveProfile({ fromName, notifyEmail });
  try {
    app.editor.select(null);
    toast('Sending…');
    const { bytes } = await buildPdf(t);
    const thumb = await thumbOf(bytes);
    const meta = {
      title: d.title, message: d.message, fileName: t.name, signers: d.signers, copies: d.copies || [], fields, notifyEmail, fromName: fromName || me.username || '',
      ordered: d.ordered !== false, deadlineDays: days, reminderDays: d.reminderDays, draftId: d.draftId, thumb,
    };
    const res = await api().esignCreate(meta, bytes) as Req;
    void recordUsed([...d.signers, ...(d.copies || [])], getSavePref()).catch(() => { /* contacts are a convenience only */ });
    // the boxes were only for sending: remove them from the open document
    t.push();
    for (const k of Object.keys(t.objects)) t.objects[Number(k)] = (t.objects[Number(k)] || []).filter((o) => o.type !== 'signfield');
    app.editor.esign = null; app.editor.setTool('select'); app.editor.refresh();
    const sent = res.signers.filter((s) => s.status === 'sent');
    const failed = sent.filter((s) => !s.emailedAt);
    if (failed.length) toast(`Sent, but the email to ${failed.map((s) => s.email).join(', ')} did not go out. Use "Copy link" in Signing requests.`, true);
    else toast(`Sent. ${res.ordered ? `${res.signers[0].name} is first.` : `${res.signers.length} signer${res.signers.length > 1 ? 's were' : ' was'} emailed.`} Track it under Sign → Signing requests.`);
    void requestsPanel(app);
  } catch (e) { toast(`Could not send: ${cleanErr(e)}`, true); }
}

// ---------------- the dashboard ----------------
const STATUS: Record<string, string> = { draft: 'Draft', sent: 'Out for signature', completed: 'Completed', declined: 'Declined', voided: 'Voided', expired: 'Expired' };
const BADGE: Record<string, string> = { draft: '#6b7280', sent: '#b7791f', completed: '#1d8a4e', declined: '#c0392b', voided: '#6b7280', expired: '#c26a1a' };
const SIGNER_STATUS: Record<string, string> = { draft: 'Not sent yet', waiting: 'Not their turn yet', sent: 'Invited, not opened', viewed: 'Opened', signed: 'Signed', declined: 'Declined' };

function badge(status: string) { return `<span class="esd-badge" style="background:${BADGE[status] || '#6b7280'}">${esc(STATUS[status] || status)}</span>`; }
const subline = (r: Req) => {
  if (r.status === 'sent') return r.waitingOn.length ? `Waiting on ${r.waitingOn.join(', ')}` : 'Waiting for signatures';
  if (r.status === 'completed') return r.finalizedAt ? `Completed ${day(r.completedAt)}` : 'Everyone signed. Finishing the signed copy…';
  if (r.status === 'declined') return `Declined by ${r.signers.find((s) => s.status === 'declined')?.name || 'a signer'}`;
  if (r.status === 'voided') return `Voided ${day(r.voidedAt)}`;
  if (r.status === 'expired') return `Deadline passed ${day(r.expiresAt)}`;
  return 'Not sent yet';
};

let blobCache = new Map<string, string>();
async function loadThumb(path: string, img: HTMLImageElement) {
  try {
    let u = blobCache.get(path);
    if (!u) { u = URL.createObjectURL(new Blob([(await api().esignBytes(path)) as BlobPart], { type: 'image/jpeg' })); blobCache.set(path, u); }
    img.src = u; img.style.display = '';
  } catch { /* no picture yet */ }
}

export async function requestsPanel(app: App): Promise<void> {
  const body = el('div');
  body.style.cssText = 'width:min(1000px,92vw);max-height:72vh;overflow:auto;display:flex;flex-direction:column;gap:10px';
  let closeIt: ((v: string) => void) | null = null;
  const close = (v: string) => closeIt?.(v);
  let all: Req[] = []; let emailReady = true;
  let q = '', filter = 'all';

  const detail = async (id: string) => {
    body.replaceChildren(el('div', 'hint', {}, 'Loading…'));
    let r: Req;
    try { r = await api().esign('GET', `requests/${id}`) as Req; } catch (e) { toast(cleanErr(e), true); return void list(); }
    body.replaceChildren(detailView(app, r, { back: () => void list(true), close, reload: () => void detail(id), openDraft: () => { close('x'); void openDraft(app, r); } }));
  };

  const list = async (refetch = false) => {
    if (refetch || !all.length) {
      body.replaceChildren(el('div', 'hint', {}, 'Loading…'));
      try { const j = await api().esign('GET', 'requests'); all = j.requests; emailReady = j.emailReady; }
      catch (e) { body.replaceChildren(el('div', 'hint', {}, esc(`Could not load: ${cleanErr(e)}`))); return; }
    }
    body.replaceChildren();
    const bar = el('div'); bar.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;position:sticky;top:0;background:var(--panel);padding-bottom:6px;z-index:2';
    const search = el('input', '', { type: 'search', placeholder: 'Search by title or person…', value: q }) as HTMLInputElement; search.style.cssText = 'flex:1;min-width:180px;padding:7px 10px';
    const sel = el('select') as HTMLSelectElement; sel.style.cssText = 'padding:7px 8px';
    sel.innerHTML = '<option value="all">All</option>' + Object.entries(STATUS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
    sel.value = filter;
    const tb = el('button', 'btn', {}, 'Templates…'); tb.onclick = () => { close('x'); void templatesPanel(app); };
    const sb = el('button', 'btn', {}, 'E-signature settings…'); sb.onclick = () => { close('x'); void settingsPanel(app); };
    bar.append(search, sel, tb, sb);
    body.appendChild(bar);
    if (!emailReady) body.appendChild(el('div', 'hint', {}, 'Email sending is not set up yet, so use "Copy link" to send each person their link yourself. The owner can set it up under E-signature settings.'));
    const grid = el('div'); grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px';
    body.appendChild(grid);
    const paint = () => {
      q = search.value.trim().toLowerCase(); filter = sel.value;
      grid.replaceChildren();
      const shown = all.filter((r) => (filter === 'all' || r.status === filter) && (!q || r.title.toLowerCase().includes(q) || r.signers.some((s) => (s.name + ' ' + s.email).toLowerCase().includes(q)) || (r.copies || []).some((c) => (c.name + ' ' + c.email).toLowerCase().includes(q))));
      if (!all.length) { grid.replaceChildren(el('div', 'hint', {}, 'Nothing sent yet. Open a PDF, then Sign → Send for others to sign.')); return; }
      if (!shown.length) { grid.replaceChildren(el('div', 'hint', {}, 'No requests match.')); return; }
      for (const r of shown) {
        const card = el('div', 'esd-card'); card.tabIndex = 0; card.setAttribute('role', 'button');
        const img = el('img', 'esd-thumb', { alt: '' }) as HTMLImageElement; img.style.display = 'none';
        const ph = el('div', 'esd-thumb ph', {}, '\u{1F4C4}');
        const info = el('div', 'esd-info');
        info.innerHTML = `<div class="esd-title">${esc(r.title)}</div>${badge(r.status)}<div class="esd-sub">${esc(subline(r))}</div><div class="esd-sub">${r.status === 'draft' ? 'Draft' : 'Sent ' + esc(day(r.createdAt))}${r.status === 'sent' && r.expiresAt ? ' · due ' + esc(day(r.expiresAt)) : ''}</div>`;
        card.append(img, ph, info);
        card.onclick = () => void detail(r.id);
        card.onkeydown = (e) => { if (e.key === 'Enter') void detail(r.id); };
        grid.appendChild(card);
        if (r.hasThumb) void loadThumb(`requests/${r.id}/thumb`, img).then(() => { if (img.style.display === '') ph.remove(); });
        else lazyThumbs.push({ id: r.id, img, ph });
      }
      void fillThumbs();
    };
    const lazyThumbs: { id: string; img: HTMLImageElement; ph: HTMLElement }[] = [];
    // older requests have no picture yet: make one once and keep it on the server
    const fillThumbs = async () => {
      for (const t of lazyThumbs.splice(0, 8)) {
        try {
          if (!t.img.isConnected) continue;
          const u = await thumbOf(await api().esignBytes(`requests/${t.id}/original`));
          if (!u) continue;
          t.img.src = u; t.img.style.display = ''; t.ph.remove();
          void api().esign('PUT', `requests/${t.id}/thumb`, { thumb: u }).catch(() => { /* retry next time */ });
        } catch { /* skip */ }
      }
    };
    search.oninput = paint; sel.onchange = paint;
    paint();
  };
  void list();
  const p = modal('Signing requests', body, [{ label: 'Refresh', value: 'refresh' }, { label: 'Close', kind: 'primary', value: 'close' }]);
  closeIt = (v) => { (document.querySelector('.modal-bg:last-child .modal') as any)?._done?.(v); };
  if ((await p) === 'refresh') return requestsPanel(app);
}

function detailView(app: App, r: Req, h: { back: () => void; close: (v: string) => void; reload: () => void; openDraft: () => void }): HTMLElement {
  const root = el('div'); root.style.cssText = 'display:flex;flex-direction:column;gap:10px;color:var(--text)';
  const back = el('button', 'btn', {}, '← All requests'); back.style.alignSelf = 'flex-start'; back.onclick = h.back;
  const head = el('div');
  head.innerHTML = `<div style="font-size:18px;font-weight:700">${esc(r.title)}</div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:4px">${badge(r.status)}<span class="hint">${esc(subline(r))}</span></div>
    <div class="hint" style="margin-top:4px">${r.status === 'draft' ? 'Draft made ' : 'Sent '}${esc(when(r.createdAt))} · ${r.ordered ? 'people sign in order' : 'everyone at the same time'}${r.expiresAt && r.status !== 'completed' ? ` · deadline ${esc(day(r.expiresAt))}` : ''}${r.reminderDays && r.status === 'sent' ? ` · reminders every ${r.reminderDays} day${r.reminderDays > 1 ? 's' : ''}` : ''}</div>`;
  root.append(back, head);
  if (r.status === 'voided' && r.voidReason) root.appendChild(el('div', 'hint', {}, esc(`Reason: ${r.voidReason}`)));
  if (r.finalizeError && r.status === 'completed' && !r.finalizedAt) root.appendChild(el('div', 'hint', {}, esc(`The signed copy is not finished yet (${r.finalizeError}). It is tried again automatically; or press Finish now.`)));

  // people
  const people = el('div'); people.style.cssText = 'display:flex;flex-direction:column;gap:6px';
  for (const s of r.signers) {
    const line = el('div'); line.style.cssText = 'border:1px solid var(--line);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:4px';
    const extra = s.status === 'signed' ? ` ${when(s.signedAt)}` : s.status === 'declined' ? `${s.declineReason ? `: ${s.declineReason}` : ''}` : s.emailError && s.status !== 'waiting' ? ` (email failed: ${s.emailError})` : '';
    line.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span style="width:10px;height:10px;border-radius:50%;background:${SIGNER_COLORS[s.idx % SIGNER_COLORS.length]}"></span><b style="flex:1;min-width:150px">${r.ordered ? `${s.idx + 1}. ` : ''}${esc(s.name)} <span style="font-weight:400" class="hint">&lt;${esc(s.email)}&gt;</span></b><small>${esc((SIGNER_STATUS[s.status] || s.status) + extra)}</small></div>
      <div class="hint">Identity check: ${esc(s.idMethod || 'Email link only')}${s.status === 'signed' ? ` · IP ${esc(s.ip || '-')} · ${esc(s.browser || 'browser unknown')}` : ''}</div>`;
    if (r.status === 'sent' && (s.status === 'sent' || s.status === 'viewed')) {
      const acts = el('div'); acts.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
      const cp = el('button', 'btn', {}, 'Copy link'); cp.style.padding = '3px 8px';
      cp.onclick = async () => { try { await navigator.clipboard.writeText(s.link); toast(`Link for ${s.name} copied. Only send it to them.`); } catch { await modal('Signing link', `<input value="${esc(s.link)}" style="width:100%" readonly>`, [{ label: 'Close', value: 'x' }]); } };
      const rm = el('button', 'btn', {}, 'Remind now'); rm.style.padding = '3px 8px';
      rm.onclick = async () => { try { const j = await api().esign('POST', `requests/${r.id}/remind`, { signerId: s.id }); const x = j.results?.[0]; toast(x?.ok ? `Reminder sent to ${s.email}` : `Not sent: ${x?.error || 'unknown'}`, !x?.ok); } catch (e) { toast(cleanErr(e), true); } };
      acts.append(cp, rm); line.appendChild(acts);
    }
    people.appendChild(line);
  }
  root.appendChild(people);
  if (r.copies?.length) root.appendChild(el('div', 'hint', {}, esc('Gets a copy at the end: ' + r.copies.map((c) => `${c.name} <${c.email}>`).join(', '))));

  // deadline + reminders (while it is out)
  if (r.status === 'sent' || r.status === 'expired') {
    const row = el('div'); row.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--panel2);border-radius:8px;padding:8px 10px';
    const dl = el('input', '', { type: 'number', min: '3', max: '90', value: String(Math.max(3, Math.min(90, r.expiresAt ? Math.ceil((r.expiresAt - Date.now()) / 86400000) : 30))) }) as HTMLInputElement; dl.style.width = '70px';
    const rd = el('select') as HTMLSelectElement;
    rd.innerHTML = [[0, 'Off'], [1, 'Every day'], [2, 'Every 2 days'], [3, 'Every 3 days'], [7, 'Every week']].map(([v, n]) => `<option value="${v}" ${v === r.reminderDays ? 'selected' : ''}>${n}</option>`).join('');
    const sv = el('button', 'btn', {}, r.status === 'expired' ? 'Give more time' : 'Save');
    sv.onclick = async () => { try { await api().esign('POST', `requests/${r.id}/settings`, { deadlineDays: Number(dl.value), reminderDays: Number(rd.value) }); toast(r.status === 'expired' ? 'Reopened with a new deadline' : 'Saved'); h.reload(); } catch (e) { toast(cleanErr(e), true); } };
    row.append(el('span', '', {}, 'Deadline: days from today'), dl, el('span', '', {}, 'Reminders'), rd, sv);
    root.appendChild(row);
  }

  // buttons
  const acts = el('div'); acts.style.cssText = 'display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap';
  if (r.finalizedAt) {
    const op = el('button', 'btn primary', {}, 'Open signed PDF'); op.onclick = async () => { h.close('x'); await openFinal(app, r); };
    const dl = el('button', 'btn', {}, 'Download'); dl.onclick = async () => { try { download(await api().esignBytes(`requests/${r.id}/final`), signedName(r)); } catch (e) { toast(cleanErr(e), true); } };
    acts.append(op, dl);
  }
  if (r.status === 'completed' && !r.finalizedAt) {
    const fn = el('button', 'btn primary', {}, 'Finish now'); fn.onclick = async () => { try { toast('Building the signed copy…'); await api().esign('POST', `requests/${r.id}/final`); toast('Done. Everyone was emailed the signed copy.'); h.reload(); } catch (e) { toast(cleanErr(e), true); } };
    acts.appendChild(fn);
  }
  if (r.status === 'draft') {
    const op = el('button', 'btn primary', {}, 'Open draft and send…'); op.onclick = h.openDraft;
    const dd = el('button', 'btn danger', {}, 'Delete draft');
    dd.onclick = async () => { if ((await modal('Delete this draft?', 'Nothing was sent. The draft is removed.', [{ label: 'Keep it', value: 'no' }, { label: 'Delete', kind: 'danger', value: 'yes' }])) !== 'yes') return; try { await api().esign('DELETE', `requests/${r.id}`); toast('Draft deleted'); h.back(); } catch (e) { toast(cleanErr(e), true); } };
    acts.append(op, dd);
  }
  if (r.status === 'sent') {
    const rall = el('button', 'btn', {}, 'Remind everyone waiting');
    rall.onclick = async () => { try { const j = await api().esign('POST', `requests/${r.id}/remind`, {}); const ok = j.results.filter((x: any) => x.ok).length; toast(ok ? `Reminder sent to ${ok} ${ok > 1 ? 'people' : 'person'}` : (j.results[0]?.error || 'Nobody to remind'), !ok); } catch (e) { toast(cleanErr(e), true); } };
    acts.appendChild(rall);
  }
  if (r.status !== 'draft') {
    const st = el('button', 'btn', {}, 'Save as template…'); st.onclick = () => void saveTemplate(r);
    acts.appendChild(st);
  }
  if (r.status === 'sent' || r.status === 'expired' || r.status === 'declined') {
    const vd = el('button', 'btn danger', {}, 'Void request');
    vd.onclick = async () => {
      const box = el('div'); box.innerHTML = '<p style="margin:0">The signing links stop working and people who were asked to sign are told. This cannot be undone.</p><input placeholder="Reason (optional)" style="width:100%">';
      if ((await modal('Void this request?', box, [{ label: 'Keep it', value: 'no' }, { label: 'Void request', kind: 'danger', value: 'yes' }])) !== 'yes') return;
      try { await api().esign('POST', `requests/${r.id}/void`, { reason: (box.querySelector('input') as HTMLInputElement).value }); toast('Voided'); h.reload(); } catch (e) { toast(cleanErr(e), true); }
    };
    acts.appendChild(vd);
  }
  if (acts.childElementCount) root.appendChild(acts);

  // history
  const hist = el('details'); hist.style.cssText = 'border-top:1px solid var(--line);padding-top:8px';
  hist.innerHTML = `<summary style="cursor:pointer;font-weight:600">History (${r.events?.length || 0})</summary>`;
  const ul = el('div'); ul.style.cssText = 'display:flex;flex-direction:column;gap:3px;margin-top:6px;font-size:12.5px';
  for (const e of r.events || []) ul.appendChild(el('div', '', {}, `<span class="hint">${esc(when(e.at))}</span> ${e.who ? '<b>' + esc(e.who) + '</b>: ' : ''}${esc(e.what)}${e.ip ? ` <span class="hint">(IP ${esc(e.ip)})</span>` : ''}`));
  const chk = el('button', 'btn', {}, 'Check the history has not been changed'); chk.style.cssText = 'align-self:flex-start;margin-top:6px;padding:4px 10px';
  chk.onclick = async () => { try { const j = await api().esign('GET', `requests/${r.id}/audit`); toast(j.chain.ok ? `History is intact (${j.chain.count} entries, each locked to the one before)` : `History was changed: ${j.chain.why}`, !j.chain.ok); } catch (e) { toast(cleanErr(e), true); } };
  hist.append(ul, chk); root.appendChild(hist);
  if (r.finalizedAt) root.appendChild(el('div', 'hint', {}, `Signed PDF fingerprint (SHA-256): ${esc(r.finalHash || '')}. Anyone can check a copy at trivedipos.com/pdfstudio/verify`));
  return root;
}

const signedName = (r: Req) => `${(r.fileName || r.title || 'document').replace(/\.pdf$/i, '')} (signed).pdf`;

async function openFinal(app: App, r: Req) {
  try {
    const bytes = await api().esignBytes(`requests/${r.id}/final`);
    const { DocTab } = await import('./doc');
    await app.addTab(await DocTab.create(bytes, null, signedName(r)));
    toast('This is the signed copy. Use Save As or Cloud to keep it.');
  } catch (e) { toast(cleanErr(e), true); }
}

// Opens a draft (made from a template) in the editor with its boxes placed, ready to look over and send
async function openDraft(app: App, r: Req) {
  try {
    const bytes = await api().esignBytes(`requests/${r.id}/original`);
    const { DocTab } = await import('./doc');
    const tab = await DocTab.create(bytes, null, r.fileName || 'document.pdf');
    for (const f of r.fields) {
      const o: SignFieldObj = { id: f.id, type: 'signfield', kind: f.kind, signer: f.signer, label: f.label, x: f.x, y: f.y, w: f.w, h: f.h, required: f.required !== false, options: f.options };
      (tab.objects[f.page] = tab.objects[f.page] || []).push(o);
    }
    await app.addTab(tab);
    app.editor.esign = { title: r.title, message: r.message, signers: r.signers.map((s) => ({ name: s.name, email: s.email })), copies: (r.copies || []).map((c) => ({ name: c.name, email: c.email })), cur: 0, kind: 'signature', ordered: r.ordered, deadlineDays: r.deadlineDays, reminderDays: r.reminderDays, draftId: r.id };
    app.editor.setTool('signfield'); app.editor.refresh(); app.editor.buildOptions();
    toast('Check the boxes and signers, then press Send…');
  } catch (e) { toast(cleanErr(e), true); }
}

// ---------------- templates ----------------
async function saveTemplate(r: Req) {
  const box = el('div'); box.style.cssText = 'display:flex;flex-direction:column;gap:8px;width:min(460px,86vw)';
  box.innerHTML = `<p style="margin:0">A template keeps the document, the boxes and the signing order, with <b>roles instead of names</b>. When you use it, you say who signs.</p>
    <div class="row"><label>Name</label><input id="tn" value="${esc(r.title)}"></div>
    ${r.signers.map((s, i) => `<div class="row"><label>Role ${i + 1}</label><input class="rl" value="Signer ${i + 1}" maxlength="60"></div>`).join('')}`;
  if ((await modal('Save as template', box, [{ label: 'Cancel', value: 'cancel' }, { label: 'Save template', kind: 'primary', value: 'ok' }])) !== 'ok') return;
  try {
    await api().esign('POST', `requests/${r.id}/save-template`, { name: (box.querySelector('#tn') as HTMLInputElement).value, roles: [...box.querySelectorAll('.rl')].map((x) => (x as HTMLInputElement).value) });
    toast('Template saved. Find it under Signing requests → Templates.');
  } catch (e) { toast(cleanErr(e), true); }
}

export async function templatesPanel(app: App): Promise<void> {
  const body = el('div'); body.style.cssText = 'width:min(760px,90vw);max-height:68vh;overflow:auto;display:flex;flex-direction:column;gap:10px';
  let closeIt: ((v: string) => void) | null = null;
  const render = async () => {
    body.replaceChildren(el('div', 'hint', {}, 'Loading…'));
    let tpls: Tpl[];
    try { tpls = (await api().esign('GET', 'templates')).templates; } catch (e) { body.replaceChildren(el('div', 'hint', {}, esc(`Could not load: ${cleanErr(e)}`))); return; }
    body.replaceChildren();
    if (!tpls.length) { body.appendChild(el('div', 'hint', {}, 'No templates yet. Open a request under Signing requests and press "Save as template".')); return; }
    const grid = el('div'); grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px'; body.appendChild(grid);
    for (const t of tpls) {
      const card = el('div', 'esd-card'); card.style.cursor = 'default';
      const img = el('img', 'esd-thumb', { alt: '' }) as HTMLImageElement; img.style.display = 'none';
      const ph = el('div', 'esd-thumb ph', {}, '\u{1F4C4}');
      const info = el('div', 'esd-info');
      info.innerHTML = `<div class="esd-title">${esc(t.name)}</div><div class="esd-sub">${t.roles.map((x) => esc(x.name)).join(' → ')}</div><div class="esd-sub">${t.fields.length} box(es) · ${t.ordered ? 'in order' : 'all at once'}</div>`;
      const use = el('button', 'btn primary', {}, 'Use template'); use.style.cssText = 'margin-top:6px;align-self:flex-start';
      use.onclick = async () => { closeIt?.('x'); await useTemplate(app, t); };
      const del = el('button', 'btn', {}, 'Delete'); del.style.cssText = 'margin-top:6px;margin-left:6px;padding:6px 10px';
      del.onclick = async () => { if ((await modal('Delete template?', `"${t.name}" will be removed. Requests already sent are not affected.`, [{ label: 'Keep', value: 'no' }, { label: 'Delete', kind: 'danger', value: 'yes' }])) !== 'yes') return; try { await api().esign('DELETE', `templates/${t.id}`); void render(); } catch (e) { toast(cleanErr(e), true); } };
      const brow = el('div'); brow.append(use, del); info.appendChild(brow);
      card.append(img, ph, info); grid.appendChild(card);
      if (t.hasThumb) void loadThumb(`templates/${t.id}/thumb`, img).then(() => { if (img.style.display === '') ph.remove(); });
    }
  };
  void render();
  const p = modal('Templates', body, [{ label: 'Signing requests', value: 'list' }, { label: 'Close', kind: 'primary', value: 'close' }]);
  closeIt = (v) => { (document.querySelector('.modal-bg:last-child .modal') as any)?._done?.(v); };
  if ((await p) === 'list') return requestsPanel(app);
}

async function useTemplate(app: App, t: Tpl) {
  const box = el('div'); box.style.cssText = 'display:flex;flex-direction:column;gap:8px;width:min(560px,88vw);max-height:66vh;overflow:auto';
  box.append(el('div', '', {}, `Who is signing "${esc(t.name)}" this time?`));
  let contacts: Contact[] = []; void loadContacts().then((l) => { contacts = l; });
  const hooks: ReturnType<typeof attachSuggest>[] = [];
  const rows = t.roles.map((role, i) => {
    const r = el('div', 'row'); r.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap';
    const dot = el('span'); dot.style.cssText = `width:12px;height:12px;border-radius:50%;flex:none;background:${SIGNER_COLORS[i % SIGNER_COLORS.length]}`;
    const lb = el('b', '', {}, esc(role.name)); lb.style.cssText = 'min-width:90px;color:var(--text)';
    const name = el('input', '', { placeholder: 'Full name' }) as HTMLInputElement; name.style.cssText = 'flex:1;min-width:130px';
    const email = el('input', '', { placeholder: 'Email', type: 'email' }) as HTMLInputElement; email.style.cssText = 'flex:1.4;min-width:170px';
    r.append(dot, lb, name, email); box.appendChild(r);
    hooks.push(attachSuggest([name, email], () => contacts, () => new Set(), (c) => { name.value = c.name; email.value = c.email; }));
    return { name, email };
  });
  const title = el('input', '', { value: t.title || t.name }) as HTMLInputElement;
  const tr = el('div', 'row'); tr.append(el('label', '', {}, 'Subject'), title); box.appendChild(tr);
  const r = await modal('Use template', box, [{ label: 'Cancel', value: 'cancel' }, { label: 'Make draft', kind: 'primary', value: 'ok' }]);
  hooks.forEach((h) => h.destroy());
  if (r !== 'ok') return;
  const people = rows.map((x) => ({ name: x.name.value.trim(), email: x.email.value.trim().toLowerCase() }));
  const bad = people.find((x) => !x.name || !EMAIL_OK.test(x.email));
  if (bad) { toast('Type a name and a real email for every role', true); return useTemplate(app, t); }
  try {
    const draft = await api().esign('POST', `templates/${t.id}/use`, { people, title: title.value.trim() }) as Req;
    void recordUsed(people, getSavePref()).catch(() => { /* convenience only */ });
    await openDraft(app, draft);
  } catch (e) { toast(cleanErr(e), true); }
}

// ---------------- owner settings: email + branding ----------------
async function logoFrom(file: File): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 240 / bmp.width, 120 / bmp.height);
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const u = c.toDataURL('image/png');
    return u.length <= 180 * 1024 ? u : c.toDataURL('image/jpeg', 0.85);
  } catch { return null; }
}

export async function settingsPanel(app: App): Promise<void> {
  let s: any;
  try { s = await api().esign('GET', 'settings'); } catch (e) { toast(cleanErr(e), true); return; }
  const body = el('div'); body.style.cssText = 'width:min(600px,90vw);max-height:70vh;overflow:auto;display:flex;flex-direction:column;gap:10px;color:var(--text)';
  if (!s.isOwner) {
    body.innerHTML = `<p style="margin:0">Only the owner can change these settings.</p><p style="margin:0">${s.emailReady ? 'Email is set up: signers get their links by email.' : 'Email is not set up yet. Until the owner sets it up, use "Copy link" on each request to send people their link yourself.'}</p>`;
    await modal('E-signature settings', body, [{ label: 'Close', kind: 'primary', value: 'close' }]);
    return;
  }
  const mail = s.email || {}, brand = s.brand || {};
  const h = (t: string) => { const x = el('div', '', {}, esc(t)); x.style.cssText = 'font-weight:700;font-size:15px;margin-top:6px'; return x; };
  const status = el('div', 'hint');
  const showStatus = (st: any) => {
    const lt = st?.email?.lastTest;
    status.innerHTML = st.emailReady ? `Email is <b>on</b>: signing emails go out from ${esc(st.email.user)}.${lt ? ` Last test: ${lt.ok ? 'worked' : 'failed (' + esc(lt.error) + ')'} ${esc(when(lt.at))}.` : ' Press "Send a test email" to check it.'}` : 'Email is <b>off</b>. People can still sign: use "Copy link" on each request.';
  };
  showStatus(s);
  const gm = el('input', '', { type: 'email', placeholder: 'yourname@gmail.com', value: mail.user || '', autocomplete: 'off' }) as HTMLInputElement;
  const pw = el('input', '', { type: 'password', placeholder: mail.hasPassword ? 'Saved. Type only to change it.' : 'App password (16 letters)', autocomplete: 'new-password' }) as HTMLInputElement;
  const row = (l: string, i: HTMLElement) => { const r = el('div', 'row'); r.append(el('label', '', {}, l), i); return r; };
  const save = el('button', 'btn primary', {}, 'Save email settings'), test = el('button', 'btn', {}, 'Send a test email'), off = el('button', 'btn', {}, 'Turn email off');
  const brow = el('div'); brow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap'; brow.append(save, test, off);
  save.onclick = async () => { try { s = await api().esign('PUT', 'settings/email', { email: gm.value.trim(), password: pw.value }); pw.value = ''; pw.placeholder = 'Saved. Type only to change it.'; showStatus(s); toast('Saved. Press "Send a test email" to check it.'); } catch (e) { toast(cleanErr(e), true); } };
  test.onclick = async () => { try { toast('Sending a test…'); const j = await api().esign('POST', 'settings/test', {}); toast(`Test email sent to ${j.to}. Check that inbox.`); s = await api().esign('GET', 'settings'); showStatus(s); } catch (e) { toast(cleanErr(e), true); s = await api().esign('GET', 'settings').catch(() => s); showStatus(s); } };
  off.onclick = async () => { try { s = await api().esign('DELETE', 'settings/email'); gm.value = ''; showStatus(s); toast('Email is off'); } catch (e) { toast(cleanErr(e), true); } };
  const how = el('details'); how.style.cssText = 'font-size:13px';
  how.innerHTML = `<summary style="cursor:pointer;color:var(--accent)">How to get a Gmail app password</summary><ol style="margin:6px 0;padding-left:20px;line-height:1.5"><li>Sign in to the Google account you want to send from.</li><li>Turn on 2-Step Verification (Google Account → Security), if it is not on.</li><li>Open <b>myaccount.google.com/apppasswords</b>, type a name such as "PdfStudio", and press Create.</li><li>Google shows 16 letters. Type them above (spaces do not matter). Your normal Gmail password will not work here.</li></ol>`;
  // branding
  const org = el('input', '', { placeholder: 'Your company name', value: brand.orgName || '', maxlength: '80' }) as HTMLInputElement;
  const col = el('input', '', { type: 'color', value: brand.color || '#5b3df0' }) as HTMLInputElement; col.style.cssText = 'width:60px;height:34px;padding:2px;flex:none';
  const logoImg = el('img', '', { alt: 'Logo' }) as HTMLImageElement; logoImg.style.cssText = `max-height:48px;max-width:200px;display:${brand.hasLogo ? '' : 'none'};background:#fff;border:1px solid var(--line);border-radius:6px;padding:3px`;
  if (brand.logoUrl) logoImg.src = brand.logoUrl;
  let newLogo: string | null | undefined;
  const file = el('input', '', { type: 'file', accept: 'image/png,image/jpeg,image/webp' }) as HTMLInputElement;
  file.onchange = async () => { const f = file.files?.[0]; if (!f) return; const u = await logoFrom(f); if (!u) { toast('Could not read that picture', true); return; } newLogo = u; logoImg.src = u; logoImg.style.display = ''; };
  const rmLogo = el('button', 'btn', {}, 'Remove logo'); rmLogo.onclick = () => { newLogo = null; logoImg.style.display = 'none'; };
  const saveBrand = el('button', 'btn primary', {}, 'Save branding');
  saveBrand.onclick = async () => { try { const b: any = { orgName: org.value.trim(), color: col.value }; if (newLogo !== undefined) b.logo = newLogo; s = await api().esign('PUT', 'settings/brand', b); newLogo = undefined; toast('Branding saved'); } catch (e) { toast(cleanErr(e), true); } };
  const lrow = el('div'); lrow.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap'; lrow.append(logoImg, file, rmLogo);
  const seal = s.seal?.ready ? `The digital seal is ready (made ${esc(when(s.seal.createdAt))}). Fingerprint: ${esc(s.seal.fingerprint.slice(0, 32))}…` : 'The digital seal is made automatically when the first document is finished.';
  body.append(h('Email'), el('div', 'hint', {}, 'Signing links, reminders and the finished PDF are emailed from your own Gmail address. The password is stored locked (encrypted) on the PdfStudio server, never in any file.'),
    status, row('Gmail address', gm), row('App password', pw), how, brow,
    h('Your name and logo on signing pages and emails'), row('Company name', org), row('Brand colour', col), lrow, saveBrand,
    h('Digital seal'), el('div', 'hint', {}, `${seal} It lets Adobe Reader show that a signed PDF was not changed. It is a self-made seal, so Adobe says the signer is "unknown": that is expected.`),
    h('Check a signed PDF'), el('div', 'hint', {}, 'Anyone can check a signed PDF at trivedipos.com/pdfstudio/verify (the file never leaves their device).'));
  await modal('E-signature settings', body, [{ label: 'Close', kind: 'primary', value: 'close' }]);
}
