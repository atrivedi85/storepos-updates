// Password-protected PDFs: open them, edit them as an unlocked copy, and put a password back (or take it off) when saving.
// The real work is done by qpdf (WebAssembly, runs on this device, no internet). A password is only ever kept in memory
// for the tab it belongs to: it is never written to disk, localStorage, the cloud or the console.
import type { DocTab } from './doc';
import { el, esc, modal, toast } from './util';

export interface Limits { noPrint: boolean; noCopy: boolean; noModify: boolean }
export type NextAction = null | { action: 'set'; pw: string; limits: Limits } | { action: 'remove' };
export interface ProtState {
  /** what the file was like when opened */
  had: 'none' | 'password' | 'limits';
  /** the password it was opened with (memory only) and its limits */
  pw: string; limits: Limits;
  /** answer to "Keep the password on this file?" for this tab (asked once) */
  keep: 'keep' | 'remove' | null;
  /** set by the Password... screen; applied on save */
  next: NextAction;
}
export const noLimits = (): Limits => ({ noPrint: false, noCopy: false, noModify: false });
export const newProt = (): ProtState => ({ had: 'none', pw: '', limits: noLimits(), keep: null, next: null });

/** The person closed the password box: the file is simply not opened (no error message). */
export class PasswordCancelled extends Error { constructor() { super('cancelled'); } }

// ---------- qpdf (loaded the first time it is needed) ----------
type Glue = { runQpdf(wasmUrl: string, args: string[], input: Uint8Array): Promise<{ code: number; text: string; out: Uint8Array | null }> };
let glueP: Promise<Glue> | null = null;
function loadQpdf() {
  if (!glueP) {
    glueP = import(/* @vite-ignore */ new URL('./qpdf/qpdf-glue.js', location.href).href) as Promise<Glue>;
    glueP.catch(() => { glueP = null; });
  }
  return glueP;
}
async function qpdf(args: string[], input: Uint8Array) {
  let g: Glue; try { g = await loadQpdf(); } catch { throw new Error('The password tools could not be loaded. Please try again.'); }
  return g.runQpdf(new URL('./qpdf/qpdf.wasm', location.href).href, args, input);
}

/** Quick look (no loading of qpdf) for the mark every protected PDF has. A false alarm only costs a short check. */
export function looksProtected(bytes: Uint8Array): boolean {
  const key = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74];   // "/Encrypt"
  const n = bytes.length - key.length;
  outer: for (let i = 0; i <= n; i++) {
    if (bytes[i] !== 0x2f) continue;
    for (let k = 1; k < key.length; k++) if (bytes[i + k] !== key[k]) continue outer;
    return true;
  }
  return false;
}

async function isPlain(bytes: Uint8Array) { return /File is not encrypted/.test((await qpdf(['--show-encryption', '/in.pdf'], bytes)).text); }

/** Takes the protection off. ok=false means the password was wrong. */
async function decrypt(bytes: Uint8Array, pw: string): Promise<{ ok: boolean; bytes: Uint8Array; limits: Limits }> {
  const r = await qpdf([`--password=${pw}`, '--decrypt', '/in.pdf', '/out.pdf'], bytes);
  if (!r.out || (r.code !== 0 && r.code !== 3)) return { ok: false, bytes, limits: noLimits() };
  const s = await qpdf([`--password=${pw}`, '--show-encryption', '/in.pdf'], bytes);
  const no = (label: string) => new RegExp(`${label}: not allowed`).test(s.text);
  return {
    ok: true, bytes: r.out,
    limits: { noPrint: no('print low resolution') || no('print high resolution'), noCopy: no('extract for any purpose'), noModify: no('modify other') || no('modify anything') },
  };
}

/** Puts a password and/or limits on the file (AES 256-bit). */
async function encrypt(bytes: Uint8Array, pw: string, limits: Limits): Promise<Uint8Array> {
  // Without a password to open, a random "owner" password still makes the limits count. It is never shown or kept.
  let owner = pw;
  if (!owner) { const a = new Uint8Array(24); crypto.getRandomValues(a); owner = Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(''); }
  const args = ['/in.pdf', '--encrypt', pw, owner, '256'];
  if (limits.noPrint) args.push('--print=none');
  if (limits.noCopy) args.push('--extract=n');
  if (limits.noModify) args.push('--modify=none', '--annotate=n', '--assemble=n', '--form=n');
  args.push('--', '/out.pdf');
  const r = await qpdf(args, bytes);
  if (!r.out || (r.code !== 0 && r.code !== 3)) throw new Error('Could not put the password on the file.');
  return r.out;
}

// ---------- the password box ----------
async function askPassword(name: string, wrong: boolean): Promise<string | null> {
  const wrap = el('form', '', { autocomplete: 'off' }); wrap.onsubmit = (e) => e.preventDefault();
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:10px;min-width:min(340px,80vw)';
  wrap.innerHTML = `<div>${esc(name)}</div>
    <input type="password" class="pw-in" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Password" aria-label="Password" style="width:100%">
    <label class="chk"><input type="checkbox" class="pw-show"> Show password</label>
    <div class="pw-err" style="color:#e5484d;min-height:1.2em">${wrong ? 'Wrong password, try again.' : ''}</div>`;
  const inp = wrap.querySelector('.pw-in') as HTMLInputElement;
  (wrap.querySelector('.pw-show') as HTMLInputElement).onchange = (e) => { inp.type = (e.target as HTMLInputElement).checked ? 'text' : 'password'; };
  const r = await modal('This PDF is protected. Enter its password', wrap, [{ label: 'Cancel', value: 'cancel' }, { label: 'Open', kind: 'primary', value: 'ok' }]);
  const v = inp.value; inp.value = '';
  return r === 'ok' ? v : null;
}

/** Called for every file that is opened as a tab. Returns the bytes to work on (unlocked) and what was found. */
export async function unlockOpen(bytes: Uint8Array, name: string): Promise<{ bytes: Uint8Array; prot: ProtState }> {
  const prot = newProt();
  if (!looksProtected(bytes)) return { bytes, prot };
  if (await isPlain(bytes)) return { bytes, prot };
  // Many files are only "restricted" (open without a password): unlock them automatically
  let d = await decrypt(bytes, '');
  if (d.ok) {
    prot.had = d.limits.noPrint || d.limits.noCopy || d.limits.noModify ? 'limits' : 'none'; prot.limits = d.limits;
    return { bytes: d.bytes, prot };
  }
  let wrong = false;
  for (;;) {
    const pw = await askPassword(name, wrong);
    if (pw === null) throw new PasswordCancelled();
    d = await decrypt(bytes, pw);
    if (d.ok) { prot.had = 'password'; prot.pw = pw; prot.limits = d.limits; return { bytes: d.bytes, prot }; }
    wrong = true;
  }
}

/** For files added to the open document ("Merge") or merged on the phone. Returns null when the person chose not to open it. */
export async function unlockForAppend(bytes: Uint8Array, name: string): Promise<Uint8Array | null> {
  try { return (await unlockOpen(bytes, name)).bytes; }
  catch (e: any) { if (e instanceof PasswordCancelled) return null; throw e; }
}

// ---------- saving ----------
/** What to do to the bytes just before they are written, shared or sent to the cloud. null = the person cancelled. */
export async function finalizeForSave(tab: DocTab, bytes: Uint8Array): Promise<Uint8Array | null> {
  const p = tab.prot;
  try {
    if (p.next) return p.next.action === 'set' ? await encrypt(bytes, p.next.pw, p.next.limits) : bytes;
    if (p.had === 'none') return bytes;
    if (p.keep === null) {
      const pw = p.had === 'password';
      const r = await modal(pw ? 'Keep the password on this file?' : 'Keep the limits on this file?',
        pw ? 'This PDF opened with a password. Do you want people to still need that password to open the saved file?'
          : 'This PDF has limits (for example no printing or copying). Do you want to keep those limits on the saved file?',
        [{ label: 'Cancel', value: 'cancel' }, { label: pw ? 'Remove password' : 'Remove limits', value: 'remove' }, { label: pw ? 'Keep password' : 'Keep limits', kind: 'primary', value: 'keep' }]);
      if (r !== 'keep' && r !== 'remove') return null;
      p.keep = r;
    }
    return p.keep === 'keep' ? await encrypt(bytes, p.pw, p.limits) : bytes;
  } catch (e: any) { toast(String(e?.message || e), true); return null; }
}

/** Call after the file was really saved: the saved file now has (or no longer has) the password, so later saves keep it that way. */
export function commitSaved(tab: DocTab) {
  const p = tab.prot, n = p.next;
  if (!n) return;
  if (n.action === 'set') { p.had = n.pw ? 'password' : 'limits'; p.pw = n.pw; p.limits = n.limits; p.keep = 'keep'; }
  else { p.had = 'none'; p.pw = ''; p.limits = noLimits(); p.keep = null; }
  p.next = null;
}

/** Text for the status bar */
export function protStatus(tab: DocTab | null): string {
  const n = tab?.prot?.next;
  if (!n) return '';
  return n.action === 'set' ? 'Password on save' : 'Password off on save';
}

// ---------- the Password... screen ----------
/** true when something was chosen (the tab then has a change waiting for the next save) */
export async function passwordDialog(tab: DocTab): Promise<boolean> {
  const p = tab.prot;
  const cur = p.next ?? null;
  const hasNow = cur ? cur.action === 'set' : (p.had !== 'none' && p.keep !== 'remove');
  const wrap = el('form', '', { autocomplete: 'off' }); wrap.onsubmit = (e) => e.preventDefault();
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:10px;min-width:min(340px,80vw)';
  const state = cur?.action === 'set' ? 'A password will be put on this file when you save.' : cur?.action === 'remove' ? 'The password will be taken off when you save.'
    : hasNow ? 'This file has a password or limits now.' : 'This file has no password.';
  const lim = cur?.action === 'set' ? cur.limits : p.limits;
  wrap.innerHTML = `<div>${state}</div>
    <label>Password to open the file</label>
    <input type="password" class="pw1" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%" aria-label="Password to open the file">
    <label>Type it again</label>
    <input type="password" class="pw2" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%" aria-label="Type the password again">
    <label class="chk"><input type="checkbox" class="pw-show"> Show password</label>
    <div>Do not allow:</div>
    <label class="chk"><input type="checkbox" class="l-print" ${lim.noPrint ? 'checked' : ''}> Printing</label>
    <label class="chk"><input type="checkbox" class="l-copy" ${lim.noCopy ? 'checked' : ''}> Copying text</label>
    <label class="chk"><input type="checkbox" class="l-mod" ${lim.noModify ? 'checked' : ''}> Changing the file</label>
    <div class="pw-err" style="color:#e5484d;min-height:1.2em"></div>`;
  const q = <T extends HTMLElement>(s: string) => wrap.querySelector(s) as T;
  const a = q<HTMLInputElement>('.pw1'), b = q<HTMLInputElement>('.pw2'), err = q<HTMLElement>('.pw-err');
  q<HTMLInputElement>('.pw-show').onchange = (e) => { a.type = b.type = (e.target as HTMLInputElement).checked ? 'text' : 'password'; };
  const btns = [{ label: 'Cancel', value: 'cancel' }, ...(hasNow ? [{ label: 'Remove password', kind: 'danger' as const, value: 'remove' }] : []), { label: 'Use on save', kind: 'primary' as const, value: 'ok' }];
  for (;;) {
    const r = await modal('Password', wrap, btns);
    if (r === 'remove') { p.next = { action: 'remove' }; p.keep = 'remove'; a.value = b.value = ''; tab.dirty = true; return true; }
    if (r !== 'ok') { a.value = b.value = ''; return false; }
    const limits: Limits = { noPrint: q<HTMLInputElement>('.l-print').checked, noCopy: q<HTMLInputElement>('.l-copy').checked, noModify: q<HTMLInputElement>('.l-mod').checked };
    if (a.value !== b.value) { err.textContent = 'The two passwords are not the same.'; continue; }
    if (!a.value && !limits.noPrint && !limits.noCopy && !limits.noModify) { err.textContent = 'Type a password, or tick something you do not want to allow.'; continue; }
    p.next = { action: 'set', pw: a.value, limits };
    a.value = b.value = ''; tab.dirty = true;
    return true;
  }
}
