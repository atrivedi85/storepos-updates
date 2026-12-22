/* For the test phone's older web view only (served by test/e2e/site.mjs, never by the website): the newer JavaScript PdfStudio's viewer uses. */
(() => {
  if (!URL.parse) URL.parse = (u, b) => { try { return new URL(u, b); } catch (e) { return null; } };
  if (!Promise.try) Promise.try = function (f, ...a) { return new Promise(r => r(f(...a))); };
  for (const C of [Map, WeakMap]) {
    if (!C.prototype.getOrInsertComputed) C.prototype.getOrInsertComputed = function (k, f) { if (!this.has(k)) this.set(k, f(k)); return this.get(k); };
    if (!C.prototype.getOrInsert) C.prototype.getOrInsert = function (k, v) { if (!this.has(k)) this.set(k, v); return this.get(k); };
  }
  if (!Math.sumPrecise) Math.sumPrecise = l => { let s = 0; for (const v of l) s += v; return s; };
  const P = Uint8Array.prototype;
  if (!P.toHex) P.toHex = function () { return Array.from(this, b => b.toString(16).padStart(2, '0')).join(''); };
  if (!P.toBase64) P.toBase64 = function () { let s = ''; for (let i = 0; i < this.length; i += 32768) s += String.fromCharCode(...this.subarray(i, i + 32768)); return btoa(s); };
  if (!Uint8Array.fromBase64) Uint8Array.fromBase64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
})();
