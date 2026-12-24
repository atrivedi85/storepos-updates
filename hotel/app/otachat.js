/* "Just say it": the box on the OTA page. The words go to Ask Hotel Desk, which reads them (cloud/src/hotel-otachat.js),
   shows a card and changes nothing until it is pressed. To use it, put otaSayBox() in a page's HTML. */
const OTA_SAY = ['105 OTA only', '106 walk-in only', 'All kings OTA and walk-in'];
const otaSayBox = () => `<div class="otasay"><b>Just say it</b><p class="hint">Type or say which rooms are sold online. You see a card first; nothing changes until you press the button.</p>
  <form data-otasay><input id="otaQ" maxlength="300" autocomplete="off" aria-label="Say what to sell online" placeholder="Like: 105 OTA only">${typeof micBtn === 'function' ? micBtn('otaQ', true) : ''}<button type="submit" class="btn blue">Go</button></form>
  <div class="otasayex">${OTA_SAY.map(x => `<button type="button" class="asx" data-otaex="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`;
function otaSay(text) { text = String(text || '').trim(); if (!text) return; asOpen(); asSend(text); }
document.addEventListener('submit', e => { const f = e.target.closest && e.target.closest('[data-otasay]'); if (!f) return; e.preventDefault(); const i = f.querySelector('input'), t = i.value; i.value = ''; otaSay(t); });
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-otaex]'); if (b) otaSay(b.dataset.otaex); });
