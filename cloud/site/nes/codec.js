// Packs the game's screen and sound small enough to send 60 times a second. Every picture is sent as "what changed since the
// last picture the other phone said it has", so a lost packet never freezes or smears the screen.
(function (root) {
  const fl = root.fflate || require('./fflate.js');
  function encode(cur, ref, w, h) {   // 8x8 blocks of RGB565; only the changed ones
    const tw = w >> 3, th = h >> 3, map = new Uint8Array(Math.ceil(tw * th / 8)), out = new Uint8Array(tw * th * 129); let o = 0; const col = new Uint16Array(4);
    for (let ty = 0, t = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++, t++) {
      const base = ty * 8 * w + tx * 8;
      if (ref) { let same = true; for (let y = 0; y < 8 && same; y++) for (let x = 0, p = base + y * w; x < 8; x++, p++) if (cur[p] !== ref[p]) { same = false; break; } if (same) continue; }
      map[t >> 3] |= 1 << (t & 7);
      let n = 0;
      for (let y = 0; y < 8 && n < 5; y++) for (let x = 0, p = base + y * w; x < 8; x++, p++) { const c = cur[p]; let k = 0; while (k < n && col[k] !== c) k++; if (k === n) { if (n === 4) { n = 5; break; } col[n++] = c; } }
      out[o++] = n;
      if (n === 5) { for (let y = 0; y < 8; y++) for (let x = 0, p = base + y * w; x < 8; x++, p++) { out[o++] = cur[p] & 255; out[o++] = cur[p] >> 8; } continue; }
      for (let k = 0; k < n; k++) { out[o++] = col[k] & 255; out[o++] = col[k] >> 8; }
      if (n > 1) for (let y = 0; y < 8; y++) { let a = 0, b = 0; for (let x = 0, p = base + y * w; x < 8; x++, p++) { let k = 0; while (col[k] !== cur[p]) k++; a |= (k & 1) << x; b |= (k >> 1) << x; } out[o++] = a; if (n > 2) out[o++] = b; }
    }
    const all = new Uint8Array(map.length + o); all.set(map); all.set(out.subarray(0, o), map.length); return fl.deflateSync(all, { level: 1 });
  }
  function decode(data, ref, w, h) {
    const d = fl.inflateSync(data), tw = w >> 3, th = h >> 3, out = ref ? new Uint16Array(ref) : new Uint16Array(w * h), col = [0, 0, 0, 0]; let o = Math.ceil(tw * th / 8);
    for (let ty = 0, t = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++, t++) {
      if (!(d[t >> 3] & (1 << (t & 7)))) continue;
      const base = ty * 8 * w + tx * 8, n = d[o++];
      if (n === 5) { for (let y = 0; y < 8; y++) for (let x = 0, p = base + y * w; x < 8; x++, p++) { out[p] = d[o] | d[o + 1] << 8; o += 2; } continue; }
      for (let k = 0; k < n; k++) { col[k] = d[o] | d[o + 1] << 8; o += 2; }
      for (let y = 0; y < 8; y++) { const a = n > 1 ? d[o++] : 0, b = n > 2 ? d[o++] : 0; for (let x = 0, p = base + y * w; x < 8; x++, p++) out[p] = col[(a >> x & 1) | (b >> x & 1) << 1]; }
    }
    return out;
  }
  // sound: 4 bits a sample (IMA ADPCM), every packet can be played on its own
  const ST = new Int32Array(89), IX = [-1, -1, -1, -1, 2, 4, 6, 8]; { let v = 7; for (let i = 0; i < 89; i++) { ST[i] = Math.round(v); v *= 1.1; } }
  function step(s, n) { const q = ST[s.i]; let d = q >> 3; if (n & 4) d += q; if (n & 2) d += q >> 1; if (n & 1) d += q >> 2; s.p = Math.max(-32768, Math.min(32767, s.p + (n & 8 ? -d : d))); s.i = Math.max(0, Math.min(88, s.i + IX[n & 7])); return s.p; }
  function packSound(pcm, s) {   // [count, first value, step] then two samples a byte
    const o = new Uint8Array(5 + (pcm.length + 1 >> 1)), v = new DataView(o.buffer); v.setUint16(0, pcm.length); v.setInt16(2, s.p); o[4] = s.i;
    for (let i = 0; i < pcm.length; i++) { let d = pcm[i] - s.p, n = 0, q = ST[s.i]; if (d < 0) { n = 8; d = -d; } if (d >= q) { n |= 4; d -= q; } if (d >= q >> 1) { n |= 2; d -= q >> 1; } if (d >= q >> 2) n |= 1; step(s, n); o[5 + (i >> 1)] |= n << (i & 1 ? 4 : 0); }
    return o;
  }
  function openSound(b) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint16(0), s = { p: v.getInt16(2), i: b[4] }, o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = step(s, b[5 + (i >> 1)] >> (i & 1 ? 4 : 0) & 15) / 32768; return o; }
  // one packet: kind, number, compared with, width, height, this sound, the sound before it, picture
  function packFrame(f) { const a = f.sound, b = f.before || new Uint8Array(0), o = new Uint8Array(17 + a.length + b.length + f.video.length), v = new DataView(o.buffer); o[0] = 1; v.setUint32(1, f.seq); v.setUint32(5, f.ref); v.setUint16(9, f.w); v.setUint16(11, f.h); v.setUint16(13, a.length); v.setUint16(15, b.length); o.set(a, 17); o.set(b, 17 + a.length); o.set(f.video, 17 + a.length + b.length); return o; }
  function openFrame(o) { const v = new DataView(o.buffer, o.byteOffset, o.byteLength), a = v.getUint16(13), b = v.getUint16(15); return { seq: v.getUint32(1), ref: v.getUint32(5), w: v.getUint16(9), h: v.getUint16(11), sound: o.subarray(17, 17 + a), before: o.subarray(17 + a, 17 + a + b), video: o.subarray(17 + a + b) }; }
  function packPad(ack, seq, last) { const o = new Uint8Array(17), v = new DataView(o.buffer); o[0] = 2; v.setUint32(1, ack); v.setUint32(5, seq); for (let i = 0; i < 8; i++) o[9 + i] = last[i] || 0; return o; }
  function openPad(o) { const v = new DataView(o.buffer, o.byteOffset, o.byteLength); return { ack: v.getUint32(1), seq: v.getUint32(5), last: o.subarray(9, 17) }; }
  const api = { encode, decode, packSound, openSound, packFrame, openFrame, packPad, openPad }; if (typeof module === 'object') module.exports = api; else root.NesCodec = api;
})(typeof self === 'undefined' ? this : self);
