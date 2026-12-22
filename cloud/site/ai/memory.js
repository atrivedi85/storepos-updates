/* TrivediAI Memory panel (Dec 19 2026). The AI remembers short facts about the person ("our hotel has 55 rooms", "I like short answers");
   they live in the person's own account (server: cloud/src/ai-memory.js, /api/tai/memory*) and go with every question when "Use memory" is on.
   This file adds the Memory button in the sidebar, the panel (list, add, edit, delete, Forget everything, on/off) and the small
   "Remembered" chips under an answer. app.js calls window.TaiMemory.mount(...) once and window.TaiMemory.chips(message) per answer. */
(() => {
'use strict';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BRAIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4a3 3 0 00-3 3 3 3 0 00-2 5 3 3 0 002 5 3 3 0 006 1V5a2 2 0 00-3-1zM15 4a3 3 0 013 3 3 3 0 012 5 3 3 0 01-2 5 3 3 0 01-6 1V5a2 2 0 013-1z"/></svg>';
const PEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>', TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/></svg>';
let call = null, state = { on: true, max: 100, facts: [] }, editing = '', msg = '';
const $ = s => document.querySelector(s);

function chips(m) {   // under an answer: what was saved or forgotten (or why not)
  const l = m && Array.isArray(m.mem) ? m.mem : []; if (!l.length) return '';
  return '<div class="memchips" aria-label="Memory">' + l.map(x => x.op === 'remember' ? '<span class="memchip ok" title="Saved in your Memory. Open Memory in the sidebar to change it.">Remembered: ' + esc(x.fact) + '</span>'
    : x.op === 'forget' ? '<span class="memchip" title="Removed from your Memory">Forgot: ' + esc(x.fact) + '</span>' : '<span class="memchip no">Not saved: ' + esc(x.why || 'I could not keep that.') + '</span>').join('') + '</div>';
}
function draw() {
  const d = $('#memdlg'); if (!d) return;
  const list = state.facts.map(f => editing === f.id
    ? '<li class="memrow"><input class="memedit" data-mid="' + esc(f.id) + '" value="' + esc(f.fact) + '" maxlength="200" aria-label="Change this memory"><button type="button" class="btn sun sm" data-mact="save" data-mid="' + esc(f.id) + '">Save</button><button type="button" class="btn line sm" data-mact="cancel">Cancel</button></li>'
    : '<li class="memrow"><span class="memtxt">' + esc(f.fact) + '</span><button type="button" class="ib" data-mact="edit" data-mid="' + esc(f.id) + '" aria-label="Change: ' + esc(f.fact) + '" title="Change">' + PEN + '</button><button type="button" class="ib" data-mact="del" data-mid="' + esc(f.id) + '" aria-label="Delete: ' + esc(f.fact) + '" title="Delete">' + TRASH + '</button></li>').join('');
  d.querySelector('.kitbox').innerHTML = '<h2 id="memT">Memory</h2><p class="hint">What TrivediAI remembers about you and your business. No other account can see this; the site owner, who runs the server, is technically able to. Projects have their own notes: those are separate.</p>' +
    '<label class="memsw"><input type="checkbox" role="switch" id="memOn"' + (state.on ? ' checked' : '') + '><span>Use memory</span><small>' + (state.on ? 'On: TrivediAI uses these and can save new ones when you ask.' : 'Off: nothing below is used or added. It is kept until you delete it.') + '</small></label>' +
    '<form class="memadd" id="memAdd"><input id="memNew" maxlength="200" placeholder="Add something, like: Our hotel has 55 rooms" aria-label="Add to memory"><button type="submit" class="btn sun sm">Add</button></form>' +
    (msg ? '<p class="err" role="alert">' + esc(msg) + '</p>' : '') +
    (state.facts.length ? '<ul class="memlist">' + list + '</ul>' : '<p class="memnone">Nothing yet. Tell TrivediAI "remember that ..." in a chat, or add something above.</p>') +
    '<p class="hint">' + state.facts.length + ' of ' + state.max + '. It never keeps passwords, card or ID numbers, or health details.</p>' +
    '<div class="acts"><button type="button" class="btn line" id="memClose">Close</button><span class="tsp"></span><button type="button" class="btn line danger" id="memClear"' + (state.facts.length ? '' : ' disabled') + '>Forget everything</button></div>';
  const e = d.querySelector('.memedit'); if (e) e.focus();
}
async function load() { try { state = await call('GET', 'memory'); msg = ''; } catch (e) { msg = e.message; } draw(); }
async function act(fn) { try { msg = ''; await fn(); } catch (e) { msg = e.message; } draw(); }
function mount(o) {
  call = o.api; if ($('#memBtn')) return;
  const side = o.side || $('.side'), foot = side && side.querySelector('.sfoot'); if (!side) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'snew'; b.id = 'memBtn'; b.innerHTML = BRAIN + '<span>Memory</span>'; side.insertBefore(b, foot || null);
  const d = document.createElement('dialog'); d.className = 'kit'; d.id = 'memdlg'; d.setAttribute('aria-labelledby', 'memT'); d.innerHTML = '<div class="kitbox"></div>'; (side.closest('.shell') || document.body).appendChild(d);
  b.onclick = () => { const sh = $('#sh'); if (sh) sh.classList.remove('open'); editing = ''; msg = ''; draw(); d.showModal(); load(); };
  d.addEventListener('click', e => {
    const t = e.target.closest('[data-mact],#memClose,#memClear'); if (!t) return; const id = t.dataset.mid, a = t.dataset.mact;
    if (t.id === 'memClose') return d.close();
    if (t.id === 'memClear') { if (state.facts.length && confirm('Forget everything TrivediAI remembers about you? This cannot be undone.')) act(async () => { await call('POST', 'memory/clear', {}); state.facts = []; editing = ''; }); return; }
    if (a === 'edit') { editing = id; draw(); } else if (a === 'cancel') { editing = ''; draw(); }
    else if (a === 'del') act(async () => { await call('POST', 'memory/delete', { id }); state.facts = state.facts.filter(f => f.id !== id); });
    else if (a === 'save') { const v = d.querySelector('.memedit').value; act(async () => { const r = await call('POST', 'memory/save', { id, fact: v }); state.facts = state.facts.map(f => (f.id === id ? r.fact : f)); editing = ''; }); }
  });
  d.addEventListener('change', e => { if (e.target.id === 'memOn') { const on = e.target.checked; act(async () => { await call('POST', 'memory/switch', { on }); state.on = on; }); } });
  d.addEventListener('submit', e => { e.preventDefault(); if (e.target.id !== 'memAdd') return; const v = $('#memNew').value.trim(); if (!v) return; act(async () => { await call('POST', 'memory/save', { fact: v }); state = await call('GET', 'memory'); }); });
  d.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('memedit')) { e.preventDefault(); const t = d.querySelector('[data-mact="save"]'); if (t) t.click(); } });
}
window.TaiMemory = { mount, chips, _state: () => state };
})();
