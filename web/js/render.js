// Draws the camera, hands, strings and sparks. Adapted from profdayat (MIT).
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const color = (s, l = 72) => s.gold ? `hsl(42 100% ${l - 8}%)` : `hsl(${(172 + s.midi * 47) % 360} 90% ${l}%)`; // the same note always has the same color

export class Renderer {
  sparks = []; stage = false;
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); this.resize(); }
  resize() {
    const d = Math.min(devicePixelRatio, 1.5, 1600 / innerWidth);
    this.cv.width = Math.round(innerWidth * d); this.cv.height = Math.round(innerHeight * d);
    this.u = Math.max(0.75, Math.min(this.cv.width, this.cv.height) / 800);
  }
  get h() { return this.cv.height / this.cv.width; }

  // The camera fills the screen, so hand points go through the same crop.
  crop(vw, vh) {
    const { width: W, height: H } = this.cv, k = Math.max(W / vw, H / vh);
    return { x: (W - vw * k) / 2, y: (H - vh * k) / 2, w: vw * k, h: vh * k };
  }
  toView(p, vw, vh) {
    const c = this.crop(vw, vh), W = this.cv.width;
    return { x: 1 - (c.x + p.x * c.w) / W, y: (c.y + p.y * c.h) / W };
  }

  burst(at, s, vel) {
    for (let i = 0; i < 10 + 22 * vel; i++) {
      const a = Math.random() * 6.283, v = (0.05 + Math.random() * 0.35) * vel;
      this.sparks.push({ ...at, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.08, life: 1, c: color(s, 82) });
    }
    this.sparks = this.sparks.slice(-220);
  }

  // o: { target: string to play next, draft: string being drawn, name: midi => label }
  draw(video, engine, now, dt, o) {
    const { g, cv, u } = this, W = cv.width, H = cv.height;
    g.fillStyle = '#0c0a14'; g.fillRect(0, 0, W, H);
    if (video.videoWidth && !this.stage) {
      const c = this.crop(video.videoWidth, video.videoHeight);
      g.save(); g.translate(W, 0); g.scale(-1, 1); g.drawImage(video, c.x, c.y, c.w, c.h); g.restore();
      g.fillStyle = '#0c0a1466'; g.fillRect(0, 0, W, H);
    }
    g.lineCap = 'round';
    for (const h of engine.hands) this.#hand(h, W);
    g.globalCompositeOperation = 'lighter';
    for (const s of engine.strings) this.#string(s === o.target ? { ...s, gold: true } : s, now, W, o.target ? (s === o.target ? 1 : 0.35) : 0.85);
    if (o.draft) this.#string({ ...o.draft, midi: 60, hit: -1e9, vel: 0 }, now, W, 0.6);
    for (const p of this.sparks) {
      p.life -= dt * 1.6; p.vy += 0.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalAlpha = Math.max(0, p.life); g.fillStyle = p.c;
      g.fillRect(p.x * W, p.y * W, 3 * u, 3 * u);
    }
    this.sparks = this.sparks.filter((p) => p.life > 0);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    if (o.target) this.#guide(o.target, now, W);
    g.font = `700 ${19 * u}px system-ui, sans-serif`; g.textAlign = 'center'; g.lineJoin = 'round';
    g.lineWidth = 5 * u; g.strokeStyle = '#0c0a14cc';
    for (const s of engine.strings) {
      const top = s.a.y < s.b.y ? s.a : s.b, x = top.x * W, y = top.y * W - 16 * u, n = o.name(s.midi);
      g.fillStyle = s === o.target ? '#ffd166' : '#fff';
      g.strokeText(n, x, y); g.fillText(n, x, y);
    }
  }
  // A dot sweeping across the string shows where and how to pluck.
  #guide(s, now, W) {
    const { g, u } = this, t = (now % 1100) / 1100, e = t * t * (3 - 2 * t);
    const x = ((s.a.x + s.b.x) / 2) * W + (e - 0.5) * 90 * u, y = ((s.a.y + s.b.y) / 2) * W;
    g.strokeStyle = '#ffd166'; g.fillStyle = '#ffd166'; g.globalAlpha = Math.sin(Math.PI * t);
    g.lineWidth = 4 * u; g.beginPath(); g.moveTo(x - 40 * u * e, y); g.lineTo(x, y); g.stroke();
    g.beginPath(); g.arc(x, y, 11 * u, 0, 6.283); g.fill(); g.globalAlpha = 1;
  }
  #hand(h, W) {
    const { g, u } = this;
    g.strokeStyle = '#ffffff70'; g.lineWidth = 2 * u; g.beginPath();
    for (const [i, j] of BONES) { g.moveTo(h.pts[i].x * W, h.pts[i].y * W); g.lineTo(h.pts[j].x * W, h.pts[j].y * W); }
    g.stroke();
    h.pts.forEach((p, i) => { // the fingers that pluck are bigger
      const tip = i === 8 || i === 12;
      g.fillStyle = tip ? '#ffd166' : '#fff'; g.beginPath(); g.arc(p.x * W, p.y * W, (tip ? 8 : 3) * u, 0, 6.283); g.fill();
    });
    if (h.pinched) { g.strokeStyle = '#ffd166'; g.lineWidth = 3 * u; g.beginPath(); g.arc(h.pinchPt.x * W, h.pinchPt.y * W, 17 * u, 0, 6.283); g.stroke(); }
  }
  #string(s, now, W, alpha) {
    const { g, u } = this, ax = s.a.x * W, ay = s.a.y * W, dx = s.b.x * W - ax, dy = s.b.y * W - ay, L = Math.hypot(dx, dy) || 1;
    const age = Math.max(0, now - s.hit) / 1000, e = s.vel * Math.exp(-age * 2.6), amp = Math.min(26 * u, L * 0.09) * e;
    const line = (width, a, l, phase = 0) => {
      g.globalAlpha = a * Math.max(alpha, e); g.lineWidth = width * u; g.strokeStyle = color(s, l);
      g.beginPath(); g.moveTo(ax, ay);
      const N = e > 0.01 ? 28 : 1;
      for (let i = 1; i <= N; i++) {
        const t = i / N, w = N === 1 ? 0 : amp * (Math.sin(Math.PI * t) * Math.cos(age * 95 + phase) + 0.45 * Math.sin(2 * Math.PI * t) * Math.cos(age * 171 + phase));
        g.lineTo(ax + dx * t - (dy / L) * w, ay + dy * t + (dx / L) * w);
      }
      g.stroke();
    };
    line(16, 0.12 + 0.15 * e, 60); line(8, 0.25 + 0.2 * e, 60);
    if (e > 0.05) { line(1.2, 0.35, 60, 1.4); line(1.2, 0.35, 60, 2.8); }
    line(3, 1, 86);
    g.fillStyle = '#fff';
    for (const [x, y] of [[ax, ay], [ax + dx, ay + dy]]) { g.beginPath(); g.arc(x, y, 5 * u, 0, 6.283); g.fill(); }
    g.globalAlpha = 1;
  }
}
