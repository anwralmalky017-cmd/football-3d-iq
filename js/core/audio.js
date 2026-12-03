// Sound effects made with WebAudio, no audio files. Starts only after a user tap (browser rule).
let ctx = null;
let master = null;
let noiseBuf = null;
let crowdGain = null;
let enabled = true;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
  } catch (e) {
    return null;
  }
  master = ctx.createGain();
  master.gain.value = 0.6;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

// Recorded one-shot sounds (small MP3 files next to the game). Loaded once; if loading fails, the synth sounds are used.
const SAMPLE_FILES = { whistle: 'sounds/whistle.mp3', kick: 'sounds/kick.mp3', goal: 'sounds/goal.mp3' };
const samples = {};
let loadStarted = false;

function loadSamples() {
  if (loadStarted) return;
  loadStarted = true;
  const c = ensure();
  if (!c) return;
  for (const [name, file] of Object.entries(SAMPLE_FILES)) {
    const url = new URL('../../' + file, import.meta.url).href;
    fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => (buf ? c.decodeAudioData(buf) : null))
      .then((audio) => { if (audio) samples[name] = audio; })
      .catch(() => {});
  }
}

function play(name, gain = 0.8) {
  if (!ctx || !enabled || !samples[name]) return false;
  const s = ctx.createBufferSource();
  const g = ctx.createGain();
  s.buffer = samples[name];
  g.gain.value = gain;
  s.connect(g); g.connect(master);
  s.start();
  return true;
}

export function unlock() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
  loadSamples();
}

export function setEnabled(on) {
  enabled = !!on;
  if (!enabled && crowdGain) crowdGain.gain.value = 0;
}

function noise(dur, freq, q, gain, when = 0) {
  if (!ctx || !enabled) return;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  const t = ctx.currentTime + when;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur + 0.05);
}

function tone(freq, dur, gain, type = 'sine', when = 0, slideTo = null) {
  if (!ctx || !enabled) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  const t = ctx.currentTime + when;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  kick(power = 0.5) { if (play('kick', 0.5 + power * 0.4)) return; noise(0.08, 400 + power * 600, 1.2, 0.35 + power * 0.2); tone(180, 0.08, 0.12, 'triangle'); },
  tackle() { noise(0.18, 900, 0.8, 0.4); },
  whistle() { if (play('whistle', 0.7)) return; tone(2400, 0.35, 0.12, 'sine', 0, 2300); },
  goal() { if (play('goal', 0.9)) return; tone(523, 0.2, 0.15, 'triangle'); tone(659, 0.2, 0.15, 'triangle', 0.15); tone(784, 0.4, 0.18, 'triangle', 0.3); noise(1.4, 1500, 0.4, 0.25, 0.2); },
  save() { noise(0.12, 1200, 1.4, 0.3); },
  post() { tone(900, 0.15, 0.2, 'square'); },
  card() { tone(700, 0.12, 0.1, 'square'); },
  click() { tone(880, 0.04, 0.08, 'square'); },
};

// Crowd murmur: a looping filtered noise whose level follows the match mood.
export function crowd(level) {
  const c = ensure();
  if (!c || !enabled) return;
  if (!crowdGain) {
    const s = c.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    crowdGain = c.createGain();
    crowdGain.gain.value = 0;
    s.connect(f); f.connect(crowdGain); crowdGain.connect(master);
    s.start();
  }
  crowdGain.gain.setTargetAtTime(0.05 + clampLevel(level) * 0.12, c.currentTime, 0.4);
}

function clampLevel(v) {
  return Math.max(0, Math.min(1, v));
}

export function stopCrowd() {
  if (crowdGain && ctx) crowdGain.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
}
