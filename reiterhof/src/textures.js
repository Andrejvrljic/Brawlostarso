// Alle Texturen werden beim Start auf <canvas> gemalt – keine Bilddateien nötig.
import * as THREE from '../vendor/three.bundle.js';
import { noise2, fbm, rng } from './math.js';

let maxAniso = 4;
export function setMaxAnisotropy(n) { maxAniso = n; }

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(canvas, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Normalenkarte aus einem Graustufen-Canvas (hell = hoch). */
function normalFromHeight(hc, strength = 2) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d');
  const img = ctx.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = (-dx / len * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / len * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(out, { srgb: false });
}

/** Pixelweise füllen (kachelbar durch periodisches Rauschen). */
function fillPixels(c, fn) {
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(c.width, c.height);
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const [r, g, b, a = 255] = fn(x, y);
      const i = (y * c.width + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Kachelbares Rauschen: mischt vier Ecken, damit die Textur nahtlos ist. */
function tileNoise(x, y, size, scale, oct = 4) {
  const u = x / size, v = y / size;
  const f = (a, b) => fbm(a * scale, b * scale, oct);
  return (
    f(u, v) * (1 - u) * (1 - v) +
    f(u - 1, v) * u * (1 - v) +
    f(u, v - 1) * (1 - u) * v +
    f(u - 1, v - 1) * u * v
  );
}

// Zeichnet Striche mit Wrap-around, damit Kacheln nahtlos bleiben
function wrapStroke(ctx, size, fn) {
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      ctx.save();
      ctx.translate(ox, oy);
      fn(ctx);
      ctx.restore();
    }
  }
}

export function grassTexture() {
  const S = 512;
  const c = makeCanvas(S);
  fillPixels(c, (x, y) => {
    const n = tileNoise(x, y, S, 6);
    const m = tileNoise(x + 77, y + 33, S, 22, 2);
    return [48 + n * 40 + m * 14, 74 + n * 46 + m * 16, 26 + n * 14];
  });
  const ctx = c.getContext('2d');
  const r = rng(5);
  for (let i = 0; i < 9000; i++) {
    const x = r() * S, y = r() * S, l = 3 + r() * 9, a = (r() - 0.5) * 1.2;
    const g = 80 + r() * 90;
    ctx.strokeStyle = `rgba(${g * 0.55},${g},${g * 0.3},${0.35 + r() * 0.4})`;
    ctx.lineWidth = 0.8 + r() * 1.2;
    wrapStroke(ctx, S, (k) => {
      k.beginPath();
      k.moveTo(x, y);
      k.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l);
      k.stroke();
    });
  }
  return toTexture(c);
}

export function dirtTexture() {
  const S = 512;
  const c = makeCanvas(S);
  fillPixels(c, (x, y) => {
    const n = tileNoise(x, y, S, 8);
    const f = tileNoise(x + 9, y + 3, S, 40, 2);
    const v = 0.75 + n * 0.4 + f * 0.15;
    return [118 * v, 92 * v, 64 * v];
  });
  const ctx = c.getContext('2d');
  const r = rng(9);
  for (let i = 0; i < 1600; i++) {
    const x = r() * S, y = r() * S, s = 0.8 + r() * 2.8;
    const g = 90 + r() * 100;
    ctx.fillStyle = `rgba(${g},${g * 0.9},${g * 0.8},0.8)`;
    wrapStroke(ctx, S, (k) => {
      k.beginPath();
      k.ellipse(x, y, s, s * (0.6 + r() * 0.4), r() * 3, 0, Math.PI * 2);
      k.fill();
    });
  }
  return toTexture(c);
}

export function sandTexture() {
  const S = 512;
  const c = makeCanvas(S);
  fillPixels(c, (x, y) => {
    const n = tileNoise(x, y, S, 5);
    const g = Math.random() * 0.12;
    const v = 0.86 + n * 0.22 + g;
    return [204 * v, 178 * v, 136 * v];
  });
  // Hufspuren und Rillen vom Abziehen
  const ctx = c.getContext('2d');
  const r = rng(11);
  for (let i = 0; i < 90; i++) {
    const x = r() * S, y = r() * S;
    ctx.strokeStyle = 'rgba(120,96,64,0.25)';
    ctx.lineWidth = 2;
    wrapStroke(ctx, S, (k) => {
      k.beginPath();
      k.arc(x, y, 5 + r() * 2, 0.3, Math.PI - 0.3);
      k.stroke();
    });
  }
  return toTexture(c);
}

export function noiseTexture() {
  const S = 256;
  const c = makeCanvas(S);
  fillPixels(c, (x, y) => {
    const v = tileNoise(x, y, S, 4) * 255;
    return [v, v, v];
  });
  return toTexture(c, { srgb: false });
}

/** Holzbretter (senkrecht). Gibt {map, normalMap} zurück. */
export function plankTextures(base = [92, 52, 34], boards = 6) {
  const S = 512;
  const c = makeCanvas(S), hc = makeCanvas(S);
  const bw = S / boards;
  const r = rng(base[0] * 7 + boards);
  const shades = Array.from({ length: boards }, () => 0.8 + r() * 0.35);
  fillPixels(c, (x, y) => {
    const b = Math.floor(x / bw);
    const grain = noise2(x * 0.9, y * 0.012 + b * 13) * 0.25 + noise2(x * 0.15, y * 0.004 + b) * 0.2;
    const v = shades[b] * (0.82 + grain);
    const gap = x % bw < 2 ? 0.35 : 1;
    return [base[0] * v * gap, base[1] * v * gap, base[2] * v * gap];
  });
  fillPixels(hc, (x, y) => {
    const b = Math.floor(x / bw);
    const g = noise2(x * 0.9, y * 0.012 + b * 13) * 60;
    const v = x % bw < 2 ? 20 : 170 + g;
    return [v, v, v];
  });
  return { map: toTexture(c), normalMap: normalFromHeight(hc, 3) };
}

/** Dachziegel in Reihen. */
export function roofTextures(base = [140, 62, 44]) {
  const S = 512, rows = 8, cols = 8;
  const c = makeCanvas(S), hc = makeCanvas(S);
  const tw = S / cols, th = S / rows;
  const r = rng(base[0]);
  const shade = Array.from({ length: rows * cols }, () => 0.75 + r() * 0.4);
  fillPixels(c, (x, y) => {
    const row = Math.floor(y / th);
    const off = row % 2 ? tw / 2 : 0;
    const col = Math.floor(((x + off) % S) / tw);
    const ty = (y % th) / th;
    const tx = (((x + off) % S) % tw) / tw;
    const edge = Math.min(tx, 1 - tx);
    const s = shade[row * cols + col] * (0.65 + ty * 0.45) * (edge < 0.04 ? 0.55 : 1);
    const n = noise2(x * 0.2, y * 0.2) * 0.15;
    return [base[0] * (s + n), base[1] * (s + n), base[2] * (s + n)];
  });
  fillPixels(hc, (x, y) => {
    const row = Math.floor(y / th);
    const off = row % 2 ? tw / 2 : 0;
    const ty = (y % th) / th;
    const tx = (((x + off) % S) % tw) / tw;
    const edge = Math.min(tx, 1 - tx);
    const v = (ty * 200 + 30) * (edge < 0.04 ? 0.3 : 1);
    return [v, v, v];
  });
  return { map: toTexture(c), normalMap: normalFromHeight(hc, 4) };
}

export function plasterTexture() {
  const S = 256;
  const c = makeCanvas(S);
  fillPixels(c, (x, y) => {
    const n = tileNoise(x, y, S, 10) * 0.12 + Math.random() * 0.04;
    const v = 0.88 + n;
    return [238 * v, 232 * v, 218 * v];
  });
  return toTexture(c);
}

export function stoneTextures() {
  const S = 512;
  const c = makeCanvas(S), hc = makeCanvas(S);
  const r = rng(21);
  const ctx = c.getContext('2d'), hx = hc.getContext('2d');
  ctx.fillStyle = '#6f6a62';
  ctx.fillRect(0, 0, S, S);
  hx.fillStyle = '#000';
  hx.fillRect(0, 0, S, S);
  const rows = 6;
  for (let row = 0; row < rows; row++) {
    let x = row % 2 ? -40 : 0;
    const y = (row / rows) * S, h = S / rows;
    while (x < S) {
      const w = 60 + r() * 70;
      const g = 110 + r() * 60;
      ctx.fillStyle = `rgb(${g},${g * 0.96},${g * 0.9})`;
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 10);
      ctx.fill();
      const hg = 150 + r() * 80;
      hx.fillStyle = `rgb(${hg},${hg},${hg})`;
      hx.beginPath();
      hx.roundRect(x + 3, y + 3, w - 6, h - 6, 14);
      hx.fill();
      x += w;
    }
  }
  return { map: toTexture(c), normalMap: normalFromHeight(hc, 2.5) };
}

export function barkTextures() {
  const S = 256;
  const c = makeCanvas(S), hc = makeCanvas(S);
  fillPixels(hc, (x, y) => {
    const v = (noise2(x * 0.12, y * 0.015) * 0.7 + noise2(x * 0.5, y * 0.05) * 0.3) * 255;
    return [v, v, v];
  });
  const hd = hc.getContext('2d').getImageData(0, 0, S, S).data;
  fillPixels(c, (x, y) => {
    const v = hd[(y * S + x) * 4] / 255;
    const k = 0.45 + v * 0.6;
    return [92 * k, 82 * k, 70 * k];
  });
  return { map: toTexture(c), normalMap: normalFromHeight(hc, 5) };
}

/** Blätterbüschel mit Transparenz (für Baumkronen). */
export function leafTexture(hue = 0) {
  const S = 256;
  const c = makeCanvas(S);
  const ctx = c.getContext('2d');
  const r = rng(77 + hue * 10);
  for (let i = 0; i < 220; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * S * 0.42;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const l = 10 + r() * 9;
    const g = 0.55 + r() * 0.55;
    ctx.fillStyle = `rgb(${(46 + hue * 34) * g},${(96 + hue * 12) * g},${(22 + hue * 4) * g})`;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(r() * Math.PI * 2);
    ctx.beginPath();
    ctx.ellipse(0, 0, l * 0.42, l, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,50,20,0.5)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(0, -l);
    ctx.lineTo(0, l);
    ctx.stroke();
    ctx.restore();
  }
  return toTexture(c, { repeat: false });
}

/** Haarsträhnen für Mähne und Schweif (weiß, wird eingefärbt). */
export function hairTexture() {
  const W = 128, H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const r = rng(31);
  for (let i = 0; i < 160; i++) {
    const x = r() * W;
    const len = H * (0.55 + r() * 0.45);
    const g = 170 + r() * 85;
    ctx.strokeStyle = `rgba(${g},${g},${g},${0.55 + r() * 0.45})`;
    ctx.lineWidth = 0.8 + r() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    const bend = (r() - 0.5) * 18;
    ctx.bezierCurveTo(x + bend * 0.3, len * 0.3, x + bend, len * 0.7, x + bend * 1.2, len);
    ctx.stroke();
  }
  return toTexture(c, { repeat: false });
}

/** Feine Fellstruktur als Normalenkarte. */
export function coatNormal() {
  const S = 256;
  const hc = makeCanvas(S);
  fillPixels(hc, (x, y) => {
    const v = (noise2(x * 0.9, y * 0.08) * 0.6 + tileNoise(x, y, S, 12, 2) * 0.4) * 255;
    return [v, v, v];
  });
  return normalFromHeight(hc, 1.2);
}

export function hayTexture() {
  const S = 256;
  const c = makeCanvas(S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b19a52';
  ctx.fillRect(0, 0, S, S);
  const r = rng(41);
  for (let i = 0; i < 2600; i++) {
    const x = r() * S, y = r() * S, l = 6 + r() * 22, a = r() * Math.PI;
    const g = 0.7 + r() * 0.5;
    ctx.strokeStyle = `rgba(${215 * g},${190 * g},${110 * g},0.85)`;
    ctx.lineWidth = 0.7 + r();
    wrapStroke(ctx, S, (k) => {
      k.beginPath();
      k.moveTo(x, y);
      k.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      k.stroke();
    });
  }
  return toTexture(c);
}

/** Gestreifte Springstange. */
export function poleTexture(color) {
  const c = makeCanvas(256, 16);
  const ctx = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#f4f2ec' : color;
    ctx.fillRect(i * 32, 0, 32, 16);
  }
  return toTexture(c, { repeat: false });
}

/** Schild mit Schrift. */
export function signTexture(lines, { w = 512, h = 256, bg = '#3d2a1c', fg = '#f3e9d2' } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    ctx.font = `${i === 0 ? 'bold 64px' : '36px'} Georgia, serif`;
    ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 70);
  });
  return toTexture(c, { repeat: false });
}
