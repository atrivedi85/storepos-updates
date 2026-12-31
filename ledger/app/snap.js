/* Snap receipt (trivedipos.com/books/snap): take a picture and pick the company, WITHOUT unlocking the books.
   The picture is locked here with a new key, and that key with this person's own public key: only their password opens it again. It waits on the
   server (cloud/src/ledger-snap.js) and is filed when that company is opened (receipts.js). What this page knows comes from this phone: bridge.js
   writes the user name, the public key and the company names into localStorage 'ld-snap' each time the books are unlocked here.
   No connection: the locked picture is kept on this phone and sent later. */
(function () {
  'use strict';
  const box = document.getElementById('snap'), cam = document.getElementById('cam'), pick = document.getElementById('pick');
  const MAX_PAGES = 4, LONG = 1600, KEY = 'ld-snap', LAST = 'ld-snap-last';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  let info = null, pages = [], find = '', waiting = [], kept = 0, sent = null, install = null, note = '', busy = false, state = 'start';
  try { info = JSON.parse(get(KEY)); } catch (e) { info = null; }
  if (!info || !info.user || !info.pub || !Array.isArray(info.cos)) info = null;
  const only = new URLSearchParams(location.search).get('c');
  const CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.6"/></svg>';

  // ---------------- pictures kept on this phone until there is a connection (already locked) ----------------
  const db = () => new Promise((ok, no) => { const r = indexedDB.open('ld-snap', 1); r.onupgradeneeded = () => r.result.createObjectStore('out', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, f) => { const d = await db(); try { return await new Promise((ok, no) => { const t = d.transaction('out', mode), q = f(t.objectStore('out')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); } };
  const outbox = () => run('readonly', s => s.getAll()).catch(() => []);

  async function call(url, body) {
    const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'x-ld': '1' }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    let d = {}; try { d = await r.json(); } catch (e) { /* not ours */ }
    if (!r.ok) { const e = new Error(d.error || 'The website answered ' + r.status); e.status = r.status; throw e; }
    return d;
  }
  const mineToo = x => !!info && (x.user === info.user || (!!x.pub && x.pub === info.pub));   // the same person after their sign-in name was changed
  let flushing = null;
  const flush = () => flushing || (flushing = (async () => {   // resolves with the ids that went out
    const gone = [];
    for (const x of await outbox()) {
      if (!mineToo(x)) continue;
      try { await call('/api/snap?file=' + encodeURIComponent(x.file), { id: x.id, key: x.key, iv: x.iv, ct: x.ct }); await run('readwrite', s => s.delete(x.id)); gone.push(x.id); }
      catch (e) { if (!e.status || e.status === 401 || e.status >= 500 || e.status === 429) break; note = e.message; break; }
    }
    kept = (await outbox()).filter(mineToo).length;
    return gone;
  })().finally(() => { flushing = null; }));

  async function small(file) {
    const bmp = await createImageBitmap(file), k = Math.min(1, LONG / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close();
    return cv.toDataURL('image/jpeg', 0.85);
  }
  async function add(files) {
    busy = true; note = ''; draw();
    for (const f of files) { if (pages.length >= MAX_PAGES) { note = 'One receipt can have ' + MAX_PAGES + ' pictures.'; break; } try { pages.push(await small(f)); } catch (e) { note = 'That picture could not be opened. Take it again.'; } }
    busy = false; if (pages.length) state = 'pick'; draw(); scrollTo(0, 0);
  }
  for (const el of [cam, pick]) el.addEventListener('change', () => { const f = Array.from(el.files || []); el.value = ''; if (f.length) add(f); });

  async function send(file) {
    if (busy || !pages.length) return;
    busy = true; note = ''; draw();
    try {
      const raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
      const pub = await crypto.subtle.importKey('spki', unb64(info.pub), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
      const text = new TextEncoder().encode(JSON.stringify({ v: 1, file, at: Date.now(), pages }));   // the company is locked in too, so it cannot be moved to another one
      const row = { id: hex(12), user: info.user, pub: info.pub, file, at: Date.now(), key: b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pub, raw)), iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text)) };
      await run('readwrite', s => s.put(row));
      const gone = await flush();
      try { localStorage.setItem(LAST, file); } catch (e) { /* asked again */ }
      pages = []; state = 'sent'; sent = { file, now: gone.includes(row.id) };
      load();
    } catch (e) { note = 'It was not saved: ' + e.message; }
    busy = false; draw(); scrollTo(0, 0);
  }

  const name = f => ((info ? info.cos : []).find(c => c.file === f) || {}).name || 'A company';
  async function load() {
    try { waiting = (await call('/api/snap/list')).list; } catch (e) { waiting = []; }
    draw();
  }
  function waitingBox() {
    const by = {}; waiting.forEach(x => { by[x.file] = (by[x.file] || 0) + 1; });
    const rows = Object.entries(by);
    return (kept ? `<div class="box" role="status"><b>${kept} on this phone, not sent yet.</b><p class="small muted">${note ? esc(note) : 'They go out by themselves when there is a connection and you are signed in.'}</p><button type="button" data-a="flush">Send now</button></div>` : '') +
      (rows.length ? `<div class="box"><b>Waiting for you to open the books</b>${rows.map(([f, n]) => `<div class="row"><span>${esc(name(f))}</span><span>${n} receipt${n === 1 ? '' : 's'}</span></div>`).join('')}</div>` : '');
  }
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  function shortcutBox() {
    if (standalone() || /TrivediApp/.test(navigator.userAgent) || window.trivediApp) return '';
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    return `<details class="box"><summary>Put a shortcut on my phone</summary>${install ? '<p class="muted small">It adds a “Snap receipt” icon next to your other apps.</p><button type="button" class="go" data-a="install">Add the shortcut</button>' :
      ios ? '<ol><li>In Safari, tap the Share button.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open the new icon once and sign in. Open Ledger Desk from it once, so it knows your companies.</li></ol>' :
        '<ol><li>In Chrome, tap the three dots at the top right.</li><li>Tap <b>Add to Home screen</b>, then <b>Install</b> or <b>Add</b>.</li></ol>'}</details>`;
  }
  function companies() {
    const last = [only, get(LAST)].find(f => f && info.cos.some(c => c.file === f)), q = find.trim().toLowerCase();
    const list = info.cos.filter(c => c.file !== last && (!q || c.name.toLowerCase().includes(q)));
    const top = last && (!q || name(last).toLowerCase().includes(q)) ? `<button type="button" class="go" data-a="send" data-f="${esc(last)}"${busy ? ' disabled' : ''}><span>${esc(name(last))}</span><small>${only === last ? 'this shortcut' : 'last time'}</small></button>` : '';
    return (top + list.map(c => `<button type="button" data-a="send" data-f="${esc(c.file)}"${busy ? ' disabled' : ''}><span>${esc(c.name)}</span></button>`).join('')) || '<p class="muted">No company with that name.</p>';
  }
  function draw() {
    if (!info || !info.cos.length) {
      box.innerHTML = `<h1>Snap receipt</h1><div class="box"><b>One time only: open Ledger Desk on this phone.</b><p class="muted">After you unlock your books here once, this page knows your companies. From then on you can snap receipts without unlocking.</p><div class="stack"><a class="btn go" href="/books/">Open Ledger Desk</a></div></div>`;
      return;
    }
    if (state === 'pick') {
      box.innerHTML = `<h1>Which company?</h1><p class="muted">Tap one and it is done.</p><div class="pages">${pages.map((p, i) => `<img src="${p}" alt="Picture ${i + 1}">`).join('')}</div>${note ? `<p class="bad" role="alert">${esc(note)}</p>` : ''}
        ${info.cos.length > 6 ? `<input type="search" id="find" placeholder="Find a company" aria-label="Find a company" value="${esc(find)}">` : ''}<div class="cos" id="cos">${companies()}</div>
        <div class="stack"><button type="button" data-a="cam"${busy ? ' disabled' : ''}>Add another page</button><button type="button" class="link" data-a="again">Throw it away</button></div>`;
      const f = document.getElementById('find'); if (f) f.oninput = () => { find = f.value; document.getElementById('cos').innerHTML = companies(); };
      return;
    }
    if (state === 'sent') {
      box.innerHTML = `<div class="center" role="status"><div class="tick" aria-hidden="true">✓</div><h1>${sent.now ? 'Done' : 'Kept on this phone'}</h1><p>${esc(name(sent.file))}</p><p class="muted small">${sent.now ? 'It is locked and waiting. It files itself the next time you open these books.' : 'No connection right now. It is sent by itself when you open this page again.'}</p></div>
        <div class="stack"><button type="button" class="go" data-a="cam">Take another</button></div>${waitingBox()}${shortcutBox()}`;
      return;
    }
    box.innerHTML = `<h1>Snap receipt</h1><p class="muted">${only && info.cos.some(c => c.file === only) ? 'For ' + esc(name(only)) : 'No need to unlock your books.'}</p><div class="stack"><button type="button" class="go cam" data-a="cam"${busy ? ' disabled' : ''}>${CAMERA}<span>Take a picture</span></button><button type="button" data-a="pick"${busy ? ' disabled' : ''}>Choose from my photos</button></div>
      ${note ? `<p class="bad" role="alert">${esc(note)}</p>` : ''}${waitingBox()}${shortcutBox()}<div class="stack"><a class="btn link" href="/books/">Open Ledger Desk</a></div>`;
  }
  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const a = b.dataset.a;
    if (a === 'cam') cam.click(); else if (a === 'pick') pick.click(); else if (a === 'send') send(b.dataset.f);
    else if (a === 'again') { pages = []; note = ''; state = 'start'; draw(); } else if (a === 'flush') { note = ''; await flush(); load(); }
    else if (a === 'install' && install) { const p = install; install = null; p.prompt(); draw(); }
  });
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; draw(); });
  addEventListener('online', () => flush().then(load));

  draw();
  (async () => {
    try {
      const me = await call('/api/me');
      if (info && me.username !== info.user) { try { localStorage.removeItem(KEY); localStorage.removeItem(LAST); } catch (e) { /* nothing kept */ } info = null; draw(); return; }   // someone else signed in on this phone
      if (info && me.pub && me.pub !== info.pub) { info = null; draw(); return; }   // their key changed: open the books once
    } catch (e) {
      if (e.status === 401) { box.innerHTML = '<h1>Snap receipt</h1><div class="box"><b>Sign in first.</b><p class="muted">You stay signed in on this phone after that.</p><div class="stack"><a class="btn go" href="/signin?next=%2Fbooks%2Fsnap">Sign in</a></div></div>'; return; }
    }
    if (info) { await flush(); await load(); }
  })();
})();
