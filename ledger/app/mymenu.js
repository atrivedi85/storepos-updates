/* "My menu" (Dec 22 2026): each person puts the left-hand menu in his own order and hides what he does not use.
   It is saved to his login on the website (cloud/src/my-menu.js), so it is the same in every company and on every device; a copy is
   kept in this browser so the menu does not jump while loading. With no server (desktop build) the browser copy is all there is.
   Only menu ids are kept, never anything from the books. Loaded by bridge.js after every script that adds a menu item: it moves the
   buttons that are there (their listeners, badges and marks go with them) and never creates, removes or un-hides one. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  const nav = document.getElementById('nav'), side = document.getElementById('ledgerSidebar');
  if (!L || !nav || !side) return;
  const KEY = 'ld-menu:' + ((SV && SV.me && SV.me.username) || 'local'), HOLD = 'ld-menu-hold';
  const KEEP = 'settings';          // Company & Backup cannot be hidden
  const LOOSE = 'more';             // the buttons under no heading (Logins)
  const esc = L.esc, $ = id => document.getElementById(id);
  const backdrop = $('navBackdrop'), bar = $('mobileNav'), workspace = document.querySelector('.workspace');

  // ---------------- the usual menu, as the other scripts built it ----------------
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const buttons = new Map(), boxes = new Map(), titles = new Map([[LOOSE, 'Other']]);
  const usual = [];
  for (const box of nav.querySelectorAll(':scope > .nav-group')) {
    const title = box.querySelector(':scope > span').textContent.trim(), id = slug(title);
    boxes.set(id, box); titles.set(id, title);
    usual.push({ id, items: [...box.querySelectorAll(':scope > button[data-view]')].map(b => b.dataset.view) });
  }
  usual.push({ id: LOOSE, items: [...nav.querySelectorAll(':scope > button[data-view]')].map(b => b.dataset.view) });
  nav.querySelectorAll('button[data-view]').forEach(b => buttons.set(b.dataset.view, b));
  const name = id => { const b = buttons.get(id); return ((b.childNodes[0] && b.childNodes[0].textContent) || b.textContent).trim(); };
  const allowed = id => !buttons.get(id).hidden;   // hidden by something else (rights): not ours to show or list

  // A saved menu fitted to the items there are now: unknown ids are dropped, new items go into their usual group next to
  // the neighbour they usually follow, and nothing is ever lost.
  function fit(saved) {
    if (!saved || !Array.isArray(saved.groups)) return { groups: usual.map(g => ({ id: g.id, items: g.items.slice() })), hidden: [] };
    const known = new Set(usual.map(g => g.id)), used = new Set(), groups = [];
    for (const g of saved.groups) {
      if (!g || !known.has(g.id) || groups.some(x => x.id === g.id)) continue;
      const items = (Array.isArray(g.items) ? g.items : []).filter(i => buttons.has(i) && !used.has(i) && used.add(i));
      groups.push({ id: g.id, items });
    }
    usual.forEach((u, at) => {
      if (groups.some(g => g.id === u.id)) return;
      const before = usual.slice(0, at).reverse().map(x => x.id).find(id => groups.some(g => g.id === id));
      groups.splice(before ? groups.findIndex(g => g.id === before) + 1 : 0, 0, { id: u.id, items: [] });
    });
    for (const u of usual) {
      const items = groups.find(g => g.id === u.id).items;
      u.items.forEach((id, at) => {
        if (used.has(id)) return;
        used.add(id);
        const prev = u.items.slice(0, at).reverse().find(x => items.includes(x));
        const next = u.items.slice(at + 1).find(x => items.includes(x));
        items.splice(prev ? items.indexOf(prev) + 1 : next ? items.indexOf(next) : items.length, 0, id);
      });
    }
    const hidden = (Array.isArray(saved.hidden) ? saved.hidden : []).filter((i, n, all) => i !== KEEP && buttons.has(i) && all.indexOf(i) === n);
    return { groups, hidden };
  }
  const copy = m => ({ groups: m.groups.map(g => ({ id: g.id, items: g.items.slice() })), hidden: m.hidden.slice() });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---------------- put the real menu in that order ----------------
  const stash = document.createElement('div');   // hidden items stay in #nav, so Quick find and the active mark still reach them
  stash.className = 'mm-stash'; stash.hidden = true;
  function apply(m) {
    const off = new Set(m.hidden), focused = document.activeElement;
    for (const g of m.groups) {
      const items = g.items.filter(i => !off.has(i)).map(i => buttons.get(i));
      const box = boxes.get(g.id);
      if (box) { items.forEach(b => box.appendChild(b)); nav.appendChild(box); box.classList.toggle('mm-off', !items.some(b => !b.hidden)); }
      else items.forEach(b => nav.appendChild(b));
    }
    if (off.size) { m.groups.forEach(g => g.items.filter(i => off.has(i)).forEach(i => stash.appendChild(buttons.get(i)))); nav.appendChild(stash); } else stash.remove();
    if (focused && nav.contains(focused)) focused.focus();
    nav.style.visibility = '';
  }

  // ---------------- the copy in this browser ----------------
  function readCache() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  function writeCache(menu) {
    try {
      if (menu) { localStorage.setItem(KEY, JSON.stringify(menu)); localStorage.setItem(HOLD, '1'); }
      else { localStorage.removeItem(KEY); localStorage.removeItem(HOLD); }
    } catch (e) { /* no storage here: the server copy is used */ }
  }
  let now = fit(readCache());
  apply(now);
  const isUsual = m => same(m, fit(null));
  const asSaved = m => (isUsual(m) ? null : { v: 1, groups: m.groups, hidden: m.hidden });

  // ---------------- edit mode ----------------
  const css = document.createElement('style');
  css.textContent = `
#nav .mm-off { display: none !important; }
.mm-open { flex: none; min-height: 36px; padding: 6px 10px; border: 1px solid var(--workspace-edge); border-radius: 8px; background: none; color: inherit; cursor: pointer; font: inherit; font-size: .85rem; }
.mm-open:hover { background: var(--workspace-selected); color: var(--workspace-accent); }
.mm-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.mm-edit { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
#ledgerSidebar.mm-editing { overflow: hidden; }
#ledgerSidebar.mm-editing > :not(.mm-edit):not(.ph-more-head) { display: none !important; }
#ledgerSidebar.mm-editing > .mm-edit { flex: 1 1 0; }
.mm-head { display: grid; gap: 8px; }
.mm-head h2 { margin: 0; font-size: 1.05rem; }
.mm-head p { margin: 0; font-size: .8rem; color: var(--workspace-muted); }
.mm-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.mm-actions .btn { flex: 1 1 auto; min-height: 36px; }
.mm-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; display: grid; gap: 12px; align-content: start; padding: 2px; }
.mm-scroll ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; min-width: 0; }
.mm-sec { display: grid; gap: 4px; min-width: 0; }
.mm-row { display: flex; align-items: center; gap: 2px; min-width: 0; border: 1px solid var(--workspace-edge); border-radius: 8px; background: var(--panel); color: var(--ink); }
.mm-row.mm-title { background: none; border-color: transparent; color: var(--workspace-muted); font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; }
.mm-name { flex: 1; min-width: 0; overflow-wrap: anywhere; line-height: 1.25; padding: 4px 2px; }
.mm-row button, .mm-grip { flex: none; display: grid; place-items: center; width: 30px; min-height: 36px; padding: 0; border: 0; border-radius: 6px; background: none; color: inherit; }
.mm-row button { cursor: pointer; }
.mm-row button:hover { background: var(--workspace-selected); color: var(--workspace-accent); }
.mm-row button[aria-disabled="true"] { opacity: .3; cursor: default; }
.mm-grip { cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.mm-row svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.mm-none { font-size: .8rem; color: var(--workspace-muted); border: 1px dashed var(--workspace-edge); border-radius: 8px; padding: 8px 10px; }
.mm-gap { height: 30px; }
.mm-dragging { opacity: .45; }
.mm-mark { height: 3px; border-radius: 2px; background: var(--workspace-accent); list-style: none; margin: -1px 0; }
@media (min-width: 761px) { .shell.mm-wide { grid-template-columns: 308px minmax(0, 1fr); } .shell.mm-wide .workspace, .shell.mm-wide > .workspace { opacity: .5; } }
@media (max-width: 760px), (pointer: coarse) {
  .mm-open, .mm-actions .btn { min-height: 44px; }
  .mm-row button, .mm-grip { width: 44px; min-height: 44px; }
}
@media (max-width: 760px) { .mm-editing ~ .mobile-nav { opacity: .5; } }`;
  document.head.appendChild(css);

  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const GRIP = icon('<path d="M5 8h14M5 12h14M5 16h14"/>'), UP = icon('<path d="m6 14 6-6 6 6"/>'), DOWN = icon('<path d="m6 10 6 6 6-6"/>');
  const EYE = icon('<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>');
  const EYE_OFF = icon('<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6zM4 20 20 4"/>');

  const openBtn = document.createElement('button');
  openBtn.type = 'button'; openBtn.className = 'mm-open'; openBtn.textContent = 'Edit menu';
  nav.insertAdjacentElement('afterend', openBtn);
  const live = document.createElement('div');
  live.className = 'mm-live'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
  document.body.appendChild(live);
  const say = text => { live.textContent = ''; setTimeout(() => { live.textContent = text; }, 30); };

  let draft = null, panel = null, scroller = null, inDrawer = false;
  const shell = document.querySelector('.shell');
  const listed = g => g.items.filter(i => allowed(i) && !draft.hidden.includes(i));
  // the heading-less section is only offered to someone who has something in it (Logins)
  const sections = () => draft.groups.filter(g => g.id !== LOOSE || g.items.some(allowed));

  const btn = (act, label, svg, off) => `<button type="button" data-mm="${act}" aria-label="${esc(label)}" title="${esc(label)}"${off ? ' aria-disabled="true"' : ''}>${svg}</button>`;
  const grip = `<span class="mm-grip" aria-hidden="true" title="Drag to move">${GRIP}</span>`;
  function itemRow(id, at, groups) {
    const g = groups[at], list = listed(g), i = list.indexOf(id), n = name(id);
    return `<li class="mm-row mm-item" data-id="${id}">${grip}<span class="mm-name">${esc(n)}</span>`
      + btn('up', 'Move ' + n + ' up', UP, at === 0 && i === 0)
      + btn('down', 'Move ' + n + ' down', DOWN, at === groups.length - 1 && i === list.length - 1)
      + (id === KEEP ? '<span class="mm-grip" aria-hidden="true"></span>' : btn('hide', 'Hide ' + n, EYE)) + '</li>';
  }
  function draw() {
    const groups = sections(), top = scroller.scrollTop;
    const hidden = draft.groups.flatMap(g => g.items).filter(i => allowed(i) && draft.hidden.includes(i));
    scroller.innerHTML = groups.map((g, at) => {
      const t = titles.get(g.id), list = listed(g);
      return `<div class="mm-sec" role="group" aria-label="${esc(t)}" data-group="${g.id}"><div class="mm-row mm-title">${grip}<span class="mm-name">${esc(t)}</span>`
        + btn('gup', 'Move the whole ' + t + ' group up', UP, at === 0)
        + btn('gdown', 'Move the whole ' + t + ' group down', DOWN, at === groups.length - 1)
        + `<span class="mm-grip" aria-hidden="true"></span></div><ul>${list.map(id => itemRow(id, at, groups)).join('') || '<li class="mm-none">Nothing here</li>'}</ul></div>`;
    }).join('') + `<div class="mm-sec" role="group" aria-label="Hidden" data-hidden><div class="mm-row mm-title"><span class="mm-grip" aria-hidden="true"></span><span class="mm-name">Hidden</span></div><ul>${
      hidden.map(id => `<li class="mm-row" data-id="${id}"><span class="mm-grip" aria-hidden="true"></span><span class="mm-name">${esc(name(id))}</span>${btn('show', 'Show ' + name(id), EYE_OFF)}</li>`).join('')
      || '<li class="mm-none">Nothing is hidden. Hidden pages can still be found with Quick search.</li>'}</ul></div>`;
    scroller.scrollTop = top;
  }
  const rowOf = id => scroller.querySelector(`li[data-id="${id}"]`);
  function focusOn(el) { if (el) { el.focus({ preventScroll: true }); el.closest('.mm-row').scrollIntoView({ block: 'nearest' }); } }
  function where(id) {
    const g = draft.groups.find(x => x.items.includes(id)), list = listed(g);
    return name(id) + ' moved to ' + titles.get(g.id) + ', ' + (list.indexOf(id) + 1) + ' of ' + list.length + '.';
  }
  // Takes an item out and puts it into a group, before another item (or at the end)
  function place(id, group, before) {
    draft.groups.forEach(g => { const i = g.items.indexOf(id); if (i >= 0) g.items.splice(i, 1); });
    const items = draft.groups.find(g => g.id === group).items, at = before ? items.indexOf(before) : -1;
    items.splice(at < 0 ? items.length : at, 0, id);
  }
  function stepItem(id, dir) {
    const groups = sections(), at = groups.findIndex(g => g.items.includes(id)), g = groups[at], list = listed(g), i = list.indexOf(id);
    if (list[i + dir]) {
      const other = list[i + dir], items = g.items;
      items.splice(items.indexOf(id), 1);
      items.splice(items.indexOf(other) + (dir > 0 ? 1 : 0), 0, id);
    } else {
      const next = groups[at + dir]; if (!next) return false;
      place(id, next.id, dir > 0 ? listed(next)[0] || next.items[0] : null);
    }
    return true;
  }
  // Moves a whole group to just before another one (or to the end)
  function moveGroup(id, before) {
    const g = draft.groups.splice(draft.groups.findIndex(x => x.id === id), 1)[0];
    const at = before ? draft.groups.findIndex(x => x.id === before) : -1;
    draft.groups.splice(at < 0 ? draft.groups.length : at, 0, g);
  }
  const groupSaid = id => { const s = sections(); return titles.get(id) + ' group moved, ' + (s.findIndex(g => g.id === id) + 1) + ' of ' + s.length + '.'; };

  function onClick(e) {
    const b = e.target.closest('button[data-mm]'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const act = b.dataset.mm;
    if (act === 'done') return done();
    if (act === 'cancel') return close('Changes cancelled.');
    if (act === 'usual') { draft = fit(null); draw(); say('The usual order is back. Press Done to keep it.'); return; }
    if (act === 'gup' || act === 'gdown') {
      const id = b.closest('[data-group]').dataset.group, s = sections(), at = s.findIndex(g => g.id === id);
      moveGroup(id, act === 'gup' ? s[at - 1].id : (s[at + 2] || {}).id);
      draw(); focusOn(scroller.querySelector(`[data-group="${id}"] [data-mm="${act}"]`)); say(groupSaid(id)); return;
    }
    const id = b.closest('li').dataset.id;
    if (act === 'hide') { draft.hidden.push(id); draw(); focusOn(rowOf(id).querySelector('button')); say(name(id) + ' is hidden.'); return; }
    if (act === 'show') { draft.hidden.splice(draft.hidden.indexOf(id), 1); draw(); focusOn(rowOf(id).querySelector('[data-mm="hide"]')); say(name(id) + ' is shown again. ' + where(id)); return; }
    if (stepItem(id, act === 'up' ? -1 : 1)) { draw(); focusOn(rowOf(id).querySelector(`[data-mm="${act}"]`)); say(where(id)); }
  }

  // ----- dragging by the handle (mouse, pen or finger): a line shows where it will land -----
  let drag = null;
  const mark = document.createElement('li'); mark.className = 'mm-mark'; mark.setAttribute('aria-hidden', 'true');
  const middle = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
  function aim() {
    const y = drag.y;
    if (drag.group) {
      const others = [...scroller.querySelectorAll('[data-group]')];
      const next = others.find(s => y < middle(s));
      drag.to = { before: next ? next.dataset.group : null };
      scroller.insertBefore(mark, next || scroller.querySelector('[data-hidden]'));
      return;
    }
    const secs = [...scroller.querySelectorAll('[data-group]')];
    const gapTo = s => { const r = s.getBoundingClientRect(); return y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; };
    const sec = secs.reduce((a, b) => (gapTo(b) < gapTo(a) ? b : a));
    const rows = [...sec.querySelectorAll('li[data-id]')], next = rows.find(r => y < middle(r));
    drag.to = { group: sec.dataset.group, before: next ? next.dataset.id : null };
    sec.querySelector('ul').insertBefore(mark, next || null);
  }
  function autoScroll() {
    if (!drag) return;
    const r = scroller.getBoundingClientRect(), edge = 46;
    const step = drag.y < r.top + edge ? -8 : drag.y > r.bottom - edge ? 8 : 0;
    if (step && drag.moved) { const was = scroller.scrollTop; scroller.scrollTop += step; if (scroller.scrollTop !== was) aim(); }
    drag.frame = requestAnimationFrame(autoScroll);
  }
  function onDown(e) {
    const g = e.target.closest('.mm-grip');
    if (!g || !g.firstElementChild || drag || e.button > 0) return;
    const row = g.closest('.mm-row'), group = row.classList.contains('mm-title');
    const box = group ? row.closest('[data-group]') : row;
    e.preventDefault();
    drag = { pointer: e.pointerId, group, id: group ? box.dataset.group : box.dataset.id, box, from: e.clientY, y: e.clientY, moved: false, to: null };
    addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onCancelDrag);
    drag.frame = requestAnimationFrame(autoScroll);
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    drag.y = e.clientY;
    if (!drag.moved && Math.abs(e.clientY - drag.from) < 5) return;
    drag.moved = true; drag.box.classList.add('mm-dragging');
    aim();
  }
  function stopDrag() {
    if (!drag) return null;
    const d = drag; drag = null;
    cancelAnimationFrame(d.frame); mark.remove(); d.box.classList.remove('mm-dragging');
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onCancelDrag);
    return d;
  }
  function onCancelDrag(e) { if (drag && e.pointerId === drag.pointer) stopDrag(); }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = stopDrag(); if (!d.moved || !d.to) return;
    if (d.group) {
      if (d.to.before !== d.id) moveGroup(d.id, d.to.before);
      draw(); focusOn(scroller.querySelector(`[data-group="${d.id}"] [data-mm="gup"]`)); say(groupSaid(d.id));
    } else {
      if (d.to.before !== d.id) place(d.id, d.to.group, d.to.before);
      draw(); focusOn(rowOf(d.id).querySelector('[data-mm="up"]')); say(where(d.id));
    }
  }

  function open() {
    if (panel) return;
    draft = copy(now); inDrawer = !backdrop.hidden;
    panel = document.createElement('div');
    panel.className = 'mm-edit'; panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', 'Edit menu');
    panel.innerHTML = `<div class="mm-head"><h2 tabindex="-1">Edit menu</h2><p>Drag by the lines, or use the arrows. The eye hides a page. This is only your menu, in all your companies.</p>
      <div class="mm-actions"><button type="button" class="btn primary" data-mm="done">Done</button><button type="button" class="btn" data-mm="cancel">Cancel</button><button type="button" class="btn" data-mm="usual">Put back the usual order</button></div></div>
      <div class="mm-scroll"></div>`;
    scroller = panel.querySelector('.mm-scroll');
    panel.addEventListener('click', onClick);
    panel.addEventListener('pointerdown', onDown);
    nav.insertAdjacentElement('beforebegin', panel);
    side.classList.add('mm-editing'); shell.classList.add('mm-wide');
    workspace.inert = true; bar.inert = true;   // nothing navigates while editing
    side.scrollTop = 0;
    draw();
    panel.querySelector('h2').focus();
    say('Editing the menu. Use the up and down buttons to move a page or a group. Press Done to keep the changes.');
  }
  function close(said) {
    if (!panel) return;
    stopDrag(); panel.remove(); panel = null; draft = null;
    side.classList.remove('mm-editing'); shell.classList.remove('mm-wide');
    workspace.inert = !backdrop.hidden; bar.inert = false;
    if (inDrawer && backdrop.hidden) $('navToggle').focus(); else openBtn.focus();
    say(said);
  }
  let saves = 0;
  async function done() {
    const was = now, next = copy(draft);
    close('Menu saved.');
    if (same(was, next)) return;
    saves++; now = next; apply(now);
    const menu = asSaved(next);
    if (!SV) { writeCache(menu); return; }
    try { await SV.post('/api/me/menu', { menu }); writeCache(menu); }
    catch (e) {
      now = was; apply(now);
      L.toast('Your menu was not saved, so it is back the way it was. Check your connection and try again.');
    }
  }
  openBtn.onclick = open;
  // closing the phone menu (Close, outside it, Back) leaves edit mode without saving
  new MutationObserver(() => { if (panel && inDrawer && backdrop.hidden) close('Changes cancelled.'); }).observe(backdrop, { attributes: true, attributeFilter: ['hidden'] });
  // the app's keys (Quick search, new transaction, import) wait; Escape cancels
  addEventListener('keydown', e => {
    if (!panel || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (drag) stopDrag(); else close('Changes cancelled.'); }
    else if ((e.ctrlKey || e.metaKey) && /^[kni]$/i.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // opening the phone menu puts the focus on the page you are on; if that one is hidden, on the first one shown
  $('navToggle').addEventListener('click', () => {
    if (backdrop.hidden || nav.contains(document.activeElement)) return;
    const first = [...nav.querySelectorAll('button[data-view]')].find(b => b.getClientRects().length); if (first) first.focus();
  });

  // ---------------- the website's copy wins ----------------
  if (SV) {
    const asked = saves;
    SV.api('/api/me/menu').then(r => {
      if (saves !== asked) return;   // changed here in the meantime
      const next = fit(r.menu);
      writeCache(r.menu ? asSaved(next) : null);
      if (same(next, now)) return;
      now = next; apply(now);
    }).catch(() => { /* the browser copy stays */ });
  }
})();
