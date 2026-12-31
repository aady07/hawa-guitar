// Plucked string sound (Karplus-Strong) on the audio thread. Adapted from profdayat (MIT).
class Pluck extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = new Map();
    this.port.onmessage = ({ data }) => {
      if (data.type === 'pluck') this.pluck(data);
      else for (const [id, v] of this.voices) if (data.id === undefined || data.id === id) v.gain = 0.9;
    };
  }
  pluck({ id, freq, vel, pos, pan, sustain, bright, buzz }) {
    const period = sampleRate / freq, high = Math.min(1, Math.max(0, Math.log2(freq / 82) / 4));
    const damp = (0.42 - 0.2 * high) * (1.3 - bright), n = Math.floor(period - damp - 0.1), frac = period - damp - n;
    const old = this.voices.get(id), noise = new Float32Array(n), buf = new Float32Array(n), soft = Math.min(1, bright * (0.35 + vel));
    let lp = 0, mean = 0, e = 0;
    for (let i = 0; i < n; i++) noise[i] = lp += soft * (Math.random() * 2 - 1 - lp);
    // Where you pluck removes some harmonics, like on a real string.
    const comb = Math.max(1, Math.round(n * Math.min(0.5, Math.max(0.08, Math.min(pos, 1 - pos)))));
    for (let i = 0; i < n; i++) mean += (buf[i] = noise[i] - 0.9 * noise[(i - comb + n) % n]) / n;
    for (let i = 0; i < n; i++) e += (buf[i] -= mean) ** 2;
    const amp = (0.26 * vel) / Math.sqrt(e / n + 1e-9);
    for (let i = 0; i < n; i++) buf[i] = buf[i] * amp + (old?.n === n ? 0.35 * old.buf[(old.i + i) % n] : 0);
    const a = ((pan * 0.6 + 1) * Math.PI) / 4;
    this.voices.delete(id);
    this.voices.set(id, { buf, n, i: 0, damp, prev: 0, c: (1 - frac) / (1 + frac), x1: 0, y1: 0, buzz, gain: 10 ** (-3 / (freq * sustain * (1 - 0.55 * high))), l: Math.cos(a), r: Math.sin(a), quiet: 0 });
    if (this.voices.size > 12) this.voices.delete(this.voices.keys().next().value);
  }
  process(_, [out]) {
    const L = out[0], R = out[1] ?? L, len = L.length;
    for (const [id, v] of this.voices) {
      let peak = 0;
      for (let k = 0; k < len; k++) {
        const x = v.buf[v.i], f = (1 - v.damp) * x + v.damp * v.prev, y = v.c * (f - v.y1) + v.x1;
        v.prev = x; v.x1 = f; v.y1 = y;
        v.buf[v.i] = y * v.gain;
        if (++v.i === v.n) v.i = 0;
        const s = v.buzz ? 0.7 * x + v.buzz * Math.sin(x * 16) : x; // folding gives the sitar its buzz
        L[k] += s * v.l;
        if (R !== L) R[k] += s * v.r;
        peak = Math.max(peak, Math.abs(x));
      }
      v.quiet = peak < 1e-4 ? v.quiet + len : 0;
      if (v.quiet > v.n + len) this.voices.delete(id);
    }
    for (let k = 0; k < len; k++) { L[k] = Math.tanh(L[k]); if (R !== L) R[k] = Math.tanh(R[k]); }
    return true;
  }
}
registerProcessor('pluck', Pluck);
