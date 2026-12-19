'use strict';
// Takes pictures of the page in the browser pane (as on a computer and as on a phone) so the Mac's picture reader can check them.
// wc is the pane's webContents (or a fake in the tests): executeJavaScript, capturePage, and optionally enableDeviceEmulation / disableDeviceEmulation / isLoading.
// Never throws: when something does not work it returns fewer pictures (or none) and the build goes on as before.
const MAX_SHOT = 250000;   // letters of base64 per picture (the server accepts up to 300,000)
const VIEWS = [{ view: 'desktop', w: 1280, h: 800, out: 900 }, { view: 'phone', w: 390, h: 844, out: 390 }];
const sleepReal = ms => new Promise(r => setTimeout(r, ms));

async function encode(wc, outW) {
  let img = await wc.capturePage();
  const s = img.getSize(); if (!s || !s.width || !s.height) return '';
  if (s.width > outW) img = img.resize({ width: outW, quality: 'good' });
  for (const q of [60, 40, 25]) { const b64 = img.toJPEG(q).toString('base64'); if (b64.length <= MAX_SHOT) return b64; }
  return '';
}
async function waitLoaded(wc, sleep, ms) {
  const t0 = Date.now();
  while (typeof wc.isLoading === 'function' && wc.isLoading() && Date.now() - t0 < ms) await sleep(200);
}
// returns [{ view: 'desktop'|'phone', at: 'top'|'lower', shot: base64 }]
async function captureSite(wc, opts) {
  const o = opts || {}, sleep = o.sleep || sleepReal, out = [];
  try { await waitLoaded(wc, sleep, o.loadMs == null ? 10000 : o.loadMs); await sleep(o.settleMs == null ? 600 : o.settleMs); } catch (e) { return out; }
  for (const v of VIEWS) {
    let emulated = false;
    try {
      if (typeof wc.enableDeviceEmulation === 'function') {
        try {
          const sc = o.fit ? o.fit(v) : 1;
          // 'mobile' makes Chromium lay the page out 980 wide (the real-app test caught this); 'desktop' with a 390 view gives a true 390 phone width
          wc.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: { width: v.w, height: v.h }, viewPosition: { x: 0, y: 0 }, viewSize: { width: v.w, height: v.h }, deviceScaleFactor: 1, scale: sc });
          emulated = true; await sleep(o.settleMs == null ? 600 : o.settleMs);
        } catch (e) { emulated = false; }
      }
      const info = await wc.executeJavaScript('({w:window.innerWidth,h:window.innerHeight,sh:Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0)})', true);
      if (!info || !info.w) continue;
      if (v.view === 'phone' && info.w > 520) continue;   // the pane could not be made phone-sized: a wide picture would say nothing about the phone
      const top = await encode(wc, v.out); if (top) out.push({ view: v.view, at: 'top', shot: top });
      if (info.sh > info.h * 1.4) {   // one more picture further down (a long page); the first picture shows only the top
        await wc.executeJavaScript('window.scrollTo(0,' + Math.round(info.h * 0.9) + ')', true); await sleep(300);
        const low = await encode(wc, v.out); if (low) out.push({ view: v.view, at: 'lower', shot: low });
        await wc.executeJavaScript('window.scrollTo(0,0)', true);
      }
    } catch (e) { /* this view failed: go on with the other */ }
    finally { if (emulated) { try { wc.disableDeviceEmulation(); } catch (e) { /* gone */ } } }
  }
  return out.slice(0, 4);
}
module.exports = { captureSite, VIEWS, MAX_SHOT };
