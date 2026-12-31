// Lessons. Each note is NAME+OCTAVE, then :beats when it is not one beat. All tunes are traditional or public domain.
const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const parse = (text) => text.trim().split(/\s+/).map((tok) => {
  const [, n, sharp, oct, beats] = /^([A-G])(#?)(\d)(?::([\d.]+))?$/.exec(tok);
  return { midi: 12 * (+oct + 1) + SEMI[n] + (sharp ? 1 : 0), beats: +(beats ?? 1) };
});

const twinkleA = 'C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2 ', twinkleB = 'G4 G4 F4 F4 E4 E4 D4:2 ';
const jingle = 'E4 E4 E4:2 E4 E4 E4:2 E4 G4 C4:1.5 D4:0.5 E4:4 F4 F4 F4:1.5 F4:0.5 F4 E4 E4 E4:0.5 E4:0.5 ';
export const SONGS = [
  { name: 'Ode to Joy', by: 'Beethoven', level: 'Easy', bpm: 120, notes: 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:1.5 D4:0.5 D4:2 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:1.5 C4:0.5 C4:2' },
  { name: 'Twinkle Twinkle', by: 'Traditional', level: 'Easy', bpm: 110, notes: twinkleA + twinkleB + twinkleB + twinkleA },
  { name: 'Jingle Bells', by: 'J. Pierpont', level: 'Easy', bpm: 170, notes: jingle + 'E4 D4 D4 E4 D4:2 G4:2 ' + jingle + 'G4 G4 F4 D4 C4:4' },
  { name: 'Raag Bhupali', by: 'Sa Re Ga practice', level: 'Easy', bpm: 100, sound: 'sitar', sargam: true, notes: 'C4 D4 E4 G4 A4 C5:2 C5 A4 G4 E4 D4 C4:2 C4 D4 E4:2 D4 E4 G4:2 E4 G4 A4:2 G4 A4 C5:2 C5 A4 G4:2 A4 G4 E4:2 G4 E4 D4:2 E4 D4 C4:2' },
  { name: 'Auld Lang Syne', by: 'Scottish traditional', level: 'Medium', bpm: 105, notes: 'C4 F4:1.5 F4:0.5 F4 A4 G4:1.5 F4:0.5 G4 A4 F4:1.5 F4:0.5 A4 C5 D5:3 D5 C5:1.5 A4:0.5 A4 F4 G4:1.5 F4:0.5 G4 A4 F4:1.5 D4:0.5 D4 C4 F4:3' },
  { name: 'Happy Birthday', by: 'Traditional', level: 'Harder', bpm: 110, notes: 'G4:0.75 G4:0.25 A4 G4 C5 B4:2 G4:0.75 G4:0.25 A4 G4 D5 C5:2 G4:0.75 G4:0.25 G5 E5 C5 B4 A4:2 F5:0.75 F5:0.25 E5 C5 D5 C5:2' },
].map((s) => ({ ...s, notes: parse(s.notes) }));

// A tune in a link: #tune=Name~64.4-67.2 (note . quarter-beats). No server needed.
const MAX_NOTES = 48, MAX_STRINGS = 8;
export function recordTune(plucks, bpm = 120) {
  const out = [], used = new Set();
  for (const p of plucks.slice(-MAX_NOTES)) {
    used.add(p.midi);
    if (used.size > MAX_STRINGS) break; // a lesson has room for eight strings
    out.push(p);
  }
  return out.map((p, i) => ({ midi: p.midi, beats: i + 1 < out.length ? Math.min(4, Math.max(0.25, Math.round(((out[i + 1].t - p.t) * bpm) / 15000) / 4)) : 1 }));
}
export const tuneToHash = (name, notes) => `#tune=${encodeURIComponent([...name].slice(0, 40).join('')).replaceAll('~', '%7E')}~${notes.map((n) => `${n.midi}.${n.beats * 4}`).join('-')}`;
export function hashToTune(hash) {
  const m = /^#tune=([^~]{1,500})~(\d{2}\.\d{1,2}(?:-\d{2}\.\d{1,2})*)$/.exec(hash);
  if (!m) return null;
  let name;
  try { name = decodeURIComponent(m[1]).slice(0, 40); } catch { return null; }
  const notes = m[2].split('-').map((x) => { const [a, b] = x.split('.').map(Number); return { midi: a, beats: b / 4 }; });
  const ok = notes.length <= MAX_NOTES && new Set(notes.map((n) => n.midi)).size <= MAX_STRINGS && notes.every((n) => n.midi >= 36 && n.midi <= 90 && n.beats >= 0.25 && n.beats <= 4);
  return ok ? { name, by: 'A friend sent you this', level: 'Shared', bpm: 120, notes } : null;
}

// One vertical string per note, low to high, longer for lower notes like a harp. h = view height / width.
export function layout(notes, h) {
  const all = [...new Set(notes.map((n) => n.midi))].sort((a, b) => a - b), n = all.length;
  return all.map((midi, i) => {
    const f = n > 1 ? i / (n - 1) : 0.5, x = n > 1 ? 0.16 + 0.68 * f : 0.5, len = h * (0.52 - 0.2 * f);
    return { midi, a: { x, y: h * 0.27 }, b: { x, y: h * 0.27 + len } };
  });
}
