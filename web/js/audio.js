import { midiToFreq } from './engine.js';

// body = gain in dB for [108 Hz, 215 Hz, 2600 Hz, above 6500 Hz]
export const SOUNDS = {
  acoustic: { label: 'Acoustic guitar', sustain: 6, bright: 0.6, buzz: 0, drive: 0, body: [5, 4, 2.5, -7], level: 0.85 },
  electric: { label: 'Electric guitar', sustain: 10, bright: 0.7, buzz: 0, drive: 9, body: [0, 3, 5, -16], level: 0.42 },
  sitar: { label: 'Sitar', sustain: 8, bright: 1, buzz: 0.16, drive: 0, body: [-3, 2, 6, 2], level: 0.75 },
  harp: { label: 'Harp', sustain: 9, bright: 0.4, buzz: 0, drive: 0, body: [2, 0, 0, -3], level: 1 },
};

export class Guitar {
  sound = SOUNDS.acoustic;
  async start() {
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    const resumed = c.resume();
    await c.audioWorklet.addModule(new URL('./pluck-worklet.js', import.meta.url));
    this.node = new AudioWorkletNode(c, 'pluck', { numberOfInputs: 0, outputChannelCount: [2] });
    this.shaper = new WaveShaperNode(c);
    this.body = [['peaking', 108, 1.6], ['peaking', 215, 1.8], ['peaking', 2600, 0.9], ['highshelf', 6500, 0.7]].map(([type, frequency, Q]) => new BiquadFilterNode(c, { type, frequency, Q }));
    this.level = new GainNode(c);
    const chain = [this.node, this.shaper, new BiquadFilterNode(c, { type: 'highpass', frequency: 65 }), ...this.body, this.level];
    chain.reduce((a, b) => a.connect(b));
    const room = new ConvolverNode(c, { buffer: this.#room(1.4) }), wet = new GainNode(c, { gain: 0.2 });
    this.recordOut = new MediaStreamAudioDestinationNode(c);
    const limit = new DynamicsCompressorNode(c, { threshold: -8, ratio: 12, attack: 0.002 });
    this.level.connect(limit); this.level.connect(room).connect(wet).connect(limit);
    limit.connect(c.destination); limit.connect(this.recordOut);
    await resumed;
    this.set(this.sound);
  }
  set(sound) {
    this.sound = sound;
    if (!this.node) return;
    this.body.forEach((f, i) => (f.gain.value = sound.body[i]));
    this.level.gain.value = sound.level;
    this.shaper.curve = sound.drive ? Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(sound.drive * (i / 512 - 1))) : null;
  }
  #room(sec) {
    const n = Math.floor(sec * this.ctx.sampleRate), b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0, lp = 0; i < n; i++) d[i] = (lp += 0.35 * (Math.random() * 2 - 1 - lp)) * (1 - i / n) ** 3;
    }
    return b;
  }
  pluck(id, midi, vel, pos = 0.25, x = 0.5) {
    const { sustain, bright, buzz } = this.sound;
    this.node?.port.postMessage({ type: 'pluck', id, freq: midiToFreq(midi), vel, pos, pan: x * 2 - 1, sustain, bright, buzz });
  }
  mute(id) { this.node?.port.postMessage({ type: 'mute', id }); }
}
