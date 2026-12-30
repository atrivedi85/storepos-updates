'use strict';
// Google refuses sign-in ("Couldn't sign you in - this browser or app may not be secure") inside apps
// built on Chromium, even with "Electron" taken out of the browser name, because Chrome-only hints
// (Sec-CH-UA headers, navigator.userAgentData) give it away. Google does allow Firefox, so on Google's
// sign-in pages only, the browser pane presents itself as Firefox. Every other site sees normal Chrome.

const FIREFOX_UA = 'Mozilla/5.0 (' + (process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10.15' : 'Windows NT 10.0; Win64; x64') + '; rv:146.0) Gecko/20100101 Firefox/146.0';
const SIGNIN_HOSTS = ['accounts.google.com', 'accounts.youtube.com'];
const SIGNIN_URLS = SIGNIN_HOSTS.map(h => `https://${h}/*`);

function isGoogleSignIn(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && SIGNIN_HOSTS.includes(u.hostname); } catch { return false; }
}

// request headers as Firefox would send them: its user agent and no Chrome-only client hints
function firefoxHeaders(headers) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) if (!/^sec-ch-ua/i.test(k) && k.toLowerCase() !== 'user-agent') out[k] = v;
  out['User-Agent'] = FIREFOX_UA;
  return out;
}

// wire it up for the browser pane (session + its web contents); chromeUA = the normal pane user agent
function attach(paneSes, wc, chromeUA) {
  paneSes.webRequest.onBeforeSendHeaders({ urls: SIGNIN_URLS }, (d, cb) => cb({ requestHeaders: firefoxHeaders(d.requestHeaders) }));
  let reloaded = '';
  const pick = url => { const want = isGoogleSignIn(url) ? FIREFOX_UA : chromeUA; if (wc.getUserAgent() !== want) wc.setUserAgent(want); };
  wc.on('did-start-navigation', (e, url, _inPage, isMainFrame) => {
    const u = (e && e.url) || url; const main = e && typeof e.isMainFrame === 'boolean' ? e.isMainFrame : isMainFrame;
    if (main && u) pick(u);
  });
  // the very first Google page may have started before the switch: if its scripts still see Chrome, load it again once
  wc.on('did-navigate', async (_e, url) => {
    if (!isGoogleSignIn(url) || reloaded === url) return;
    try { const ua = await wc.executeJavaScript('navigator.userAgent', true); if (ua !== FIREFOX_UA) { reloaded = url; wc.setUserAgent(FIREFOX_UA); wc.reload(); } } catch {}
  });
}

module.exports = { FIREFOX_UA, isGoogleSignIn, firefoxHeaders, attach };
