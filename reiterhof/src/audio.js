// Geräusche werden live erzeugt (Web Audio) – keine Sounddateien.

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ambT = 0;
  }

  /** Muss nach einer Nutzeraktion aufgerufen werden (Browser-Regel). */
  start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // leiser Wind als Dauerton
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.035;
    src.connect(lp).connect(this.windGain).connect(this.master);
    src.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.7;
  }

  noiseBurst({ freq = 800, q = 1, type = 'bandpass', dur = 0.08, vol = 0.3, attack = 0.002, when = 0, sweepTo = null }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }

  tone({ freq = 440, to = null, dur = 0.2, vol = 0.2, type = 'sine', when = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Hufschlag je nach Boden: 'grass' | 'sand' | 'dirt' */
  hoof(surface, gait, dist = 0) {
    const v = Math.max(0, 1 - dist / 40) * (gait === 'gallop' ? 1 : gait === 'canter' ? 0.85 : gait === 'trot' ? 0.7 : 0.5);
    if (v <= 0.01) return;
    const r = 0.85 + Math.random() * 0.3;
    if (surface === 'dirt') {
      this.noiseBurst({ freq: 1500 * r, q: 2.5, dur: 0.05, vol: 0.32 * v });
      this.noiseBurst({ freq: 260 * r, q: 1.2, dur: 0.09, vol: 0.3 * v });
    } else if (surface === 'sand') {
      this.noiseBurst({ freq: 700 * r, q: 0.8, dur: 0.11, vol: 0.2 * v, attack: 0.008 });
      this.noiseBurst({ freq: 180 * r, type: 'lowpass', dur: 0.1, vol: 0.32 * v });
    } else {
      this.noiseBurst({ freq: 320 * r, type: 'lowpass', dur: 0.12, vol: 0.42 * v, attack: 0.004 });
      this.noiseBurst({ freq: 2200 * r, q: 0.7, dur: 0.06, vol: 0.05 * v });
    }
  }

  step(surface) {
    const r = 0.9 + Math.random() * 0.2;
    if (surface === 'grass') this.noiseBurst({ freq: 1800 * r, q: 0.6, dur: 0.07, vol: 0.05, attack: 0.01 });
    else if (surface === 'sand') this.noiseBurst({ freq: 900 * r, q: 0.7, dur: 0.09, vol: 0.06, attack: 0.01 });
    else this.noiseBurst({ freq: 2500 * r, q: 1.5, dur: 0.05, vol: 0.06 });
  }

  snort() {
    this.noiseBurst({ freq: 900, sweepTo: 250, q: 1.2, dur: 0.45, vol: 0.25, attack: 0.03 });
    this.noiseBurst({ freq: 140, type: 'lowpass', dur: 0.3, vol: 0.15, attack: 0.02, when: 0.05 });
  }

  /** Wiehern: tonaler Ruf mit Vibrato, der abfällt. */
  neigh() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 11;
    const lfoG = this.ctx.createGain();
    lfoG.gain.value = 45;
    lfo.connect(lfoG).connect(o.frequency);
    o.frequency.setValueAtTime(620, t);
    o.frequency.linearRampToValueAtTime(980, t + 0.15);
    o.frequency.linearRampToValueAtTime(760, t + 0.6);
    o.frequency.exponentialRampToValueAtTime(330, t + 1.2);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1400;
    f.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.08);
    g.gain.linearRampToValueAtTime(0.09, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 1.25);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    lfo.start(t);
    o.stop(t + 1.3);
    lfo.stop(t + 1.3);
  }

  knock() {
    this.tone({ freq: 210, to: 140, dur: 0.25, vol: 0.35, type: 'triangle' });
    this.tone({ freq: 190, to: 130, dur: 0.25, vol: 0.3, type: 'triangle', when: 0.32 });
    this.noiseBurst({ freq: 900, q: 2, dur: 0.06, vol: 0.2 });
  }

  bell() {
    for (const [f, v] of [[880, 0.2], [1318, 0.1], [2093, 0.05]]) this.tone({ freq: f, dur: 1.6, vol: v });
  }

  coin() {
    this.tone({ freq: 1320, dur: 0.12, vol: 0.12, type: 'square' });
    this.tone({ freq: 1760, dur: 0.25, vol: 0.1, type: 'square', when: 0.08 });
  }

  brush() { this.noiseBurst({ freq: 3500, q: 0.8, dur: 0.18, vol: 0.05, attack: 0.05 }); }

  applause() {
    for (let i = 0; i < 60; i++) this.noiseBurst({ freq: 1500 + Math.random() * 1500, q: 3, dur: 0.03, vol: 0.06 + Math.random() * 0.05, when: Math.random() * 2.2 });
  }

  /** Vögel am Tag, Grillen in der Nacht. */
  ambience(dt, night) {
    if (!this.ctx) return;
    this.ambT -= dt;
    if (this.ambT > 0) return;
    if (night) {
      this.ambT = 0.4 + Math.random() * 0.6;
      for (let i = 0; i < 3; i++) this.tone({ freq: 4200 + Math.random() * 300, dur: 0.035, vol: 0.012, when: i * 0.06 });
    } else {
      this.ambT = 1.5 + Math.random() * 4;
      const base = 2400 + Math.random() * 1800;
      const n = 2 + Math.floor(Math.random() * 5);
      for (let i = 0; i < n; i++) {
        this.tone({ freq: base * (0.9 + Math.random() * 0.25), to: base * (1.2 + Math.random() * 0.3), dur: 0.07 + Math.random() * 0.06, vol: 0.02, when: i * 0.13 });
      }
    }
  }
}
