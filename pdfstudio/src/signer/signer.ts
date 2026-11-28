// Public signing page: /pdfstudio/s/<token>. No account needed.
// Shows the document, lets the signer fill in only their own boxes (earlier signers' boxes are shown locked), then submits to the server.
import { pdfjsLib } from '../renderer/doc';
import { getSignature } from '../renderer/sign';
import { el, esc, modal, toast } from '../renderer/util';

type Kind = 'signature' | 'initials' | 'date' | 'text' | 'number' | 'checkbox' | 'dropdown' | 'radio';
interface Field { id: string; page: number; kind: Kind; x: number; y: number; w: number; h: number; label: string; required?: boolean; options?: string[] }
interface Locked { id: string; page: number; kind: Kind; x: number; y: number; w: number; h: number; label: string; value: string; tz?: string; by: string }
interface Brand { orgName: string; color: string; logoUrl: string }
interface Info {
  title: string; message: string; from: string; name: string; email: string; status: string; requestStatus: string; fields: Field[]; locked: Locked[];
  hasFinal: boolean; brand: Brand; expiresAt: number | null; ordered: boolean; waitingFor?: string[]; needsId?: { code: boolean; otp: boolean } | null;
}

const token = location.pathname.split('/').filter(Boolean).pop() || '';
const API = `/pdfstudio/api/esign/t/${token}`;
const main = document.getElementById('main')!;
const bar = document.getElementById('bar')!;
const values: Record<string, string | boolean> = {};
const adopted: { signature?: string; initials?: string } = {};
let info: Info;
let proof = '';
try { proof = sessionStorage.getItem('esign.proof.' + token) || ''; } catch { /* private window */ }

const base = (d: string) => new URL(`./${d}/`, location.href).href;
const hdrs = (extra: Record<string, string> = {}) => (proof ? { 'x-esign-proof': proof, ...extra } : extra);
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

function applyBrand(b?: Brand) {
  if (!b) return;
  if (/^#[0-9a-f]{6}$/i.test(b.color)) document.documentElement.style.setProperty('--accent', b.color);
  const nm = document.getElementById('brandName'), lg = document.getElementById('brandLogo') as HTMLImageElement, mk = document.getElementById('brandMark');
  if (b.logoUrl) { lg.src = b.logoUrl; lg.alt = b.orgName || ''; lg.classList.remove('hidden'); mk?.classList.add('hidden'); }
  if (b.orgName) nm!.textContent = b.orgName;
}

function card(icon: string, title: string, body: string) {
  bar.classList.add('hidden');
  main.innerHTML = `<div class="done-card"><div class="big">${icon}</div><h2>${esc(title)}</h2><p>${body}</p></div>`;
}

async function start() {
  let r: Response;
  try { r = await fetch(API, { cache: 'no-store', headers: hdrs() }); } catch { card('⚠️', 'Could not connect', 'Check your internet connection and reload this page.'); return; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { card('🔗', 'Link not valid', esc(j.error || 'This signing link is not valid. Ask the sender for a new one.')); return; }
  info = j as Info;
  applyBrand(info.brand);
  document.title = `Sign: ${info.title}`;
  const who = esc(info.from || 'The sender');
  const finalLink = info.hasFinal ? `<p><a class="btn primary" href="${API}/final">Download the signed PDF</a></p>` : '';
  switch (info.status) {
    case 'voided': case 'canceled': return card('🚫', 'Request canceled', `${who} canceled this signing request. You do not need to do anything.`);
    case 'expired': return card('⌛', 'The deadline has passed', `This document was due ${info.expiresAt ? esc(day(info.expiresAt)) : 'earlier'} and can no longer be signed. Ask ${who} to give you more time.`);
    case 'draft': return card('ℹ️', 'Not ready yet', `${who} has not sent this document yet.`);
    case 'signed': return card('✅', 'You already signed', `Thank you, ${esc(info.name)}. ${info.hasFinal ? 'Everyone has signed.' : 'You will get an email with the signed copy once everyone has signed.'}${finalLink}`);
    case 'declined': return card('✋', 'You declined', 'You declined to sign this document. Contact the sender if this was a mistake.');
    case 'waiting': return card('⏳', 'Not your turn yet', `${esc(info.waitingFor?.join(' and ') || 'Someone else')} must sign first. You will get an email as soon as it is your turn. You do not need to do anything now.`);
  }
  if (info.requestStatus !== 'sent') return card('ℹ️', 'Nothing to sign', 'This document is no longer waiting for signatures.');
  if (info.needsId && !info.fields.length) return idGate();
  return showDocument();
}

// ---- extra check that this is the right person (access code from the sender, and/or a code emailed to them) ----
function idGate() {
  bar.classList.add('hidden');
  const n = info.needsId!;
  main.innerHTML = `<div class="done-card" style="text-align:left"><h2 style="text-align:center">Confirm it is you</h2>
    <p>${esc(info.from || 'The sender')} asked for one more check before you can open <b>${esc(info.title)}</b>.</p>
    ${n.code ? '<label class="idl">Access code<input id="idCode" type="password" autocomplete="off" inputmode="text" placeholder="The code the sender gave you"></label>' : ''}
    ${n.otp ? '<div class="idl">Emailed code<div class="idrow"><input id="idOtp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6-digit code"><button class="btn" id="idSend" type="button">Email me a code</button></div><div class="muted" id="idHint"></div></div>' : ''}
    <p><button class="btn primary" id="idGo" type="button" style="width:100%">Continue</button></p><p class="muted" id="idErr" style="color:var(--danger)"></p></div>`;
  const err = document.getElementById('idErr')!;
  const send = document.getElementById('idSend') as HTMLButtonElement | null;
  if (send) send.onclick = async () => {
    send.disabled = true; err.textContent = '';
    try {
      const r = await fetch(`${API}/otp`, { method: 'POST', headers: hdrs() }); const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not send the code.');
      document.getElementById('idHint')!.textContent = `A code was emailed to ${j.to}. It works for 10 minutes.`;
      setTimeout(() => { send.disabled = false; send.textContent = 'Email me a new code'; }, 45000);
    } catch (e: any) { err.textContent = e.message; send.disabled = false; }
  };
  (document.getElementById('idGo') as HTMLButtonElement).onclick = async () => {
    err.textContent = '';
    const code = (document.getElementById('idCode') as HTMLInputElement | null)?.value || '';
    const otp = (document.getElementById('idOtp') as HTMLInputElement | null)?.value || '';
    try {
      const r = await fetch(`${API}/verify`, { method: 'POST', headers: hdrs({ 'content-type': 'application/json' }), body: JSON.stringify({ code, otp }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'That did not work.');
      proof = j.proof || '';
      try { sessionStorage.setItem('esign.proof.' + token, proof); } catch { /* private window */ }
      await start();
    } catch (e: any) { err.textContent = e.message; }
  };
}

async function showDocument() {
  const intro = el('div', 'intro');
  intro.innerHTML = `<h1>${esc(info.title)}</h1>
    <p><b>${esc(info.from || 'Someone')}</b> asked you, <b>${esc(info.name)}</b>, to sign this document.${info.expiresAt ? ` Please sign by ${esc(day(info.expiresAt))}.` : ''}</p>
    ${info.message ? `<p class="msg">${esc(info.message)}</p>` : ''}
    <p class="muted">Tap each yellow box to fill it in. When every required box is done, tick the agreement at the bottom and press <b>Finish</b>.</p>
    <p><button class="btn" id="dlBtn" type="button">Download the document first</button></p>`;
  main.replaceChildren(intro);
  (document.getElementById('dlBtn') as HTMLButtonElement).onclick = async () => {
    try {
      const r = await fetch(`${API}/pdf?download=1`, { headers: hdrs() }); if (!r.ok) throw new Error();
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `${info.title}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    } catch { toast('Could not download. Try again.', true); }
  };

  let pdf: any;
  try {
    const res = await fetch(`${API}/pdf`, { cache: 'no-store', headers: hdrs() });
    if (res.status === 403) { return idGate(); }
    if (!res.ok) throw new Error();
    const bytes = new Uint8Array(await res.arrayBuffer());
    pdf = await pdfjsLib.getDocument({ data: bytes, cMapUrl: base('cmaps'), cMapPacked: true, standardFontDataUrl: base('standard_fonts'), iccUrl: base('iccs'), wasmUrl: base('wasm') } as any).promise;
  } catch { card('⚠️', 'Could not open the document', 'Reload the page to try again.'); return; }

  const width = Math.min(main.clientWidth - 4, 900);
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = width / vp1.width;
    const vp = page.getViewport({ scale: scale * Math.min(2, window.devicePixelRatio || 1) });
    const wrap = el('div', 'page');
    wrap.style.width = `${vp1.width * scale}px`; wrap.style.height = `${vp1.height * scale}px`;
    const c = el('canvas') as HTMLCanvasElement;
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    wrap.appendChild(c);
    main.append(wrap, el('div', 'pnum', {}, `Page ${i + 1} of ${pdf.numPages}`));
    page.render({ canvas: c, viewport: vp } as any);
    for (const f of info.locked.filter((x) => x.page === i)) wrap.appendChild(lockedEl(f, scale));
    for (const f of info.fields.filter((x) => x.page === i)) wrap.appendChild(fieldEl(f, scale));
  }
  bar.classList.remove('hidden');
  update();
}

const boxCss = (f: { x: number; y: number; w: number; h: number }, scale: number) => `left:${f.x * scale}px;top:${f.y * scale}px;width:${f.w * scale}px;height:${f.h * scale}px;font-size:${Math.max(11, Math.min(16, f.h * scale * 0.55))}px`;

// what an earlier signer filled in: shown, not editable
function lockedEl(f: Locked, scale: number): HTMLElement {
  const e = el('div', `fld locked ${f.kind}`);
  e.style.cssText = boxCss(f, scale);
  e.title = `Filled in by ${f.by}`;
  if (f.kind === 'signature' || f.kind === 'initials') e.innerHTML = `<img src="${esc(f.value)}" alt="Signed by ${esc(f.by)}">`;
  else if (f.kind === 'checkbox') e.innerHTML = f.value === 'true' ? '<span class="tick">✔</span>' : '';
  else if (f.kind === 'date') { let t = f.value; try { t = new Date(f.value).toLocaleDateString('en-US', { timeZone: f.tz || undefined, year: 'numeric', month: 'short', day: 'numeric' }); } catch { /* raw */ } e.innerHTML = `<span class="dt">${esc(t)}</span>`; }
  else e.innerHTML = `<span class="dt">${esc(f.kind === 'radio' ? '● ' + f.value : f.value)}</span>`;
  return e;
}

const reqd = (f: Field) => f.required !== false && f.kind !== 'date';

function fieldEl(f: Field, scale: number): HTMLElement {
  const e = el('div', `fld ${f.kind}`);
  e.dataset.id = f.id;
  e.style.cssText = boxCss(f, scale);
  const opt = reqd(f) ? '' : ' (optional)';
  const label = f.kind === 'signature' ? 'Sign here' : f.kind === 'initials' ? 'Initials' : f.label || 'Type here';
  if (!reqd(f) && f.kind !== 'date') e.classList.add('optional');
  if (f.kind === 'date') {
    values[f.id] = 'now';
    e.classList.add('done');
    e.innerHTML = `<span class="dt">${esc(new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }))}</span>`;
    e.title = 'Filled in automatically with the date you sign';
    return e;
  }
  if (f.kind === 'text' || f.kind === 'number') {
    const inp = el('input', '', { type: 'text', placeholder: label + opt, 'aria-label': label, inputmode: f.kind === 'number' ? 'decimal' : 'text', maxlength: '300' }) as HTMLInputElement;
    if (f.kind === 'text' && /name/i.test(f.label || '')) inp.value = info.name;
    const sync = () => { const v = inp.value.trim(); if (v) values[f.id] = v; else delete values[f.id]; e.classList.toggle('done', !!v); update(); };
    inp.oninput = sync; e.appendChild(inp); sync();
    return e;
  }
  if (f.kind === 'checkbox') {
    const lab = el('label', 'chk'); const cb = el('input', '', { type: 'checkbox', 'aria-label': label }) as HTMLInputElement;
    lab.append(cb, el('span', '', {}, esc(f.label || '') + (opt ? `<i>${opt}</i>` : '')));
    cb.onchange = () => { if (cb.checked) values[f.id] = true; else delete values[f.id]; e.classList.toggle('done', cb.checked); update(); };
    e.appendChild(lab); return e;
  }
  if (f.kind === 'dropdown') {
    const sel = el('select', '', { 'aria-label': label }) as HTMLSelectElement;
    sel.innerHTML = `<option value="">${esc(label + opt)}</option>` + (f.options || []).map((o) => `<option>${esc(o)}</option>`).join('');
    sel.onchange = () => { if (sel.value) values[f.id] = sel.value; else delete values[f.id]; e.classList.toggle('done', !!sel.value); update(); };
    e.appendChild(sel); return e;
  }
  if (f.kind === 'radio') {
    const grp = el('div', 'rad'); grp.setAttribute('role', 'radiogroup'); grp.setAttribute('aria-label', label);
    const gid = 'r' + f.id;
    for (const o of f.options || []) {
      const l = el('label'); const r = el('input', '', { type: 'radio', name: gid, value: o }) as HTMLInputElement;
      r.onchange = () => { values[f.id] = o; e.classList.add('done'); update(); };
      l.append(r, el('span', '', {}, esc(o))); grp.appendChild(l);
    }
    e.appendChild(grp); return e;
  }
  e.innerHTML = `<span class="lbl">${label}${opt}</span>`;
  e.onclick = async () => {
    const kind = f.kind as 'signature' | 'initials';
    let url = values[f.id] ? null : adopted[kind] || null;
    if (!url) url = await getSignature(kind);
    if (!url) return;
    adopted[kind] = url; values[f.id] = url;
    e.classList.add('done');
    e.innerHTML = `<img src="${url}" alt="${label}"><span class="chg">change</span>`;
    update();
  };
  return e;
}

function missing(): Field[] { return info.fields.filter((f) => reqd(f) && !values[f.id]); }

function update() {
  const need = info.fields.filter(reqd);
  const left = missing().length, total = need.length;
  (document.getElementById('progTxt') as HTMLElement).textContent = left ? `${total - left} of ${total} required boxes done` : 'All required boxes done';
  (document.getElementById('nextBtn') as HTMLElement).classList.toggle('hidden', !left);
  const consent = (document.getElementById('consent') as HTMLInputElement).checked;
  (document.getElementById('finishBtn') as HTMLButtonElement).disabled = !!left || !consent;
}

function goNext() {
  const f = missing()[0]; if (!f) return;
  const e = document.querySelector(`.fld[data-id="${f.id}"]`) as HTMLElement | null;
  if (!e) return;
  e.scrollIntoView({ behavior: 'smooth', block: 'center' });
  e.classList.remove('pulse'); void e.offsetWidth; e.classList.add('pulse');
}

async function finish() {
  const btn = document.getElementById('finishBtn') as HTMLButtonElement;
  if (missing().length) { goNext(); return; }
  btn.disabled = true; btn.textContent = 'Sending…';
  try {
    const r = await fetch(`${API}/submit`, {
      method: 'POST', headers: hdrs({ 'content-type': 'application/json' }),
      body: JSON.stringify({ values, consent: true, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
    card('✅', 'Thank you, you are done', j.allDone
      ? 'Everyone has now signed. You will get an email with the signed copy shortly.'
      : 'Your signature was recorded. You will get an email with the signed copy once everyone has signed. You can close this page.');
    window.scrollTo(0, 0);
  } catch (e: any) {
    toast(e?.message || 'Could not send. Try again.', true);
    btn.disabled = false; btn.textContent = 'Finish';
  }
}

async function decline() {
  const box = el('div');
  box.innerHTML = '<p style="margin:0">If you decline, the sender is told and you will not be able to sign this document.</p><textarea rows="3" placeholder="Reason (optional)"></textarea>';
  const r = await modal('Decline to sign?', box, [{ label: 'Go back', value: 'cancel' }, { label: 'Decline', kind: 'danger', value: 'ok' }]);
  if (r !== 'ok') return;
  try {
    const res = await fetch(`${API}/decline`, { method: 'POST', headers: hdrs({ 'content-type': 'application/json' }), body: JSON.stringify({ reason: (box.querySelector('textarea') as HTMLTextAreaElement).value }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    card('✋', 'You declined', 'The sender has been told. You can close this page.');
  } catch (e: any) { toast(e?.message || 'Could not send. Try again.', true); }
}

document.getElementById('consent')!.addEventListener('change', update);
document.getElementById('nextBtn')!.addEventListener('click', goNext);
document.getElementById('finishBtn')!.addEventListener('click', finish);
document.getElementById('declineBtn')!.addEventListener('click', decline);
start();
