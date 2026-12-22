/* Ledger Desk: the photos kept with entries (scanned bills and receipts).
   1. Backup: a company that has photos saves one .ldbackup file with the books AND the photos. The photos go in exactly as the
      server holds them (locked); their keys are inside the books part. A company without photos saves the same .json as before.
      The file is made and read one photo at a time, so a big one does not have to fit in memory.
   2. Deleting: when an entry with a photo is deleted, the photo is noted in the books (S.photoTrash) and removed from the server
      a little later, once Undo is gone and the books without the entry are saved. Undo keeps the photo. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, P = window.ledgerPhotos;
  if (!L || !SV || !P) return;
  const { acts, views, save, toast, modal, closeModal, esc, today } = L;
  const HEAD = 'LEDGERDESK-BACKUP-2';
  const enc = encodeURIComponent;
  const canEdit = () => SV.current().role !== 'view';

  const entries = books => (books.txns || []).concat((books.business || {}).documents || []);
  function attached(books) {
    const all = new Map();
    for (const e of entries(books)) for (const a of e.att || []) if (a && a.id) all.set(a.id, a);
    return all;
  }

  // ---------------- deleting ----------------
  // Call with the entries that were just removed (the caller saves). Nothing is removed from the server here.
  function deleted(gone) {
    const ids = gone.flatMap(e => (e.att || []).map(a => a.id)).filter(Boolean);
    if (!ids.length) return;
    const have = new Set((L.S.photoTrash || []).map(x => x.id));
    L.S.photoTrash = (L.S.photoTrash || []).concat(ids.filter(id => !have.has(id)).map(id => ({ id, at: Date.now() })));
  }
  let sweeping = false;
  async function sweep() {
    if (sweeping || !canEdit() || !SV.current().saved || !(L.S.photoTrash || []).length) return;
    const wait = window.ledgerPhotoWait === undefined ? 15000 : window.ledgerPhotoWait;   // longer than the Undo message stays
    const due = () => { const used = attached(L.S); return (L.S.photoTrash || []).filter(x => !used.has(x.id) && Date.now() - x.at >= wait).map(x => x.id); };
    sweeping = true;
    try {
      const used = attached(L.S);
      if (L.S.photoTrash.some(x => used.has(x.id))) { L.S.photoTrash = L.S.photoTrash.filter(x => !used.has(x.id)); if (!L.S.photoTrash.length) delete L.S.photoTrash; save(); }   // brought back
      if (!due().length) return;
      save(); await SV.flushed();
      if (!SV.saveOk()) return;   // the server must have the books without them first
      const ids = due().slice(0, 500);
      if (!ids.length) return;
      await SV.post('/api/attach/delete', { file: SV.current().file, ids });
      const done = new Set(ids);
      L.S.photoTrash = (L.S.photoTrash || []).filter(x => !done.has(x.id));
      if (!L.S.photoTrash.length) delete L.S.photoTrash;
      save();
    } catch (e) { /* tried again on the next round */ }
    finally { sweeping = false; }
  }
  setInterval(() => { void sweep(); }, 4000);

  // ---------------- progress ----------------
  function progress(title, total) {
    modal(`<h2>${esc(title)}</h2><p id="bkText" role="status">Starting…</p><progress id="bkBar" max="${total || 1}" value="0" style="width:100%"></progress>
      <div class="actions"><button class="btn" id="bkStop">Cancel</button></div>`, card => { card.querySelector('#bkStop').onclick = closeModal; });
    const bar = document.getElementById('bkBar'), text = document.getElementById('bkText');
    return {
      get cancelled() { return !bar.isConnected; },   // Cancel, Escape or a tap outside
      step(done, label) { bar.value = done; text.textContent = label; },
      close() { if (bar.isConnected) closeModal(); }
    };
  }
  const cancelled = () => Object.assign(new Error('cancelled'), { cancelled: true });
  async function tryThrice(work) {
    for (let n = 1; ; n++) {
      try { return await work(); }
      catch (e) { if (n >= 3 || (e.status >= 400 && e.status < 500)) throw e; await new Promise(r => setTimeout(r, 700 * n)); }
    }
  }

  // ---------------- backup ----------------
  const fileName = ext => 'LedgerDesk-backup-' + String(L.S.company || 'books').replace(/[\\/:*?"<>|]/g, '').trim() + '-' + today() + ext;
  const plainBackup = acts.backup;
  let busy = false;
  async function backup() {
    const list = [...attached(L.S).keys()];
    if (!list.length) return plainBackup();
    if (busy) return;
    busy = true;
    const file = SV.current().file, books = Object.assign({}, L.S);
    delete books.photoTrash;
    const parts = [new Blob([HEAD + '\n' + JSON.stringify(books) + '\n'])];
    const bar = progress('Saving your backup', list.length);
    let saved = 0, missing = 0;
    try {
      for (let i = 0; i < list.length; i++) {
        if (bar.cancelled) throw cancelled();
        bar.step(i, 'Photo ' + (i + 1) + ' of ' + list.length + '…');
        try {
          const box = await tryThrice(() => SV.api('/api/attach?file=' + enc(file) + '&id=' + enc(list[i])));
          parts.push(new Blob([JSON.stringify({ id: list[i], iv: box.iv, ct: box.ct }) + '\n']));   // a Blob can live on disk
          saved++;
        } catch (e) { if (e.status !== 404) throw e; missing++; }
      }
      if (bar.cancelled) throw cancelled();
      parts.push(new Blob([JSON.stringify({ end: true, photos: saved }) + '\n']));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' })); a.download = fileName('.ldbackup');
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
      bar.close();
      toast('Backup saved with ' + saved + ' photo' + (saved === 1 ? '' : 's') + (missing ? '. ' + missing + ' could not be found on the server and ' + (missing === 1 ? 'is' : 'are') + ' not in it.' : '.'));
    } catch (e) {
      bar.close();
      toast(e.cancelled ? 'Backup cancelled. No file was saved.' : 'No backup was saved: ' + e.message);
    } finally { busy = false; }
  }
  acts.backup = backup;

  // ---------------- restore ----------------
  async function* lines(file) {
    const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
    let parts = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      let from = 0, i;
      while ((i = value.indexOf('\n', from)) >= 0) { parts.push(value.slice(from, i)); yield parts.join(''); parts = []; from = i + 1; }
      parts.push(value.slice(from));
    }
    const rest = parts.join('');
    if (rest) yield rest;
  }
  const hasPhotos = async file => (await file.slice(0, HEAD.length).text()) === HEAD;
  // Reads the books part now; send() puts the photos back on the server. The books are only replaced after send() succeeds.
  async function readBackup(file) {
    const it = lines(file);
    await it.next();
    const data = JSON.parse((await it.next()).value);
    async function send() {
      if (!canEdit()) throw new Error('This company was shared with you to look at only.');
      const total = attached(data).size, company = SV.current().file;
      const bar = progress('Putting the photos back', total);
      const added = [];
      try {
        save(); await SV.flushed();   // the company has to be on the server before a photo can be filed under it
        let count = 0, ended = false;
        for await (const line of it) {
          if (bar.cancelled) throw cancelled();
          if (!line) continue;
          let row; try { row = JSON.parse(line); } catch (e) { break; }
          if (row.end) { ended = row.photos === count; break; }
          bar.step(count, 'Photo ' + (count + 1) + ' of ' + total + '…');
          const r = await tryThrice(() => SV.post('/api/attach?file=' + enc(company), { id: row.id, iv: row.iv, ct: row.ct }));
          if (!r.had) added.push(r.id);
          count++;
        }
        if (!ended) throw new Error('The backup file is cut off or damaged.');
        if (bar.cancelled) throw cancelled();
        bar.close();
      } catch (e) {
        bar.close();
        if (added.length) { try { await SV.post('/api/attach/delete', { file: company, ids: added }); } catch (x) { /* left behind, harmless */ } }
        throw e;
      }
    }
    return { data, send };
  }

  Object.assign(P, { backup, hasPhotos, readBackup, deleted, sweep });
  const settings = views.settings;
  views.settings = () => settings().replace('<div class="toolbar"><button class="btn" data-act="exportAll">',
    `<p class="small muted">${attached(L.S).size ? 'The backup includes your ' + attached(L.S).size + ' receipt and bill photo' + (attached(L.S).size === 1 ? '' : 's') + '. Keep the file somewhere private.' : 'Receipt and bill photos are included in the backup.'}</p><div class="toolbar"><button class="btn" data-act="exportAll">`);
  if (L.view === 'settings') L.render();
})();
