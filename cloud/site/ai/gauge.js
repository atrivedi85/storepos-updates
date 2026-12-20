/* "How busy is the AI computer?" gauge for TrivediAI (Dec 19 2026). A small chip in the top bar ("Mac: Busy · 2 of 3") and, when it is
   pressed, a panel with a dial, the processor / graphics / memory bars, what is running now and the line. Data: GET /api/tai/load
   (cloud/src/ai-load.js): other people's jobs arrive only as "another person" with the kind of job, never names or words.
   app.js calls window.TaiGauge.mount({ api, top }) once. The chip refreshes about every 15 s while the tab is visible; the panel every 5 s while open. */
(() => {
'use strict';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WORD = { free: 'Free', busy: 'Busy', full: 'Full', off: 'Off' };
const KIND = { chat: 'Chat answer', image: 'Picture being made', video: 'Video being made', ad: 'Ad being made', doc: 'Document being made', build: 'Website build', browser: 'Browser helper', files: 'Files helper' };
const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
let api = null, top = null, chip = null, panel = null, data = null, timer = 0, ptimer = 0, open = false, gone = false;

function view(d) {   // everything the screen needs, worked out from the answer; every missing number is just left out
  if (!d || d.online === false) return { st: 'off', pct: 0, d: d || {} };
  const st = ['free', 'busy', 'full'].includes(d.state) ? d.state : 'free', max = Math.max(1, num(d.max) || 3), busy = Math.max(0, num(d.busy) || 0);
  const pct = busy > 0 || st === 'full' ? Math.min(100, Math.round(busy / max * 100)) : Math.round(Math.max(num(d.cpu) || 0, num(d.gpu) || 0));
  return { st, pct, busy, max, d };
}
function chipText(v) {
  if (v.st === 'off') return 'Mac: <b>Off</b>';
  if (v.st === 'free') return 'Mac: <b>Free</b>';
  return 'Mac: <b>' + WORD[v.st] + '</b> · ' + (v.st === 'full' ? 'you wait in line' : v.busy + ' of ' + v.max);
}
function drawChip() {
  if (!chip) return; const v = view(data);
  chip.className = 'gchip g-' + v.st; chip.style.setProperty('--p', v.pct + '%');
  chip.innerHTML = '<span class="gring"><i></i></span><span class="gfull">' + chipText(v) + '</span><span class="gword"><b>' + WORD[v.st] + '</b></span>';
  chip.setAttribute('aria-label', 'How busy is the AI computer: ' + WORD[v.st] + (v.st === 'busy' ? ', ' + v.busy + ' of ' + v.max + ' jobs running' : v.st === 'full' ? ', you wait in line' : ''));
}
const barColor = p => (p >= 85 ? '#f87171' : p >= 60 ? '#f0b429' : '#4ade80');
function bar(label, p, text) {
  return '<div class="grow"><span>' + label + '</span><div class="gbar" role="progressbar" aria-label="' + label + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p + '"><i style="width:' + p + '%;background:' + barColor(p) + '"></i></div><em>' + text + '</em></div>';
}
function timeLeft(j) {
  if (j.state === 'waiting') return 'waiting';
  const s = num(j.left); if (s === null) return j.kind === 'chat' ? 'writing now' : 'working now';
  return s < 60 ? 'less than a minute left' : 'about ' + Math.round(s / 60) + ' min left';
}
function sentence(v) {
  const d = v.d;
  if (v.st === 'off') return 'The Mac is off or cannot be reached right now. TrivediAI comes back by itself when it is on.';
  if (d.unknown) return 'The Mac is on, but it did not say how busy it is.';
  if (v.st === 'free') return 'Nothing is running. Answers should come right away.';
  if (v.st === 'busy') return v.busy + ' of ' + v.max + ' jobs running. Answers may take a little longer.';
  return (d.place ? 'You are number ' + d.place + ' in line. ' : '') + 'The Mac is full, so new requests wait in line.';
}
function drawPanel() {
  if (!panel) return; const v = view(data), d = v.d, col = { free: '#4ade80', busy: '#f0b429', full: '#f87171', off: '#8b8b95' }[v.st];
  const cpu = num(d.cpu), gpu = num(d.gpu), mu = num(d.memUsedGB), mt = num(d.memTotalGB), jobs = (Array.isArray(d.jobs) ? d.jobs : []).filter(j => j && KIND[j.kind]);
  let h = '<h2 id="gtitle">How busy is the AI computer?</h2><div class="gsub">The Mac Studio at home that runs TrivediAI · updates every few seconds</div>' +
    '<div class="gbig"><div class="gdial" style="--p:' + v.pct + '%;--gc:' + col + '"><div>' + (v.st === 'off' ? '—' : v.pct + '%') + '</div></div><div><p class="gt" style="color:' + col + '">' + WORD[v.st] + '</p><p class="gs">' + esc(sentence(v)) + '</p></div></div>';
  if (v.st !== 'off') {
    if (cpu !== null) h += bar('Processor', Math.round(cpu), Math.round(cpu) + '%');
    if (gpu !== null) h += bar('Graphics (AI)', Math.round(gpu), Math.round(gpu) + '%');
    if (mu !== null && mt) h += bar('Memory', Math.min(100, Math.round(mu / mt * 100)), Math.round(mu) + ' of ' + Math.round(mt) + ' GB');
    h += '<hr>';
    for (const j of jobs.filter(j => j.state !== 'waiting')) h += '<div class="gjob"><span><i class="gdot" style="background:' + (j.mine ? '#f0b429' : '#4ade80') + '"></i>' + KIND[j.kind] + ' (' + (j.mine ? 'yours' : 'another person') + ')</span><span>' + timeLeft(j) + '</span></div>';
    if (!jobs.some(j => j.state !== 'waiting')) h += '<div class="gjob"><span><i class="gdot" style="background:#555"></i>Nothing is running</span><span></span></div>';
    const w = num(d.waiting) || 0;
    h += '<div class="gjob"><span><i class="gdot" style="background:#555"></i>Waiting in line</span><span>' + (w ? w + ' waiting' + (d.place ? ' · you are number ' + d.place : '') : 'nobody') + '</span></div>';
    h += '<div class="gnote">' + (d.model ? 'Model loaded now: ' + esc(d.model) + '. Switching to another model takes about 20 seconds the first time.' : 'No chat model is loaded right now. The first answer takes a little longer while one loads.') + '</div>';
  }
  panel.innerHTML = h;
}
async function refresh() {
  if (gone || !api) return;
  try { data = await api('GET', 'load'); }
  catch (e) { if (e && (e.status === 403 || e.status === 401)) { gone = true; setOpen(false); if (chip) chip.hidden = true; return; } data = { online: false }; }
  if (chip) chip.hidden = false; drawChip(); if (open) drawPanel();
}
function setOpen(on) {
  open = !!on && !gone; if (!panel || !chip) return;
  panel.hidden = !open; chip.setAttribute('aria-expanded', String(open)); clearInterval(ptimer);
  if (open) { drawPanel(); refresh(); ptimer = setInterval(() => { if (open) refresh(); }, 5000); panel.focus(); }
}
function mount(o) {
  api = o.api; top = o.top; if (!top || top.querySelector('#gauge')) return;
  const wrap = document.createElement('div'); wrap.className = 'gwrap'; wrap.id = 'gauge';
  wrap.innerHTML = '<button type="button" class="gchip g-off" id="gchip" aria-haspopup="dialog" aria-expanded="false" aria-controls="gpanel" hidden></button>' +
    '<div class="gpanel" id="gpanel" role="dialog" aria-labelledby="gtitle" tabindex="-1" hidden></div>';
  const model = top.querySelector('#model'); if (model && model.nextSibling) top.insertBefore(wrap, model.nextSibling); else top.appendChild(wrap);
  chip = wrap.querySelector('#gchip'); panel = wrap.querySelector('#gpanel');
  chip.onclick = () => setOpen(!open);
  wrap.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); chip.focus(); } });
  document.addEventListener('click', e => { if (open && !e.target.closest('#gauge')) setOpen(false); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 15000);
  drawChip(); refresh();
}
window.TaiGauge = { mount, refresh, _view: view };
})();
