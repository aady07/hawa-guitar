// Turns hand points into strings and plucks. No DOM, so it can be tested in Node.
// Adapted from profdayat/air-guitar-hand-tracking (MIT). Units: 1 = view width, for x and y.

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const SARGAM = ['Sa', 're', 'Re', 'ga', 'Ga', 'ma', 'Ma', 'Pa', 'dha', 'Dha', 'ni', 'Ni'];
export const SCALES = {
  pentatonic: [0, 3, 5, 7, 10],
  bhupali: [0, 2, 4, 7, 9],
  bhairav: [0, 1, 4, 5, 7, 8, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
export const CFG = {
  low: 40, high: 88, longest: 0.7, minLength: 0.07, maxStrings: 8,
  pinchOn: 0.27, pinchOff: 0.42, pinchMaxSpeed: 0.9, createMs: 70,
  grabRadius: 0.05, grabMs: 180, grabMaxSpeed: 0.3, grabAfterPluckMs: 500,
  pluckMinSpeed: 0.35, lookaheadMs: 25, sameDirMs: 130, reverseMs: 45,
  graceMs: 160, lostMs: 250,
};
const PLUCK_TIPS = [8, 12]; // index and middle fingertips

export const midiToFreq = (m) => 440 * 2 ** ((m - 69) / 12);
export const noteName = (m, sargam = false) => (sargam ? SARGAM[m % 12] + (m >= 72 ? '’' : '') : NAMES[m % 12] + (Math.floor(m / 12) - 1));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Like a real string: half the length is one octave higher.
export function lengthToMidi(len, scale, current = null) {
  const raw = CFG.low + 12 * Math.log2(CFG.longest / Math.max(len, 0.01));
  let best = CFG.low;
  for (let m = CFG.low; m <= CFG.high; m++)
    if (scale.includes((m - CFG.low) % 12) && Math.abs(m - raw) < Math.abs(best - raw)) best = m;
  // Keep the current note unless the new one is clearly closer, so a shaky hand does not warble.
  return current !== null && Math.abs(current - raw) - Math.abs(best - raw) < 0.5 ? current : best;
}

// Where the path p->q crosses the string a->b, as 0..1 along the string, or null.
export function crossing(p, q, a, b) {
  const rx = q.x - p.x, ry = q.y - p.y, sx = b.x - a.x, sy = b.y - a.y, den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / den, u = ((a.x - p.x) * ry - (a.y - p.y) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? u : null;
}

// One Euro filter: smooth when still, quick when moving.
class OneEuro {
  x = null; dx = 0;
  step(v, dt) {
    if (this.x === null) return (this.x = v);
    const k = (c) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += k(1) * ((v - this.x) / dt - this.dx);
    return (this.x += k(1.8 + 25 * Math.abs(this.dx)) * (v - this.x));
  }
}

export class StringEngine {
  hands = []; strings = []; scale = SCALES.pentatonic;
  locked = false;        // true in lessons: strings cannot be made or moved
  accept = () => true;   // lessons can ignore plucks on other strings
  #id = 1; #both = null; #plucked = new Map();

  add(a, b, midi = null) {
    const s = { id: this.#id++, a: { ...a }, b: { ...b }, midi: midi ?? lengthToMidi(dist(a, b), this.scale), fixed: midi !== null, hit: -1e9, vel: 0 };
    this.strings.push(s);
    return s;
  }
  clear() { this.strings = []; this.#plucked.clear(); for (const h of this.hands) h.hold = null; }
  remove(s) { this.strings = this.strings.filter((o) => o !== s); for (const h of this.hands) if (h.hold?.s === s) h.hold = null; }
  setScale(scale) {
    this.scale = scale;
    for (const s of this.strings) if (!s.fixed) s.midi = lengthToMidi(dist(s.a, s.b), scale);
  }

  // found: one array of 21 {x,y} points per hand. t in ms. Returns what happened.
  update(found, t) {
    const ev = [];
    this.#track(found, t, ev);
    const seen = this.hands.filter((h) => h.seen === t);
    for (const h of seen) this.#pinch(h, t, ev);
    if (!this.locked) this.#create(seen, t, ev);
    for (const { hold, pinchPt } of this.hands) if (hold) {
      hold.s[hold.end] = { ...pinchPt };
      hold.s.midi = lengthToMidi(dist(hold.s.a, hold.s.b), this.scale, hold.s.midi);
      hold.s.fixed = false;
    }
    for (const h of seen) if (h.prev && !h.hold && t >= h.grace)
      for (const tip of PLUCK_TIPS) if (this.sweep(h.id, h.prev[tip], h.pts[tip], h.dt, t, ev, CFG.lookaheadMs, CFG.pluckMinSpeed)) h.lastPluck = t;
    return ev;
  }

  // Pluck every string crossed by a finger (or mouse) that moved p->q in dt ms.
  // Hands need more speed than a mouse, because tracked points drift a little.
  sweep(who, p, q, dt, t, ev, ahead = 0, minSpeed = 0.02) {
    const speed = dist(p, q) / (dt / 1000);
    if (speed < minSpeed) return false;
    const k = 1 + ahead / dt, end = { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
    let any = false;
    for (const s of this.strings) {
      const pos = crossing(p, end, s.a, s.b);
      if (pos === null || !this.accept(s)) continue;
      const dir = Math.sign((s.b.x - s.a.x) * (p.y - s.a.y) - (s.b.y - s.a.y) * (p.x - s.a.x)) || 1;
      const key = `${s.id}:${who}`, last = this.#plucked.get(key);
      if (last && t - last.t < (last.dir === dir ? CFG.sameDirMs : CFG.reverseMs)) continue;
      this.#plucked.set(key, { t, dir });
      s.hit = t; any = true;
      s.vel = Math.min(1, 0.35 + 0.65 * Math.sqrt(Math.max(0, speed - CFG.pluckMinSpeed) / 2.5));
      ev.push({ type: 'pluck', s, vel: s.vel, pos, at: { x: s.a.x + (s.b.x - s.a.x) * pos, y: s.a.y + (s.b.y - s.a.y) * pos } });
    }
    return any;
  }

  // Match by distance, because the model's left/right labels sometimes swap.
  #track(found, t, ev) {
    const pairs = found.flatMap((d, i) => this.hands.map((h) => [dist(d[9], h.pts[9]), i, h])).filter((p) => p[0] < 0.35).sort((a, b) => a[0] - b[0]);
    const usedD = new Set(), usedH = new Set();
    for (const [, i, h] of pairs) if (!usedD.has(i) && !usedH.has(h)) { usedD.add(i); usedH.add(h); this.#feed(h, found[i], t); }
    found.forEach((d, i) => {
      if (usedD.has(i)) return;
      const h = { id: `h${this.#id++}`, pts: d, seen: t, pinched: false, hold: null, grace: 0, lastPluck: -1e9, near: null, fx: new OneEuro(), fy: new OneEuro() };
      this.#feed(h, d, t);
      this.hands.push(h);
    });
    for (const h of this.hands) if (t - h.seen > CFG.lostMs) this.#release(h, t, ev);
    this.hands = this.hands.filter((h) => t - h.seen <= CFG.lostMs);
  }
  #feed(h, d, t) {
    const dt = t - h.seen, sec = Math.max(dt, 1) / 1000;
    h.prev = dt > 0 && dt < 120 ? h.pts : null; // no sweep across a gap in tracking
    h.dt = dt; h.pts = d; h.seen = t;
    h.gap = dist(d[4], d[8]) / Math.max(dist(d[0], d[9]), dist(d[5], d[17]) * 1.3, 1e-4);
    const mid = (p) => ({ x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 }), m = mid(d);
    h.speed = h.prev ? dist(m, mid(h.prev)) / sec : 0;
    h.pinchPt = { x: h.fx.step(m.x, sec), y: h.fy.step(m.y, sec) };
  }
  #pinch(h, t, ev) {
    if (!h.pinched && h.gap < CFG.pinchOn && h.speed < CFG.pinchMaxSpeed) h.pinched = true;
    else if (h.pinched && h.gap > CFG.pinchOff) { h.pinched = false; this.#release(h, t, ev); }
    // Hold an end still for a moment to grab it.
    let best = null;
    if (!this.locked && h.pinched && !h.hold && h.speed < CFG.grabMaxSpeed && t - h.lastPluck > CFG.grabAfterPluckMs)
      for (const s of this.strings) for (const end of ['a', 'b']) {
        const d = dist(h.pinchPt, s[end]);
        if (d < CFG.grabRadius && (!best || d < best.d) && !this.hands.some((o) => o.hold?.s === s && o.hold.end === end)) best = { s, end, d };
      }
    if (!best) { h.near = null; return; }
    h.near ??= t;
    if (t - h.near >= CFG.grabMs) { h.hold = best; h.near = null; }
  }
  #release(h, t, ev) {
    if (!h.hold) return;
    const { s } = h.hold;
    h.hold = null; h.grace = t + CFG.graceMs;
    if (dist(s.a, s.b) < CFG.minLength) { this.remove(s); ev.push({ type: 'remove', s }); } else ev.push({ type: 'letgo', s });
  }
  #create(seen, t, ev) {
    const free = seen.filter((h) => h.pinched && !h.hold && h.near === null && h.speed < CFG.pinchMaxSpeed);
    if (free.length < 2) { this.#both = null; return; }
    this.#both ??= t;
    if (t - this.#both < CFG.createMs) return;
    this.#both = null;
    const [l, r] = free.slice(0, 2).sort((p, q) => p.pinchPt.x - q.pinchPt.x), s = this.add(l.pinchPt, r.pinchPt);
    l.hold = { s, end: 'a' }; r.hold = { s, end: 'b' };
    ev.push({ type: 'create', s });
    if (this.strings.length > CFG.maxStrings) { const old = this.strings[0]; this.remove(old); ev.push({ type: 'remove', s: old }); }
  }
}
