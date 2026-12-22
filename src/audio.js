// Procedural desk foley via Web Audio API (zero external assets, zero cost).

let audioCtx = null;
let muted = false;

function ensureContext() {
  if (muted) return null;
  if (!audioCtx) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    audioCtx = new AudioCtor();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setMuted(value) {
  muted = Boolean(value);
}

export function isMuted() {
  return muted;
}

function playTone(freq, duration, type = "sine", gainPeak = 0.08, endFreq = null) {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playNoiseBurst(duration = 0.09, filterFreq = 850, gainPeak = 0.12) {
  const ctx = ensureContext();
  if (!ctx) return;
  const sampleCount = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = filterFreq;
  filter.Q.value = 1.2;

  const gain = ctx.createGain();
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(gainPeak, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(now);
}

export function playStampThunk() {
  playTone(135, 0.14, "triangle", 0.22, 42);
  playNoiseBurst(0.08, 620, 0.14);
}

export function playClick() {
  playTone(520, 0.045, "square", 0.03, 280);
}

export function playTick() {
  playTone(920, 0.03, "sine", 0.035, 640);
}

export function playShutter() {
  playNoiseBurst(0.055, 1800, 0.09);
  setTimeout(() => playTone(220, 0.22, "sawtooth", 0.025, 310), 60);
}

export function playBellGood() {
  playTone(660, 0.18, "sine", 0.09);
  setTimeout(() => playTone(990, 0.28, "sine", 0.07), 90);
}

export function playBellBad() {
  playTone(230, 0.16, "sawtooth", 0.06, 175);
  setTimeout(() => playTone(165, 0.25, "sawtooth", 0.06, 120), 110);
}

export function playReceiptPrint() {
  for (let i = 0; i < 4; i += 1) {
    setTimeout(() => playNoiseBurst(0.05, 1400 + i * 220, 0.05), i * 70);
  }
  setTimeout(() => playTone(880, 0.28, "triangle", 0.06), 310);
}
