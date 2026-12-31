import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { StringEngine, SCALES, lengthToMidi, midiToFreq } from '../web/js/engine.js';
import { SONGS, layout, recordTune, tuneToHash, hashToTune } from '../web/js/songs.js';

// A fake hand whose thumb and index tips are `gap` apart around (x, y).
const hand = (x, y, gap) => Array.from({ length: 21 }, (_, i) =>
  i === 4 ? { x: x - gap / 2, y } : i === 8 ? { x: x + gap / 2, y } : i === 0 ? { x, y: y + 0.2 } : { x, y: y + 0.08 });

test('pinch with both hands makes a string, opening leaves it, a flick plucks it', () => {
  const e = new StringEngine(), seen = [];
  let t = 0;
  const run = (n, ...hands) => { for (let i = 0; i < n; i++) seen.push(...e.update(hands, (t += 33)).map((x) => x.type)); };
  run(10, hand(0.3, 0.3, 0.01), hand(0.7, 0.3, 0.01));
  run(10, hand(0.3, 0.3, 0.08), hand(0.7, 0.3, 0.08));
  assert.deepEqual(seen, ['create', 'letgo', 'letgo']);
  assert.equal(e.strings.length, 1);
  for (let y = 0.2; y < 0.45; y += 0.04) run(1, hand(0.5, y, 0.08));
  assert.ok(seen.includes('pluck'));
});

test('one pinching hand does nothing', () => {
  const e = new StringEngine();
  for (let t = 33; t < 1000; t += 33) e.update([hand(0.3, 0.3, 0.01)], t);
  assert.equal(e.strings.length, 0);
});

test('a slow mouse sweep still plucks', () => {
  const e = new StringEngine(), ev = [];
  e.add({ x: 0.5, y: 0 }, { x: 0.5, y: 1 });
  e.sweep('m', { x: 0.495, y: 0.5 }, { x: 0.505, y: 0.5 }, 60, 100, ev);
  assert.equal(ev.length, 1);
});

test('shorter strings are higher, and half the length is one octave', () => {
  assert.equal(lengthToMidi(0.7, SCALES.chromatic), 40);
  assert.equal(lengthToMidi(0.35, SCALES.chromatic), 52);
});

test('lessons only accept the string to play next', () => {
  const e = new StringEngine(), ev = [];
  const [a, b] = [0.4, 0.6].map((x) => e.add({ x, y: 0 }, { x, y: 1 }, 60));
  e.accept = (s) => s === b;
  e.sweep('m', { x: 0.3, y: 0.5 }, { x: 0.7, y: 0.5 }, 50, 100, ev);
  assert.deepEqual(ev.map((x) => x.s), [b]);
  assert.notEqual(a.hit, 100);
});

test('every song is valid, fits eight strings and stays on screen', () => {
  for (const s of SONGS) {
    assert.ok(s.notes.every((n) => n.beats > 0 && n.midi >= 48 && n.midi <= 84), s.name);
    const l = layout(s.notes, 0.6);
    assert.ok(l.length <= 8, s.name);
    assert.ok(l.every((x) => x.a.x > 0 && x.a.x < 1 && x.b.y < 0.6), s.name);
  }
});

test('a tune survives the trip through a link, and bad links are refused', () => {
  const notes = recordTune([[64, 0], [67, 500], [64, 750], [60, 9000]].map(([midi, t]) => ({ midi, t })));
  assert.deepEqual(notes.map((n) => n.beats), [1, 0.5, 4, 1]);
  const back = hashToTune(tuneToHash('Mera ~ gaana!'.replace('~', '-'), notes));
  assert.equal(back.name, 'Mera - gaana!');
  assert.deepEqual(back.notes, notes);
  assert.deepEqual(hashToTune(tuneToHash('a~b', notes))?.notes, notes);
  for (const bad of ['', '#tune=x', '#tune=x~99.4', '#tune=x~60.0', '#tune=%E0%A4%A~60.4', `#tune=x~${Array(60).fill('60.4').join('-')}`]) assert.equal(hashToTune(bad), null, bad);
});

test('strings sound in tune', () => {
  let Pluck;
  vm.runInNewContext(readFileSync(new URL('../web/js/pluck-worklet.js', import.meta.url), 'utf8'), {
    sampleRate: 48000, Math, Float32Array, Map, AudioWorkletProcessor: class { port = {}; }, registerProcessor: (_, c) => (Pluck = c) });
  for (const midi of [48, 60, 72, 79]) for (const bright of [0.4, 0.6, 1]) {
    const p = new Pluck(), x = new Float32Array(24064), freq = midiToFreq(midi);
    p.pluck({ id: 1, freq, vel: 0.8, pos: 0.25, pan: 0, sustain: 8, bright, buzz: 0 });
    for (let i = 0; i < x.length; i += 128) p.process(null, [[x.subarray(i, i + 128)]]);
    const c = (lag) => { let s = 0; for (let i = 4000; i < 20000; i++) s += x[i] * x[i + lag]; return s; };
    const m = Math.round((48000 / freq) * 8); // eight periods for a finer reading
    let best = m;
    for (let l = m - 20; l <= m + 20; l++) if (c(l) > c(best)) best = l;
    const [l, o, r] = [c(best - 1), c(best), c(best + 1)], lag = best + (l - r) / (2 * (l - 2 * o + r));
    const cents = 1200 * Math.log2((48000 * 8) / lag / freq);
    assert.ok(Math.abs(cents) < 6, `midi ${midi} bright ${bright}: ${cents.toFixed(1)} cents off`);
  }
});
