import { StringEngine, SCALES, noteName } from './engine.js';
import { Guitar, SOUNDS } from './audio.js';
import { Renderer } from './render.js';
import { SONGS, layout, recordTune, tuneToHash, hashToTune } from './songs.js';

const $ = (id) => document.getElementById(id);
const video = $('cam'), engine = new StringEngine(), guitar = new Guitar(), view = new Renderer($('view'));
let lesson = null, tune = [], draft = null, camera = false, listening = 0, recorder = null;

// ---------- playing ----------
function handle(events) {
  for (const e of events) {
    if (e.type === 'pluck') {
      guitar.pluck(e.s.id, e.s.midi, e.vel, e.pos, e.at.x);
      view.burst(e.at, e.s, e.vel);
      if (lesson) played(e.s);
      else {
        const t = performance.now();
        if (tune.length && t - tune.at(-1).t > 8000) tune = []; // a long pause starts a new tune
        tune.push({ midi: e.s.midi, t });
      }
    } else if (e.type === 'remove') guitar.mute(e.s.id);
    coach(e.type);
  }
}

// First-time guide. Each step waits until the player has really done it.
const HAND_STEPS = [['hands', 'Show both hands to the camera'], ['create', 'Pinch thumb and index finger on both hands'], ['letgo', 'Pull your hands apart, then open your fingers'], ['pluck', 'Now flick a finger across the string'], ['', 'You are playing the air! Add more strings, or open Songs']];
const TOUCH_STEPS = [['pluck', 'Sweep across the strings to play'], ['', 'Tap + String to draw your own, or open Songs']];
let steps = [], step = 0, coachTimer;
function say(text, ms) {
  clearTimeout(coachTimer);
  $('coach').textContent = text; $('coach').hidden = !text;
  if (ms) coachTimer = setTimeout(() => ($('coach').hidden = true), ms);
}
function coach(event) {
  if (lesson || steps[step]?.[0] !== event) return;
  step++;
  say(steps[step][1], steps[step][0] ? 0 : 6000);
}
function guide() { steps = camera ? HAND_STEPS : TOUCH_STEPS; step = 0; say(steps[0][1]); }

// ---------- songs ----------
const label = (m) => noteName(m, lesson?.song.sargam);
const place = (notes) => { engine.clear(); for (const s of layout(notes, view.h)) engine.add(s.a, s.b, s.midi); };
const target = () => lesson && !lesson.done && engine.strings.find((s) => s.midi === lesson.song.notes[lesson.i].midi);

function openSong(song) {
  stopListening();
  if (!lesson) lesson = { kept: engine.strings.map((s) => ({ ...s })) };
  Object.assign(lesson, { song, i: 0, wrong: 0, done: false, start: 0 });
  engine.locked = true; guitar.mute();
  place(song.notes);
  if (song.sound) pickSound(song.sound);
  document.body.classList.add('learning');
  $('lesson').hidden = false; $('songName').textContent = song.name;
  say('Play the gold string. The song waits for you.', 5000);
  showNotes();
}
function closeSong() {
  stopListening(); guitar.mute();
  const { kept } = lesson;
  lesson = null; engine.locked = false; engine.clear();
  for (const s of kept) engine.add(s.a, s.b, s.midi).fixed = s.fixed;
  if (!kept.length && !camera) starterStrings();
  document.body.classList.remove('learning'); $('lesson').hidden = true; say('');
}
function played(s) {
  if (lesson.done || listening) return;
  lesson.start ||= performance.now();
  if (s !== target()) { lesson.wrong++; return; }
  if (++lesson.i === lesson.song.notes.length) {
    lesson.done = true;
    const sec = Math.round((performance.now() - lesson.start) / 1000);
    say(`You played ${lesson.song.name}! ${lesson.i} notes in ${sec} seconds${lesson.wrong ? `, ${lesson.wrong} extra` : ''}.`);
    for (const x of engine.strings) view.burst({ x: x.b.x, y: x.b.y }, x, 1);
    setTimeout(() => { if (lesson?.done) { lesson.i = lesson.wrong = lesson.start = 0; lesson.done = false; showNotes(); } }, 5000);
  }
  showNotes();
}
function showNotes(i = lesson.i) {
  const { notes } = lesson.song, from = Math.max(0, i - 2);
  $('notes').replaceChildren(...notes.slice(from, from + 14).map((n, k) => {
    const el = document.createElement('span');
    el.textContent = label(n.midi); el.className = from + k < i ? 'done' : from + k === i ? 'now' : '';
    return el;
  }));
  $('bar').value = i / notes.length;
}
engine.accept = (s) => !lesson || (!listening && (lesson.done || !$('easy').checked || s === target()));


function stopListening() { clearTimeout(listening); listening = 0; $('listen').textContent = 'Listen'; }
function listen(i = 0) {
  const { notes, bpm } = lesson.song;
  if (i === notes.length) { stopListening(); showNotes(); return; }
  const s = engine.strings.find((x) => x.midi === notes[i].midi), at = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
  s.hit = performance.now(); s.vel = 0.7;
  guitar.pluck(s.id, s.midi, 0.7, 0.25, at.x); view.burst(at, s, 0.6); showNotes(i);
  $('listen').textContent = 'Stop';
  listening = setTimeout(listen, (notes[i].beats * 60000) / bpm, i + 1);
}

// ---------- camera ----------
let worker, busy = false;
function startWorker() {
  return new Promise((ok, fail) => {
    const w = new Worker(new URL('./hand-worker.js', import.meta.url), { type: 'module' });
    w.onerror = (e) => fail(new Error(e.message || 'the hand tracker could not load'));
    w.onmessage = ({ data }) => {
      if (data.type === 'error') return fail(new Error(data.message));
      if (data.type === 'ready') { worker = w; return ok(); }
      busy = false;
      if (!video.videoWidth) return;
      handle(engine.update(data.hands.map((h) => h.map((p) => view.toView(p, video.videoWidth, video.videoHeight))), data.t));
      if (engine.hands.length === 2) coach('hands');
    };
    w.postMessage({ type: 'init' });
  });
}
async function startCamera() {
  if (!navigator.mediaDevices) throw new Error('the camera needs an https:// address');
  video.srcObject = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 60 } } });
  await video.play();
}
async function onFrame() {
  video.requestVideoFrameCallback(onFrame);
  if (busy) return; // skip frames instead of queueing, so the delay stays low
  busy = true;
  try { const frame = await createImageBitmap(video); worker.postMessage({ type: 'frame', frame, t: performance.now() }, [frame]); }
  catch { busy = false; }
}
const explain = (e) => ({
  NotAllowedError: 'Camera access is blocked. Allow it from the address bar and try again, or play with mouse or touch.',
  NotFoundError: 'No camera found. You can still play with mouse or touch.',
  NotReadableError: 'Another app is using the camera. Close it and try again.',
}[e.name] ?? `Could not start: ${e.message}`);

// ---------- start ----------
const starterStrings = () => place([52, 55, 57, 59, 62, 64].map((midi) => ({ midi })));
async function start(withCamera) {
  $('startCam').disabled = $('startTouch').disabled = true;
  $('status').textContent = withCamera ? 'Getting ready. The first time downloads about 12 MB…' : 'Getting ready…';
  try {
    await Promise.all([guitar.ctx ? 0 : guitar.start(), withCamera && !worker && startWorker(), withCamera && startCamera()]);
    camera = withCamera;
    if (camera) onFrame(); else starterStrings();
    $('intro').hidden = true; $('dock').hidden = false;
    const shared = hashToTune(location.hash);
    if (shared) openSong(shared); else guide();
  } catch (e) {
    console.error(e);
    video.srcObject?.getTracks().forEach((t) => t.stop());
    $('status').textContent = explain(e);
  }
  $('startCam').disabled = $('startTouch').disabled = false;
}
$('startCam').onclick = () => start(true);
$('startTouch').onclick = () => start(false);
const greet = () => { const t = hashToTune(location.hash); if (t) $('lead').textContent = `A friend sent you “${t.name}”. Learn to play it in the air.`; return t; };
greet();
addEventListener('hashchange', () => { const t = greet(); if (t && $('intro').hidden) openSong(t); });

let last = performance.now();
(function loop() {
  const now = performance.now();
  view.draw(video, engine, now, Math.min(0.05, (now - last) / 1000), { target: listening ? null : target(), draft, name: label });
  last = now;
  if (recorder) drawReel();
  requestAnimationFrame(loop);
})();
addEventListener('resize', () => { view.resize(); if (lesson) place(lesson.song.notes); });

// ---------- mouse and touch ----------
const cv = $('view'), pointers = new Map(), at = (e) => ({ x: e.clientX / innerWidth, y: e.clientY / innerWidth });
const setAdd = (on) => $('add').setAttribute('aria-pressed', on);
cv.onpointerdown = (e) => {
  const p = at(e), ev = [];
  if ($('add').ariaPressed === 'true' && !lesson) { draft = { a: p, b: p, by: e.pointerId }; cv.setPointerCapture(e.pointerId); return; }
  engine.sweep(e.pointerId, { x: p.x - 0.02, y: p.y - 0.012 }, { x: p.x + 0.02, y: p.y + 0.012 }, 16, performance.now(), ev); // a tap plucks too
  handle(ev);
  pointers.set(e.pointerId, { ...p, t: e.timeStamp });
};
cv.onpointermove = (e) => {
  const p = at(e), prev = pointers.get(e.pointerId), ev = [];
  if (draft?.by === e.pointerId) { draft.b = p; return; }
  pointers.set(e.pointerId, { ...p, t: e.timeStamp });
  const dt = e.timeStamp - prev?.t;
  if (dt > 0 && dt < 120) engine.sweep(e.pointerId, prev, p, dt, performance.now(), ev);
  handle(ev);
};
cv.onpointerup = cv.onpointercancel = (e) => {
  if (e.pointerType !== 'mouse') pointers.delete(e.pointerId);
  if (draft?.by !== e.pointerId) return;
  const { a, b } = draft;
  draft = null;
  if (e.type === 'pointercancel' || Math.hypot(a.x - b.x, a.y - b.y) < 0.07) return;
  const s = engine.add(a, b);
  if (engine.strings.length > 8) engine.remove(engine.strings[0]);
  guitar.pluck(s.id, s.midi, 0.6);
  setAdd(false);
};
cv.onpointerleave = (e) => pointers.delete(e.pointerId);

// ---------- buttons ----------
function pickSound(key) { $('sound').value = key; guitar.set(SOUNDS[key]); }
for (const [key, s] of Object.entries(SOUNDS)) $('sound').add(new Option(s.label, key));
for (const song of SONGS) {
  const b = document.createElement('button'), text = document.createElement('span'), by = document.createElement('small'), level = document.createElement('small');
  by.textContent = song.by; level.textContent = song.level;
  text.append(song.name, by); b.append(text, level);
  b.onclick = () => openSong(song);
  $('songList').append(b);
}
$('songs').onclick = () => $('songBox').showModal();
$('help').onclick = () => $('helpBox').showModal();
$('exit').onclick = closeSong;
$('listen').onclick = () => { if (listening) { stopListening(); showNotes(); } else listen(); };
$('sound').onchange = (e) => { pickSound(e.target.value); e.target.blur(); };
$('scale').onchange = (e) => { engine.setScale(SCALES[e.target.value]); e.target.blur(); };
$('add').onclick = () => { const on = $('add').ariaPressed !== 'true'; setAdd(on); if (on) say('Drag on the screen to draw a string', 3000); };
$('undo').onclick = () => { const s = engine.strings.at(-1); if (s) { engine.remove(s); guitar.mute(s.id); } };
$('clear').onclick = () => { engine.clear(); guitar.mute(); };
$('stage').onclick = () => { view.stage = !view.stage; $('stage').setAttribute('aria-pressed', view.stage); };
$('share').onclick = () => { if (tune.length < 4) say('Play at least 4 notes first, then send them', 3000); else $('shareBox').showModal(); };
$('closeShare').onclick = () => $('shareBox').close();
$('copy').onclick = async () => {
  const url = location.origin + location.pathname + tuneToHash($('tuneName').value.trim() || 'My tune', recordTune(tune));
  try { await navigator.clipboard.writeText(url); say('Link copied. Send it to a friend!', 4000); }
  catch { prompt('Copy this link', url); }
  $('shareBox').close();
};

// ---------- vertical video with sound ----------

const reel = Object.assign(document.createElement('canvas'), { width: 720, height: 1280 }), rg = reel.getContext('2d');
function drawReel() {
  const { width: w, height: h } = view.cv, k = Math.min(Math.max(720 / w, 1280 / h), 1.3 * Math.min(720 / w, 1280 / h)); // trim the empty sides
  rg.fillStyle = '#0c0a14'; rg.fillRect(0, 0, 720, 1280);
  rg.drawImage(view.cv, (720 - w * k) / 2, (1280 - h * k) / 2, w * k, h * k);
  rg.fillStyle = '#fff'; rg.textAlign = 'center';
  rg.font = '800 52px system-ui, sans-serif'; rg.fillText(lesson?.song.name ?? 'Playing the air', 360, 190, 660);
  rg.font = '600 28px system-ui, sans-serif'; rg.fillText('Hawa Guitar', 360, 1130);
}
$('rec').onclick = () => {
  if (recorder) { recorder.stop(); return; }
  const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm'].find((t) => window.MediaRecorder?.isTypeSupported(t));
  if (!type) { say('This browser cannot record video', 4000); return; }
  const parts = [], stream = reel.captureStream(30);
  stream.addTrack(guitar.recordOut.stream.getAudioTracks()[0]);
  recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 });
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onstop = () => {
    clearTimeout(limit);
    stream.getVideoTracks()[0].stop(); recorder = null;
    $('rec').textContent = '● Record reel'; $('rec').setAttribute('aria-pressed', false);
    const url = URL.createObjectURL(new Blob(parts, { type }));
    Object.assign(document.createElement('a'), { href: url, download: `hawa-guitar.${type.includes('mp4') ? 'mp4' : 'webm'}` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    say('Saved to your downloads', 4000);
  };
  const limit = setTimeout(() => recorder?.stop(), 90000); // 90 seconds at most
  recorder.start(1000);
  $('rec').textContent = '■ Stop'; $('rec').setAttribute('aria-pressed', true);
};
window.hawa = { engine, guitar, get lesson() { return lesson; } }; // for tests and the console
