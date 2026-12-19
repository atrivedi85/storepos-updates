/* TrivediAI charts (Dec 19 2026). The AI writes a ```chart block with JSON:
     {"type":"bar|line|pie","title":"...","labels":["Jan","Feb"],"series":[{"name":"Sales","values":[1,2]}]}
   and this draws it as a real chart: inline SVG (no outside libraries), dark theme, tooltip on hover or keyboard focus, and
   Download PNG / Download CSV buttons. Bad JSON gives null, so the page shows the raw block and nothing breaks.
   app.js calls window.TaiCharts.card(code) for every closed ```chart block; everything else (hover, buttons) is handled here. */
(() => {
'use strict';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#5ab4f5', '#f5a623', '#3ecf8e', '#e86aa6', '#b39ddb', '#f2d649'];   // readable on the dark page; also told apart by the legend and the tooltip
const BG = '#1f1e1d', INK = '#e8e6e1', DIM = '#a8a49c', GRID = '#3a3835', W = 640, H = 360, FONT = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
const MAX_LABELS = 30, MAX_SERIES = 6;
const CHARTS = new Map();   // id -> spec (so the buttons can find it)

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim()) { const n = Number(v.replace(/[$,%\s]/g, '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; }
  return null;
}
function parse(code) {   // -> a clean spec, or null when it is not a usable chart
  let j; try { j = JSON.parse(String(code).trim()); } catch (e) { return null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const type = String(j.type || '').toLowerCase(); if (!['bar', 'line', 'pie'].includes(type)) return null;
  if (!Array.isArray(j.labels) || !j.labels.length || j.labels.length > MAX_LABELS) return null;
  if (!Array.isArray(j.series) || !j.series.length || j.series.length > MAX_SERIES) return null;
  const labels = j.labels.map(x => String(x == null ? '' : x).slice(0, 40)), series = [];
  for (const s of (type === 'pie' ? j.series.slice(0, 1) : j.series)) {
    if (!s || !Array.isArray(s.values) || s.values.length !== labels.length) return null;
    const values = s.values.map(num); if (values.some(v => v === null)) return null;
    series.push({ name: String(s.name == null ? '' : s.name).slice(0, 40) || 'Series ' + (series.length + 1), values });
  }
  if (type === 'pie' && (series[0].values.some(v => v < 0) || !series[0].values.some(v => v > 0))) return null;
  return { type, title: String(j.title || '').slice(0, 100), labels, series };
}
const fmt = n => { const a = Math.abs(n); return a >= 1e9 ? +(n / 1e9).toPrecision(3) + 'B' : a >= 1e6 ? +(n / 1e6).toPrecision(3) + 'M' : a >= 1e4 ? Math.round(n).toLocaleString('en-US') : String(+n.toFixed(2)); };
const full = n => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));
function scale(min, max) {   // "nice" axis steps that include zero
  min = Math.min(0, min); max = Math.max(0, max); if (min === max) max = min + 1;
  const raw = (max - min) / 5, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p, step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return { lo, hi, ticks };
}
const T = (x, y, s, o = {}) => '<text x="' + x + '" y="' + y + '" fill="' + (o.fill || DIM) + '" font-size="' + (o.size || 12) + '" font-family="' + FONT + '"' + (o.anchor ? ' text-anchor="' + o.anchor + '"' : '') + (o.weight ? ' font-weight="' + o.weight + '"' : '') + (o.rot ? ' transform="rotate(' + o.rot + ' ' + x + ' ' + y + ')"' : '') + '>' + esc(s) + '</text>';
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
let uid = 0;
function mark(tip) { return ' class="chm" tabindex="0" data-ctip="' + esc(tip) + '"'; }

function svgOf(spec) {   // the whole chart as one self-contained SVG string (also what Download PNG draws)
  const { type, title, labels, series } = spec; let body = '';
  const head = title ? T(W / 2, 24, clip(title, 70), { fill: INK, size: 16, anchor: 'middle', weight: 600 }) : '';
  const top = title ? 40 : 14;
  if (type === 'pie') {
    const vals = series[0].values, tot = vals.reduce((a, b) => a + (b > 0 ? b : 0), 0), cx = 190, cy = top + (H - top - 10) / 2, r = Math.min(140, (H - top - 20) / 2); let a0 = -Math.PI / 2;
    vals.forEach((v, i) => {
      if (v <= 0) return; const frac = v / tot, a1 = a0 + frac * 2 * Math.PI, c = COLORS[i % COLORS.length], tip = labels[i] + ': ' + full(v) + ' (' + (frac * 100).toFixed(1) + '%)';
      if (frac > 0.9999) body += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + c + '" stroke="' + BG + '" stroke-width="2"' + mark(tip) + '/>';
      else { const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0), x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1); body += '<path d="M' + cx + ' ' + cy + ' L' + x0.toFixed(2) + ' ' + y0.toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + (frac > 0.5 ? 1 : 0) + ' 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' Z" fill="' + c + '" stroke="' + BG + '" stroke-width="2"' + mark(tip) + '/>'; }
      a0 = a1;
    });
    const rows = Math.min(labels.length, 15), lh = Math.min(22, (H - top - 20) / rows);   // legend on the right, with the share of each
    for (let i = 0; i < rows; i++) { const y = top + 14 + i * lh, pc = vals[i] > 0 ? (vals[i] / tot * 100).toFixed(1) + '%' : '0%'; body += '<rect x="360" y="' + (y - 10) + '" width="12" height="12" rx="2" fill="' + COLORS[i % COLORS.length] + '"/>' + T(380, y, clip(labels[i], 22) + '  ' + pc, { fill: INK, size: 13 }); }
    if (labels.length > rows) body += T(380, top + 14 + rows * lh, '+ ' + (labels.length - rows) + ' more', { size: 12 });
  } else {
    const all = series.flatMap(s => s.values), sc = scale(Math.min(...all), Math.max(...all)), n = labels.length, long = labels.some(l => l.length > 6) && n > 6;
    const bot = long ? 70 : 34, left = 58, right = 14, legend = series.length > 1 ? 24 : 0, y0 = top + legend, ph = H - bot - y0, pw = W - left - right;
    const Y = v => y0 + ph - (v - sc.lo) / (sc.hi - sc.lo) * ph, X = i => left + pw * (i + 0.5) / n;
    if (legend) { let lx = left; series.forEach((s, k) => { body += '<rect x="' + lx + '" y="' + (top + 2) + '" width="12" height="12" rx="2" fill="' + COLORS[k] + '"/>' + T(lx + 17, top + 13, clip(s.name, 18), { fill: INK, size: 12 }); lx += 28 + Math.min(18, s.name.length) * 7; }); }
    for (const t of sc.ticks) { body += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" stroke="' + (t === 0 ? '#6b6760' : GRID) + '" stroke-width="1"/>' + T(left - 8, Y(t) + 4, fmt(t), { anchor: 'end', size: 12 }); }
    const every = Math.ceil(n / 12);
    labels.forEach((l, i) => { if (i % every) return; body += long ? T(X(i), y0 + ph + 14, clip(l, 12), { anchor: 'end', rot: -35, size: 12 }) : T(X(i), y0 + ph + 20, clip(l, 12), { anchor: 'middle', size: 12 }); });
    if (type === 'bar') {
      const gw = pw / n * 0.78, bw = gw / series.length;
      series.forEach((s, k) => s.values.forEach((v, i) => { const x = X(i) - gw / 2 + k * bw, yy = Y(Math.max(v, 0)), hh = Math.max(1, Math.abs(Y(v) - Y(0))); body += '<rect x="' + (x + 0.5).toFixed(1) + '" y="' + (v >= 0 ? yy : Y(0)).toFixed(1) + '" width="' + Math.max(1, bw - 1.5).toFixed(1) + '" height="' + hh.toFixed(1) + '" rx="2" fill="' + COLORS[k] + '"' + mark(labels[i] + (series.length > 1 ? ' · ' + s.name : '') + ': ' + full(v)) + '/>'; }));
    } else {
      series.forEach((s, k) => { const pts = s.values.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' '); body += '<polyline points="' + pts + '" fill="none" stroke="' + COLORS[k] + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>'; });
      series.forEach((s, k) => s.values.forEach((v, i) => { body += '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(v).toFixed(1) + '" r="' + (n > 20 ? 3 : 4.5) + '" fill="' + COLORS[k] + '" stroke="' + BG + '" stroke-width="1.5"' + mark(labels[i] + (series.length > 1 ? ' · ' + s.name : '') + ': ' + full(v)) + '/>'; }));
    }
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="' + BG + '"/>' + head + body + '</svg>';
}
function csvOf(spec) {
  const q = v => { const s = String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const rows = [[spec.type === 'pie' ? 'Item' : 'Label', ...spec.series.map(s => s.name)]];
  spec.labels.forEach((l, i) => rows.push([l, ...spec.series.map(s => s.values[i])]));
  return rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}
function card(code) {   // html for the chat, or null when the block is not a usable chart (the page then shows the raw block)
  let spec; try { spec = parse(code); } catch (e) { return null; }
  if (!spec) return null;
  try {
    const key = spec.type + '|' + code, id = 'ch' + (CHARTS.has(key) ? CHARTS.get(key).id : ++uid); if (!CHARTS.has(key)) { CHARTS.set(key, { id, spec }); CHARTS.set(id, { spec }); }
    const sr = '<table class="chsr"><caption>' + esc(spec.title || 'Chart') + '</caption><thead><tr><th>' + (spec.type === 'pie' ? 'Item' : 'Label') + '</th>' + spec.series.map(s => '<th>' + esc(s.name) + '</th>').join('') + '</tr></thead><tbody>' + spec.labels.map((l, i) => '<tr><td>' + esc(l) + '</td>' + spec.series.map(s => '<td>' + esc(s.values[i]) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    return '<div class="chart" data-chart="' + id + '"><div class="chfig" role="img" aria-label="' + esc((spec.type + ' chart: ' + (spec.title || '') + '. ' + spec.labels.length + ' items.').trim()) + '">' + svgOf(spec) + '</div>' + sr +
      '<div class="acts"><button type="button" class="btn sun sm" data-chact="png" data-chid="' + id + '">Download PNG</button><button type="button" class="btn line sm" data-chact="csv" data-chid="' + id + '">Download CSV</button></div></div>';
  } catch (e) { return null; }
}
const slug = s => (String(s || 'chart').replace(/[^\w\- ]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 50) || 'chart');
function save(blob, name) { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
function png(spec) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(new Blob([svgOf(spec)], { type: 'image/svg+xml;charset=utf-8' })), img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; const g = c.getContext('2d'); g.fillStyle = BG; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob(b => (b ? ok(b) : no(new Error('no picture'))), 'image/png'); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('The chart could not be drawn as a picture.')); };
    img.src = url;
  });
}
/* ----- buttons and hover (one listener each, for every chart in the chat) ----- */
let tip = null;
function showTip(el) {
  if (!tip) { tip = document.createElement('div'); tip.className = 'chtip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
  tip.textContent = el.dataset.ctip; tip.hidden = false;
  const r = el.getBoundingClientRect(), tw = tip.offsetWidth || 120; tip.style.left = Math.max(6, Math.min(innerWidth - tw - 6, r.left + r.width / 2 - tw / 2)) + 'px'; tip.style.top = Math.max(6, r.top - (tip.offsetHeight || 30) - 8) + 'px';
}
const hideTip = () => { if (tip) tip.hidden = true; };
document.addEventListener('mouseover', e => { const m = e.target.closest && e.target.closest('[data-ctip]'); if (m) showTip(m); else hideTip(); });
document.addEventListener('focusin', e => { const m = e.target.closest && e.target.closest('[data-ctip]'); if (m) showTip(m); });
document.addEventListener('focusout', hideTip); document.addEventListener('scroll', hideTip, true);
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-chact]'); if (!b) return;
  const c = CHARTS.get(b.dataset.chid); if (!c) return; const name = slug(c.spec.title);
  if (b.dataset.chact === 'csv') return save(new Blob(['\ufeff' + csvOf(c.spec)], { type: 'text/csv;charset=utf-8' }), name + '.csv');
  b.disabled = true;
  try { save(await png(c.spec), name + '.png'); } catch (err) { alert(err.message || 'The picture could not be made. Try Download CSV.'); }
  b.disabled = false;
});
window.TaiCharts = { parse, card, svgOf, csvOf, png };
})();
