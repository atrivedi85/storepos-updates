// Plays the game's sound smoothly: a small store of samples, played a touch faster or slower to stay in step with the game.
registerProcessor('duo', class extends AudioWorkletProcessor {
  constructor(o) { super(); this.q = new Float32Array(65536); this.r = 0; this.w = 0; this.f = 0; this.last = 0; this.on = false; this.want = o.processorOptions.want; this.rate = o.processorOptions.rate;
    this.port.onmessage = e => { if (!e.data) { this.w = this.r; this.on = false; return; } const d = e.data; for (let i = 0; i < d.length; i++) this.q[this.w++ & 65535] = d[i]; const n = this.w - this.r; if (n > this.rate * (this.want * 3 + .06)) this.r = this.w - Math.round(this.rate * this.want); }; }
  process(_i, out) {
    const c = out[0][0], n = this.w - this.r, t = this.rate * this.want; if (!this.on && n >= t) this.on = true;
    const st = this.rate / sampleRate * (1 + Math.max(-.012, Math.min(.012, (n - t) / t * .012)));
    for (let i = 0; i < c.length; i++) {
      if (this.on && this.w - this.r < 2) this.on = false;
      if (this.on) { const a = this.q[this.r & 65535], b = this.q[this.r + 1 & 65535]; this.last = a + (b - a) * this.f; this.f += st; while (this.f >= 1) { this.f--; this.r++; } } else this.last *= .995;
      c[i] = this.last;
    }
    for (let k = 1; k < out[0].length; k++) out[0][k].set(c); return true;
  }
});
