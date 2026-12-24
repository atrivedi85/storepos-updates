/* "Just say it": the box at the top of the OTA page. The words go to Ask Hotel Desk, which reads them (cloud/src/hotel-otachat.js),
   shows a card and changes nothing until it is pressed. */
const OTA_SAY = ['105 OTA only', '106 walk-in only', '107 website only', 'Stop all OTA sales today'];
const otaSayBox = () => `<div class="card otasay"><form data-otasay><label for="otaQ">Just say it</label><input id="otaQ" maxlength="300" autocomplete="off" placeholder="Like: 105 OTA only">${typeof micBtn === 'function' ? micBtn('otaQ', true) : ''}<button type="submit" class="btn blue">Go</button></form>
  <div class="otasayex">${OTA_SAY.map(x => `<button type="button" data-otaex="${esc(x)}">${esc(x)}</button>`).join('')}<span>You see a card first. Nothing changes until you press Yes.</span></div></div>`;
function otaSay(text) { text = String(text || '').trim(); if (!text) return; asOpen(); asSend(text); }
document.addEventListener('submit', e => { const f = e.target.closest && e.target.closest('[data-otasay]'); if (!f) return; e.preventDefault(); const i = f.querySelector('input'), t = i.value; i.value = ''; otaSay(t); });
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-otaex]'); if (b) otaSay(b.dataset.otaex); });
