// "Send for signature" on a phone, as four plain steps: 1 who signs, 2 where they sign (on the page itself, with a panel
// under it), 3 the message, 4 check and send. It offers the same choices as the desktop dialogs in esign.ts and uses the
// same rules (esign-logic.ts) and the same sending code. The desktop layout never comes here (everything is behind html.mob).
import type { App } from './app';
import type { SignFieldObj } from './types';
import { SF_KINDS, SF_LABEL, SIGNER_COLORS, type EsignDraft } from './editor';
import { el, esc, modal, toast } from './util';
import { icon } from './icons';
import { attachSuggest, contactsPanel, getSavePref, setSavePref, loadContacts, loadProfile, EMAIL_OK, type Contact } from './contacts';
import { detailsProblem, fieldsProblem, peopleProblem, tidyCopies, tidySigners, MAX_PEOPLE } from './esign-logic';
import { applyPeople, cancelDraft, collectFields, doSend } from './esign';

export const isPhoneLayout = () => document.documentElement.classList.contains('mob');

const STEPS = ['Who signs', 'Where they sign', 'Message', 'Check and send'];
const REMINDERS: [number, string][] = [[0, 'Off'], [1, 'Every day'], [2, 'Every 2 days'], [3, 'Every 3 days'], [7, 'Every week']];

/** The full-screen step that is showing (steps 1, 3 and 4). Step 2 is the panel under the page. */
let screen: { el: HTMLElement; back: () => void; close: () => void } | null = null;
let sender: { fromName: string; notifyEmail: string } | null = null;

const closeScreen = () => { screen?.close(); screen = null; };

/** The phone's back button. true = handled here. */
export function esignPhoneBack(app: App): boolean {
  if (screen) { screen.back(); return true; }
  if (app.editor.esign && app.editor.tool === 'signfield') {
    if (app.editor.sel) app.editor.select(null);
    else void openPhoneSend(app, 'who');
    return true;
  }
  return false;
}

export async function openPhoneSend(app: App, at: 'who' | 'where') {
  if (at === 'where' && app.editor.esign) { closeScreen(); app.editor.setTool('signfield'); return; }
  whoStep(app);
}

/** "Stop sending?" Asks only when there is something to lose (boxes already on the page). */
async function stopSending(app: App) {
  const t = app.active;
  if (t && collectFields(t).length) {
    const r = await modal('Stop sending?', 'The boxes you placed will be removed. Nothing has been sent.', [{ label: 'Keep going', value: 'no' }, { label: 'Stop', kind: 'danger', value: 'yes' }]);
    if (r !== 'yes') return;
  }
  closeScreen();
  cancelDraft(app);
}

function makeScreen(app: App, step: number, back: (() => void) | null, next: { label: string; run: () => void }, onClose: () => void) {
  closeScreen();
  const root = el('div', 'esm', { role: 'dialog', 'aria-modal': 'true', 'aria-label': `Send for signature: ${STEPS[step - 1]}`, 'data-step': String(step) });
  const head = el('div', 'esm-head');
  const x = el('button', 'esm-ico', { type: 'button', 'aria-label': 'Close', 'data-act': 'close' }, icon('close'));
  x.onclick = () => onClose();
  head.append(x, el('div', 'esm-title', {}, `<b>${STEPS[step - 1]}</b><small>Step ${step} of 4</small>`));
  const dots = el('div', 'esm-dots', { 'aria-hidden': 'true' }, STEPS.map((_, i) => `<i class="${i < step ? 'on' : ''}"></i>`).join(''));
  const body = el('div', 'esm-body');
  const foot = el('div', 'esm-foot');
  if (back) { const b = el('button', 'btn', { type: 'button', 'data-act': 'back' }, 'Back'); b.onclick = back; foot.append(b); }
  const n = el('button', 'btn primary', { type: 'button', 'data-act': 'next' }, next.label);
  n.onclick = next.run;
  foot.append(n);
  root.append(head, dots, body, foot);
  document.body.appendChild(root);
  const cleanup: (() => void)[] = [];
  screen = { el: root, back: back || onClose, close: () => { cleanup.forEach((f) => f()); root.remove(); } };
  return { body, next: n, cleanup };
}

const field = (label: string, control: HTMLElement, hint = '') => {
  const f = el('label', 'esm-field');
  f.append(el('span', '', {}, label), control);
  if (hint) f.append(el('small', '', {}, hint));
  return f;
};
const check = (label: string, on: boolean, change: (on: boolean) => void, id = '') => {
  const l = el('label', 'esm-check');
  const c = el('input', '', { type: 'checkbox', ...(id ? { id } : {}) }) as HTMLInputElement;
  c.checked = on; c.onchange = () => change(c.checked);
  l.append(c, el('span', '', {}, label));
  return { el: l, input: c };
};
const iconBtn = (name: string, label: string, run: () => void) => {
  const b = el('button', 'esm-ico', { type: 'button', 'aria-label': label, title: label }, icon(name));
  b.onclick = run;
  return b;
};
const wideBtn = (name: string, label: string, run: () => void, act: string) => {
  const b = el('button', 'esm-wide', { type: 'button', 'data-act': act }, `${icon(name)}<span>${label}</span>`);
  b.onclick = run;
  return b;
};

// ---------------------------------------------------------------- step 1: who signs
interface Row { name: HTMLInputElement; email: HTMLInputElement; code: HTMLInputElement; otp: HTMLInputElement; orig: number; el: HTMLElement; num: HTMLElement; up: HTMLButtonElement; dn: HTMLButtonElement; rm: HTMLButtonElement }

function whoStep(app: App) {
  const ed = app.editor;
  const had = !!ed.esign;
  const d: EsignDraft = ed.esign || { title: (app.active?.name || 'Document').replace(/\.pdf$/i, ''), message: '', signers: [{ name: '', email: '' }], cur: 0, kind: 'signature', ordered: true };
  if (!had) sender = null;
  const rows: Row[] = [];
  const copyRows: { name: HTMLInputElement; email: HTMLInputElement; el: HTMLElement }[] = [];
  const hooks: ReturnType<typeof attachSuggest>[] = [];
  let contacts: Contact[] = [];
  let ordered = d.ordered !== false;

  const next = () => {
    const signers = tidySigners(rows.map((r) => ({ name: r.name.value, email: r.email.value, accessCode: r.code.value, emailCode: r.otp.checked, orig: r.orig })));
    const copies = tidyCopies(copyRows.map((r) => ({ name: r.name.value, email: r.email.value })));
    const problem = peopleProblem(signers, copies, EMAIL_OK.test);
    if (problem) { toast(problem.message, true); return; }
    applyPeople(app, d, signers, copies, ordered, d.title, d.message);
    closeScreen();
    ed.setTool('signfield');
  };
  const { body, cleanup } = makeScreen(app, 1, null, { label: 'Next: where they sign', run: next }, () => { if (had) void stopSending(app); else closeScreen(); });

  body.append(el('p', 'esm-lead', {}, 'They get a link by email. They do not need an account.'));
  const hint = el('small', 'esm-hint');
  const list = el('div', 'esm-list');
  const renumber = () => {
    rows.forEach((r, i) => {
      r.num.textContent = ordered ? String(i + 1) : '';
      r.num.style.background = SIGNER_COLORS[i % SIGNER_COLORS.length];
      r.up.disabled = i === 0; r.dn.disabled = i === rows.length - 1; r.rm.disabled = rows.length === 1;
    });
    hint.textContent = ordered ? 'The next person is emailed only after the one before them has signed.' : 'Everyone is emailed at the same time and can sign in any order.';
  };
  const order = check('People sign one after another, in this order', ordered, (on) => { ordered = on; renumber(); }, 'esmOrdered');
  body.append(order.el, hint, list);

  const taken = (except?: Row) => new Set(rows.filter((x) => x !== except).map((x) => x.email.value.trim().toLowerCase()).filter(Boolean));
  const input = (ph: string, value: string, type = 'text', label = ph) => el('input', '', { placeholder: ph, value, type, 'aria-label': label, autocomplete: 'off' }) as HTMLInputElement;
  const addRow = (n = '', e = '', orig = -1, code = '', otp = false) => {
    const card = el('div', 'esm-card');
    const num = el('b', 'esm-num');
    const name = input('Full name', n), email = input('Email', e, 'email');
    const det = el('details', 'esm-more');
    det.append(el('summary', '', {}, 'Order, extra check, remove'));
    const code2 = input('Access code (4+ characters)', code, 'text', 'Access code');
    code2.maxLength = 40;
    const otpBox = check('Email them a one-time code when they open the link', otp, () => {});
    const entry = { name, email, code: code2, otp: otpBox.input, orig, el: card, num } as unknown as Row;
    const move = (by: -1 | 1) => {
      const k = rows.indexOf(entry), to = k + by;
      if (to < 0 || to >= rows.length) return;
      rows.splice(k, 1); rows.splice(to, 0, entry);
      list.replaceChildren(...rows.map((r) => r.el)); renumber();
    };
    entry.up = iconBtn('up', 'Move up', () => move(-1));
    entry.dn = iconBtn('down', 'Move down', () => move(1));
    entry.rm = iconBtn('trash', 'Remove this person', () => { if (rows.length > 1) { rows.splice(rows.indexOf(entry), 1); card.remove(); renumber(); } });
    const tools = el('div', 'esm-row');
    tools.append(entry.up, entry.dn, el('span', 'esm-grow'), entry.rm);
    det.append(tools, field('Extra check that this is really them (optional)', code2, 'You tell them this code yourself.'), otpBox.el);
    if (code || otp) det.open = true;
    const top = el('div', 'esm-row');
    top.append(num, name);
    card.append(top, email, det);
    list.appendChild(card); rows.push(entry);
    for (const inp of [name, email]) hooks.push(attachSuggest([inp], () => contacts, () => taken(entry), (c) => { name.value = c.name; email.value = c.email; }));
    renumber();
    return entry;
  };
  d.signers.forEach((s, i) => addRow(s.name, s.email, i, s.accessCode || '', !!s.emailCode));

  const full = () => toast(`You can add up to ${MAX_PEOPLE} signers`, true);
  const panel = contactsPanel(() => contacts, () => taken(), (picked) => {
    for (const c of picked) {
      if (rows.length >= MAX_PEOPLE && !rows.some((x) => !x.name.value.trim() && !x.email.value.trim())) { full(); break; }
      const empty = rows.find((x) => !x.name.value.trim() && !x.email.value.trim());
      if (empty) { empty.name.value = c.name; empty.email.value = c.email; } else addRow(c.name, c.email);
    }
  }, (email) => { contacts = contacts.filter((c) => c.email !== email); });
  body.append(
    wideBtn('plus', 'Add another signer', () => { if (rows.length >= MAX_PEOPLE) return full(); addRow().name.focus(); }, 'add'),
    wideBtn('invite', 'Add from contacts', () => { panel.toggle(); panel.el.scrollIntoView({ block: 'nearest' }); }, 'contacts'),
    panel.el,
  );

  // people who only get the finished copy
  const copyList = el('div', 'esm-list');
  const addCopy = (n = '', e = '') => {
    const card = el('div', 'esm-card esm-copy');
    const name = input('Name', n, 'text', 'Name (copy only)'), email = input('Email', e, 'email', 'Email (copy only)');
    const entry = { name, email, el: card };
    const top = el('div', 'esm-row');
    top.append(name, iconBtn('trash', 'Remove this person', () => { copyRows.splice(copyRows.indexOf(entry), 1); card.remove(); }));
    card.append(top, email);
    copyList.appendChild(card); copyRows.push(entry);
    hooks.push(attachSuggest([name, email], () => contacts, () => new Set(), (c) => { name.value = c.name; email.value = c.email; }));
    return entry;
  };
  (d.copies || []).forEach((c) => addCopy(c.name, c.email));
  body.append(
    el('h3', '', {}, 'Only get a copy'),
    el('small', 'esm-hint', {}, 'These people get the finished, signed PDF but do not sign.'),
    copyList,
    wideBtn('plus', 'Add someone who only gets a copy', () => { if (copyRows.length >= MAX_PEOPLE) return toast('Up to 10 copy recipients', true); addCopy().name.focus(); }, 'add-copy'),
    check('Save new people to my contacts', getSavePref(), (on) => setSavePref(on), 'saveContacts').el,
  );
  void loadContacts().then((l) => { contacts = l; });
  cleanup.push(() => { hooks.forEach((h) => h.destroy()); panel.destroy(); });
}

// ---------------------------------------------------------------- step 2: where they sign (panel under the page)
/** Draws the panel in the bar under the page. Returns false on the desktop layout, which keeps its own options bar. */
export function esignDock(app: App, bar: HTMLElement): boolean {
  const ed = app.editor, d = ed.esign;
  if (!isPhoneLayout() || !d) return false;
  bar.classList.add('esm-dock');
  bar.replaceChildren();
  const t = app.active;
  const fields = t ? collectFields(t) : [];
  const sel = ed.selObj?.type === 'signfield' ? ed.selObj : null;

  const head = el('div', 'esm-dockhead');
  head.append(el('div', 'esm-title', {}, sel ? '<b>Box for a signer</b><small>Drag it to move. Drag the round handle to resize.</small>' : '<b>Where they sign</b><small>Step 2 of 4 · Tap the page to place a box</small>'));
  head.append(iconBtn('close', 'Stop sending', () => void stopSending(app)));
  bar.append(head);

  const chips = (items: { label: string; on: boolean; color?: string; id: string; count?: number }[], pick: (id: string) => void, what: string) => {
    const row = el('div', 'esm-chips', { role: 'group', 'aria-label': what });
    for (const it of items) {
      const b = el('button', it.on ? 'on' : '', { type: 'button', 'data-id': it.id, 'aria-pressed': String(it.on) },
        `${it.color ? `<i style="background:${it.color}"></i>` : ''}<span>${esc(it.label)}</span>${it.count !== undefined ? `<em aria-label="${it.count} boxes">${it.count}</em>` : ''}`);
      b.onclick = () => pick(it.id);
      row.append(b);
    }
    bar.append(row);
    requestAnimationFrame(() => (row.querySelector('.on') as HTMLElement | null)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };
  const people = (current: number, count: boolean) => d.signers.map((s, i) => ({ id: String(i), label: s.name || `Signer ${i + 1}`, on: i === current, color: SIGNER_COLORS[i % SIGNER_COLORS.length], ...(count ? { count: fields.filter((f) => f.signer === i).length } : {}) }));
  const short = (k: SignFieldObj['kind'], long: string) => (k === 'date' ? 'Date signed' : k === 'dropdown' ? 'Dropdown' : k === 'radio' ? 'Choose one' : long);

  if (sel) {
    const page = ed.sel!.page;
    const change = (fn: () => void) => { app.active!.push(); fn(); ed.refresh(page); ed.buildOptions(); };
    chips(people(sel.signer, false), (id) => change(() => { sel.signer = Number(id); d.cur = Number(id); }), 'Who fills in this box');
    chips(SF_KINDS.map(([k, n]) => ({ id: k, label: short(k, n), on: k === sel.kind })), (id) => change(() => {
      sel.kind = id as SignFieldObj['kind']; sel.label = SF_LABEL[sel.kind];
      if ((sel.kind === 'dropdown' || sel.kind === 'radio') && !sel.options?.length) sel.options = ['Option 1', 'Option 2'];
      if (sel.kind === 'date') sel.required = true;
    }), 'Box type');
    // typing changes the box straight away (no redraw of this panel, so the next tap is not lost)
    const typed = (inp: HTMLInputElement, apply: () => void) => {
      let saved = false;
      inp.oninput = () => { if (!saved) { app.active!.push(); saved = true; } apply(); ed.refresh(page); };
    };
    if (sel.kind === 'text' || sel.kind === 'number' || sel.kind === 'checkbox' || sel.kind === 'dropdown' || sel.kind === 'radio') {
      const lab = el('input', '', { value: sel.label, maxlength: '60' }) as HTMLInputElement;
      typed(lab, () => { sel.label = lab.value.trim() || SF_LABEL[sel.kind]; });
      bar.append(field('Label', lab));
    }
    if (sel.kind === 'dropdown' || sel.kind === 'radio') {
      const ch = el('input', '', { value: (sel.options || []).join(', '), placeholder: 'Yes, No, Maybe' }) as HTMLInputElement;
      const parse = () => [...new Set(ch.value.split(',').map((x) => x.trim().slice(0, 60)).filter(Boolean))].slice(0, 20);
      typed(ch, () => { const l = parse(); if (l.length >= 2) sel.options = l; });
      ch.onchange = () => { if (parse().length < 2) toast('Give at least two choices, separated by commas', true); };
      bar.append(field('Choices (separate with commas)', ch));
    }
    const acts = el('div', 'esm-row esm-boxacts');
    if (sel.kind !== 'date') acts.append(check('Must be filled in', sel.required !== false, (on) => change(() => { sel.required = on; })).el);
    const del = el('button', 'btn danger', { type: 'button', 'data-act': 'delete-box' }, `${icon('trash')}<span>Delete</span>`);
    del.onclick = () => ed.deleteSelected();
    const done = el('button', 'btn', { type: 'button', 'data-act': 'box-done' }, 'Done');
    done.onclick = () => ed.select(null);
    acts.append(el('span', 'esm-grow'), del, done);
    bar.append(acts);
  } else {
    chips(people(d.cur, true), (id) => { d.cur = Number(id); ed.buildOptions(); }, 'Signer');
    chips(SF_KINDS.map(([k, n]) => ({ id: k, label: short(k, n), on: k === d.kind })), (id) => { d.kind = id as SignFieldObj['kind']; ed.buildOptions(); }, 'Box type');
    const acts = el('div', 'esm-row esm-boxacts');
    acts.append(check('New boxes must be filled in', d.required !== false, (on) => { d.required = on; }).el, el('span', 'esm-grow'),
      iconBtn('undo', 'Undo last box', () => ed.undoLastBox()),
      iconBtn('eraser', 'Clear this signer’s boxes', () => ed.clearBoxesFor(d.cur)));
    bar.append(acts);
  }

  const foot = el('div', 'esm-foot');
  const back = el('button', 'btn', { type: 'button', 'data-act': 'back' }, 'Back');
  back.onclick = () => { ed.select(null); void openPhoneSend(app, 'who'); };
  const next = el('button', 'btn primary', { type: 'button', 'data-act': 'next' }, 'Next: message');
  next.onclick = () => {
    const problem = fieldsProblem(app.active ? collectFields(app.active) : [], d.signers);
    if (problem) { toast(problem.replace('Click on the page', 'Tap the page').replace('Edit signers', 'step 1').replace('Click it', 'Tap it'), true); return; }
    ed.select(null);
    messageStep(app);
  };
  foot.append(back, next);
  bar.append(foot);
  return true;
}

// ---------------------------------------------------------------- step 3: message
function messageStep(app: App) {
  const d = app.editor.esign!;
  const title = el('input', '', { value: d.title, 'aria-label': 'Subject' }) as HTMLInputElement;
  const msg = el('textarea', '', { rows: '6', placeholder: 'Message to the signers (optional)', 'aria-label': 'Message' }) as HTMLTextAreaElement;
  msg.value = d.message;
  const keep = () => { d.title = title.value.trim() || d.title; d.message = msg.value.trim(); };
  const { body } = makeScreen(app, 3, () => { keep(); closeScreen(); }, { label: 'Next: check and send', run: () => { keep(); void reviewStep(app); } }, () => { keep(); void stopSending(app); });
  body.append(field('Subject', title), field('Message', msg, 'It goes in the email with their link.'));
}

// ---------------------------------------------------------------- step 4: check and send
async function reviewStep(app: App) {
  const d = app.editor.esign!, t = app.active!;
  let emailReady = true, username = '', email = '';
  try { emailReady = (await window.api.esign('GET', 'settings')).emailReady; } catch { /* the server will say */ }
  const me = await window.api.authStatus().catch(() => ({} as any));
  username = me.username || ''; email = me.email || '';
  if (!sender) sender = await loadProfile(username, email);
  if (app.editor.esign !== d || app.active !== t) return;
  const who = sender;
  const fields = collectFields(t);

  const from = el('input', '', { value: who.fromName, id: 'frm', placeholder: 'Your name or company' }) as HTMLInputElement;
  const notify = el('input', '', { value: who.notifyEmail, id: 'ntf', type: 'email', placeholder: 'your email' }) as HTMLInputElement;
  const days = el('input', '', { value: String(d.deadlineDays || 30), id: 'dl', type: 'number', min: '3', max: '90', inputmode: 'numeric' }) as HTMLInputElement;
  const remind = el('select', '', { id: 'rm' }) as HTMLSelectElement;
  remind.innerHTML = REMINDERS.map(([v, n]) => `<option value="${v}" ${v === (d.reminderDays ?? 3) ? 'selected' : ''}>${n}</option>`).join('');
  const keep = () => {
    who.fromName = from.value.trim(); who.notifyEmail = notify.value.trim().toLowerCase();
    d.deadlineDays = Math.trunc(Number(days.value)) || 30; d.reminderDays = Number(remind.value);
  };
  let sending = false;
  const send = async () => {
    if (sending) return;
    const problem = detailsProblem(notify.value.trim().toLowerCase(), Math.trunc(Number(days.value)), from.value.trim(), EMAIL_OK.test)
      || fieldsProblem(collectFields(t), d.signers);
    if (problem) { toast(problem, true); return; }
    keep();
    sending = true; step.next.disabled = true; step.next.textContent = 'Sending…';
    const ok = await doSend(app, t, d, collectFields(t), who.fromName, who.notifyEmail, username);
    sending = false;
    if (ok) { sender = null; closeScreen(); } else { step.next.disabled = false; step.next.textContent = 'Send now'; }
  };
  const step = makeScreen(app, 4, () => { keep(); messageStep(app); }, { label: 'Send now', run: () => void send() }, () => { keep(); void stopSending(app); });
  const body = step.body;
  body.append(el('p', 'esm-lead', {}, `PdfStudio will email a signing link ${d.ordered !== false ? 'to each person <b>in this order</b>' : 'to everyone <b>at the same time</b>'}.`));
  const people = el('div', 'esm-summary');
  d.signers.forEach((s, i) => {
    const n = fields.filter((f) => f.signer === i).length;
    const extra = [`${n} box${n === 1 ? '' : 'es'}`, s.accessCode ? 'access code' : '', s.emailCode ? 'emailed code' : ''].filter(Boolean).join(' · ');
    people.append(el('div', 'esm-person', {}, `<b class="esm-num" style="background:${SIGNER_COLORS[i % SIGNER_COLORS.length]}">${d.ordered !== false ? i + 1 : ''}</b><span><b>${esc(s.name)}</b><small>${esc(s.email)}</small><small>${esc(extra)}</small></span>`));
  });
  body.append(people);
  if (d.copies?.length) body.append(el('p', 'esm-hint', {}, `Copy of the finished PDF to: ${d.copies.map((c) => `${esc(c.name)} (${esc(c.email)})`).join(', ')}`));
  body.append(el('div', 'esm-subject', {}, `<small>Subject</small><b>${esc(d.title)}</b>${d.message ? `<p>${esc(d.message)}</p>` : '<small>No message</small>'}`));
  if (!emailReady) body.append(el('p', 'esm-warn', {}, 'Email is not set up yet, so nothing will be emailed. After sending, open Signing requests and use Copy link to send each person their link yourself. (The owner can set up email under Fill & sign, Email settings.)'));
  body.append(
    field('Your name (shown to signers)', from),
    field('Email me when everyone has signed', notify),
    field('Deadline (days from today)', days, '3 to 90'),
    field('Automatic reminders', remind),
  );
}
