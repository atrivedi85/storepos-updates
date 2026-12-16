// Hotel Desk: split payment (owner, Dec 6 2026: the desk asked how to take one bill with two ways of paying, e.g. part cash, part card).
// On the Post Payment page ("Transaction Detail") a tick "Split payment" shows a second method and amount. SAVE posts two ordinary
// payments, one after the other, each on its own method (so the shift report counts cash as cash and the card as the card).
// The second amount fills itself with what is left of the balance. Loaded after app.js; app.js calls splitHtml / splitRead / splitRows.
'use strict';
const SPLIT_SKIP = ['GR', 'PO', 'RW'];   // refunds, paid-outs and reward points are not part of a split
function splitHtml(codes, R) {
  const list = codes.filter(k => !SPLIT_SKIP.includes(k.code)); if (list.length < 2) return '';
  return `<label class="trow splitrow" id="p_splitRow"><span>Split payment:</span><span class="splitck"><input type="checkbox" id="p_split"> The guest pays with two methods (for example part cash, part card)</span></label>
    <div id="p_splitBox" hidden><div class="splithead">Second payment</div>
      ${R('Payment Method', `<select id="p2_code">${list.map(k => `<option value="${esc(k.code)}">${esc(k.name)}</option>`).join('')}</select>`, '', 1)}
      ${R('Amount', '<input id="p2_amt" inputmode="decimal" placeholder="0.00">', '', 1)}
      ${R('Card last 4', '<input id="p2_last4" maxlength="4" inputmode="numeric" class="short">', 'p2_l4row')}
      ${(S.config.payFeePct || 0) > 0 ? `<div class="trow" id="p2_feeRow" hidden><span>Card Fee:</span><span class="pfee"><input type="checkbox" id="p2_fee" checked><label for="p2_fee">Add ${esc(String(S.config.payFeePct))}% card fee</label><b id="p2_feeAmt"></b></span></div><div class="trow" id="p2_feeTotRow" hidden><span>Charge the Card:</span><b id="p2_feeTot" class="pfeetot"></b></div>` : ''}
      <div class="trow"><span>Total paid now:</span><b id="p_splitTot"></b></div></div>`;
}
// Shows or hides the second payment, and keeps its amount = what is left of the balance (until the desk types its own number there).
function splitRows(fromAmt) {
  const ck = $('#p_split'), box = $('#p_splitBox'); if (!ck || !box) return;
  const first = $('#p_code').value, can = !SPLIT_SKIP.includes(first); $('#p_splitRow').hidden = !can; if (!can) ck.checked = false;
  box.hidden = !ck.checked; if (!ck.checked) return;
  const bal = Math.max(0, FO.balance || 0), a1 = $('#p_amt'), a2 = $('#p2_amt'), c2 = $('#p2_code');
  if (!box.dataset.init) {   // first time: half and half would be a guess, so the first amount is left alone unless it is the whole balance
    box.dataset.init = '1'; if (c2.value === first) { const o = [...c2.options].find(x => x.value !== first); if (o) c2.value = o.value; }
    if (bal > 0 && toCents(a1.value) === bal) { a1.value = ''; a1.focus(); }
  }
  const v1 = toCents(a1.value) || 0; if (!a2.dataset.own || fromAmt === 'reset') { const rest = bal - v1; a2.value = v1 > 0 && rest > 0 ? (rest / 100).toFixed(2) : ''; }
  $('#p2_l4row').hidden = (S.config.codes.find(x => x.code === c2.value) || {}).type !== 'CRED'; split2FeeCalc();
  const tot = v1 + (toCents(a2.value) || 0); $('#p_splitTot').innerHTML = money(tot) + (bal > 0 ? ` <span class="hint">of ${money(bal)} owed${tot < bal ? ' · ' + money(bal - tot) + ' still open' : tot > bal ? ' · ' + money(tot - bal) + ' more than owed' : ''}</span>` : '');
}
// Called by postSave before anything is posted: null when there is no split; throws when the second payment is not filled in right.
function splitRead() {
  const ck = $('#p_split'); if (!ck || !ck.checked || $('#p_splitRow').hidden) return null;
  const amount = toCents($('#p2_amt').value); if (!(amount > 0)) throw new Error('Type the amount of the second payment.');
  const code = $('#p2_code').value; if (code === $('#p_code').value && code === 'CA') throw new Error('Both payments are Cash. Pick a different method for the second one, or take it as one cash payment.');
  const k = S.config.codes.find(x => x.code === code) || {}, last4 = k.type === 'CRED' ? ($('#p2_last4').value || '').trim() : ''; if (last4 && !/^\d{4}$/.test(last4)) throw new Error('The last 4 digits of the second card must be 4 numbers.');
  return { code, amount, last4, name: k.name || code, cardFee: split2FeeOn() && $('#p2_fee').checked };
}
// Card fee on the second payment (owner, Dec 16 2026: a split with a card as the second payment did not add the 3% fee).
// Same rule as the first payment (payFeeOn in app.js): a card method, the fee set in Setup, and the box ticked. The server posts the fee.
const split2FeeOn = () => { const c2 = $('#p2_code'), k = c2 && S.config.codes.find(x => x.code === c2.value); return !!(k && k.type === 'CRED' && (S.config.payFeePct || 0) > 0 && $('#p2_fee')); };
function split2FeeCalc() {
  const row = $('#p2_feeRow'); if (!row) return; const on = split2FeeOn(); row.hidden = !on; $('#p2_feeTotRow').hidden = !on || !$('#p2_fee').checked; if (!on) return;
  const amt = toCents($('#p2_amt').value) || 0, fee = payFeeOf(amt);
  $('#p2_feeAmt').textContent = amt > 0 ? '+ ' + money(fee) : ''; $('#p2_feeTot').textContent = money(amt + ($('#p2_fee').checked ? fee : 0));
}
document.addEventListener('change', e => { if (e.target.id === 'p_split' || e.target.id === 'p2_code' || e.target.id === 'p_code') splitRows(); if (e.target.id === 'p2_fee') split2FeeCalc(); });
document.addEventListener('input', e => { if (e.target.id === 'p2_amt') { e.target.dataset.own = e.target.value.trim() ? '1' : ''; splitRows(); } if (e.target.id === 'p_amt') splitRows(); });
document.addEventListener('change', e => { if (['p_code', 'p_incl', 'p_once', 'p_recur'].includes(e.target.id) && typeof chargeTaxHint === 'function') chargeTaxHint(); });
document.addEventListener('input', e => { if (e.target.id === 'p_amt' && typeof chargeTaxHint === 'function') chargeTaxHint(); });
