/* Hotel Desk: "Check Out & Re-Check In" card (owner, Dec 13 2026). Server: cloud/src/hotel-recheck.js (op 'recheck').
   One card: nights of the new stay; the old folio's balance on the right; a damage charge (optional) that the deposit pays first;
   a choice whether what is left (deposit / credit, or money owed) moves to the new folio. Nothing changes until the green button. */
async function recheckOpen(id) {
  let P; try { P = await op('recheck', { id, preview: true }); } catch (e) { return toast(e.message, true); }
  const $m = s => document.querySelector('#rci ' + s), usdc = n => '$' + (Math.abs(n) / 100).toFixed(2), day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const old = document.getElementById('rci'); if (old) old.remove();
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="rci"><div class="mbox rci"><div class="mtitle">Check Out &amp; Re-Check In <span class="rci-who">Room ${esc(P.room)} · ${esc(P.name)}</span></div>
    <div class="rci-grid"><div>
      <label class="rci-l">New stay, nights</label><div class="rci-row"><input id="rciN" type="number" min="1" max="365" value="${P.nights}" inputmode="numeric"><span id="rciDates"></span></div>
      <label class="rci-l">Rate (same as the guest has now)</label><div class="rci-row"><b>${usdc(P.rate)} a night</b><span class="rci-mut">Room ${esc(P.room)}, same room</span></div>
      ${P.canDamage ? `<label class="rci-l">Damages in the room? (charged on the OLD folio first)</label><div class="rci-row"><input id="rciD" inputmode="decimal" placeholder="0.00"><input id="rciDN" placeholder="What was damaged (optional)" style="flex:1"></div>` : ''}
      <div id="rciMoveBox"></div>
    </div><aside class="rci-side"><div class="rci-cap">Old folio ${esc(P.conf)}</div><div class="rci-bal" id="rciBal"></div><div class="rci-cap" id="rciBalCap"></div>
      <hr><div class="rci-cap">After damages</div><div class="rci-bal sm" id="rciAfter"></div>
      <hr><div class="rci-cap">Goes to the new folio</div><div class="rci-bal sm" id="rciMoved"></div></aside></div>
    <div class="rci-what"><b>What will happen</b><ul id="rciList"></ul></div>
    <div class="rci-err" id="rciErr"></div>
    <div class="mfoot"><button class="btn" id="rciNo">Cancel</button><button class="btn green" id="rciGo">Check out &amp; re-check in</button></div></div></div>`);
  let move = true;
  const cents = v => { const n = Math.round(Number(String(v || '').replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) && n > 0 ? n : 0; };
  const draw = () => {
    const n = Math.max(1, Math.min(365, Math.round(Number($m('#rciN').value)) || 1)), dmg = $m('#rciD') ? cents($m('#rciD').value) : 0, bal = P.balance, after = bal + dmg;
    const word = b => b < 0 ? usdc(b) + ' credit' : b > 0 ? usdc(b) + ' owed' : '$0.00';
    $m('#rciDates').textContent = day(P.arrive) + ' → ' + day(add(P.arrive, n));
    $m('#rciBal').textContent = usdc(bal); $m('#rciBal').className = 'rci-bal ' + (bal < 0 ? 'cr' : bal > 0 ? 'ow' : '');
    $m('#rciBalCap').textContent = bal < 0 ? 'credit (deposit) on the folio' : bal > 0 ? 'still owed by the guest' : 'nothing owed, no credit';
    $m('#rciAfter').textContent = word(after); $m('#rciAfter').className = 'rci-bal sm ' + (after < 0 ? 'cr' : after > 0 ? 'ow' : '');
    $m('#rciMoved').textContent = after !== 0 && move ? word(after) : 'Nothing';
    $m('#rciMoveBox').innerHTML = after === 0 ? '' : `<label class="rci-l">${after < 0 ? 'The ' + usdc(after) + ' credit (deposit) that is left' : 'The ' + usdc(after) + ' the guest still owes'}</label>
      <label class="rci-opt"><input type="radio" name="rciMove" value="1" ${move ? 'checked' : ''}> <span><b>Move it to the new folio</b>${after < 0 ? ' (the deposit carries over)' : ' (the guest pays it on the new folio)'}</span></label>
      <label class="rci-opt"><input type="radio" name="rciMove" value="0" ${move ? '' : 'checked'}> <span><b>${after < 0 ? 'Leave it on the old folio' : 'Do not move it'}</b>${after < 0 ? ' (refund it from the old folio; take a new deposit on the new one)' : ' (take the payment on the old folio first)'}</span></label>`;
    document.querySelectorAll('#rci input[name=rciMove]').forEach(x => { x.onchange = () => { move = x.value === '1'; draw(); }; });
    const L = [];
    if (dmg) L.push('A damages charge of <b>' + usdc(dmg) + '</b> is posted on the old folio ' + esc(P.conf) + '.');
    L.push('Folio <b>' + esc(P.conf) + '</b> is checked out today.');
    L.push('A <b>new reservation with a new confirmation number</b> is made for ' + n + (n === 1 ? ' night' : ' nights') + ', same guest details, same room, same rate.');
    L.push(P.hasId || P.signed ? 'The <b>ID' + (P.signed ? ' and signature' : '') + '</b> on file ' + (P.signed ? 'are' : 'is') + ' copied to the new reservation.' : 'There is no ID photo on file to copy.');
    if (after !== 0 && move) L.push('The <b>' + word(after) + '</b> moves to the new folio (one line on each folio).');
    else if (after < 0) L.push('The <b>' + usdc(after) + ' credit stays on the old folio</b>. The new folio starts at $0.00, so take a new deposit there.');
    else if (after > 0) L.push('<span class="rci-warn">The old folio still owes ' + usdc(after) + ': take the payment first, or choose "Move it to the new folio".</span>');
    const dep = add(P.arrive, n);   // out of order on this room follows the guest (Dec 27 2026): it moves back to start on the new check-out date
    for (const b of (P.blocks || []).filter(b => b.start < dep)) L.push('Room ' + esc(P.room) + ' is <b>out of order from ' + day(b.start) + '</b>' + (b.reason ? ' (' + esc(b.reason) + ')' : '') + '. That <b>moves back to start ' + day(dep) + '</b>' + (b.end < dep ? ' and becomes that one day, because the new stay runs past its end (' + day(b.end) + ').' : ', and still ends ' + day(b.end) + '.'));
    L.push('The guest is checked in on the new folio. The room is <b>not</b> marked dirty.');
    $m('#rciList').innerHTML = L.map(x => '<li>' + x + '</li>').join(''); $m('#rciGo').disabled = after > 0 && !move;
  };
  $m('#rciN').oninput = draw; if ($m('#rciD')) $m('#rciD').oninput = draw; draw();
  const close = () => { const b = document.getElementById('rci'); if (b) b.remove(); };
  $m('#rciNo').onclick = close;
  $m('#rciGo').onclick = async () => {
    const btn = $m('#rciGo'); btn.disabled = true; $m('#rciErr').textContent = '';
    try {
      const x = await op('recheck', { id, nights: $m('#rciN').value, damage: $m('#rciD') ? $m('#rciD').value : '', damageNote: $m('#rciDN') ? $m('#rciDN').value : '', move });
      close(); $('#modal').innerHTML = ''; ED = null; FO = null; await refresh();
      toast('Checked out ' + x.oldConf + ' and re-checked in as ' + x.conf + '.' + (x.blockMoved ? ' Out of order now starts ' + day(x.blockMoved) + '.' : '')); openFolio(x.id);
    } catch (e) { $m('#rciErr').textContent = e.message; btn.disabled = false; }
  };
}
