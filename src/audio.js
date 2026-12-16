// Soundeffekte, komplett per WebAudio erzeugt (keine Audiodateien nötig).
let ac = null;
let master = null;
let noiseBuf = null;
let muted = false;
const lastPlayed = new Map();

export function initAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  master = ac.createGain();
  master.gain.value = 0.35;
  master.connect(ac.destination);
  noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
}

export function setMuted(m) { muted = m; }
export function isMuted() { return muted; }

function blip(f0, f1, dur, type, vol, delay = 0) {
  const t = ac.currentTime + delay;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq) {
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(g).connect(master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

function melody(notes, step, type, vol) {
  notes.forEach((n, i) => blip(n, n * 1.01, step * 1.6, type, vol, i * step));
}

export function playSfx(name, vol = 1) {
  if (!ac || muted || vol <= 0.03) return;
  // dasselbe Geräusch nicht öfter als alle 40 ms
  const now = ac.currentTime;
  if (now - (lastPlayed.get(name) ?? -1) < 0.04) return;
  lastPlayed.set(name, now);
  switch (name) {
    case 'shoot': blip(760, 360, 0.07, 'square', 0.1 * vol); break;
    case 'shotgun': noise(0.14, 0.3 * vol, 1600); blip(200, 90, 0.1, 'square', 0.1 * vol); break;
    case 'snipe': blip(1400, 260, 0.18, 'sawtooth', 0.11 * vol); break;
    case 'lob': blip(260, 620, 0.16, 'triangle', 0.18 * vol); break;
    case 'hit': noise(0.05, 0.18 * vol, 3200); break;
    case 'boom': noise(0.4, 0.45 * vol, 800); blip(130, 40, 0.3, 'sine', 0.35 * vol); break;
    case 'crate': noise(0.2, 0.3 * vol, 1200); blip(180, 70, 0.12, 'triangle', 0.15 * vol); break;
    case 'super': blip(380, 1300, 0.3, 'sawtooth', 0.14 * vol); blip(570, 1900, 0.3, 'square', 0.06 * vol); break;
    case 'ko': blip(620, 70, 0.45, 'square', 0.14 * vol); break;
    case 'tick': blip(880, 880, 0.08, 'square', 0.12); break;
    case 'go': blip(660, 1320, 0.25, 'square', 0.14); break;
    case 'win': melody([523, 659, 784, 1047], 0.12, 'square', 0.12); break;
    case 'lose': melody([392, 330, 262, 196], 0.16, 'triangle', 0.16); break;
    case 'draw': melody([440, 440, 392], 0.14, 'triangle', 0.14); break;
  }
}
