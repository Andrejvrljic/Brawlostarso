// Der Pferdekörper als „digitaler Ton“: viele einfache Formen (Ellipsoide, Kegel mit runden Enden),
// die weich ineinanderfließen (Signed Distance Field + Surface Nets). Ergebnis: eine geschlossene,
// glatte Haut ohne Kanten an Schulter und Hüfte. Danach bekommt jeder Punkt Knochengewichte.

const L = 1, R = -1;
export const PART = { body: 0, neck: 1, head: 2, LF: 3, RF: 4, LH: 5, RH: 6, tail: 7 };

// ---------- Abstandsfunktionen ----------
function sdEllipsoid(px, py, pz, p) {
  const x = (px - p.c[0]) / p.r[0], y = (py - p.c[1]) / p.r[1], z = (pz - p.c[2]) / p.r[2];
  const k0 = Math.sqrt(x * x + y * y + z * z);
  const x2 = x / p.r[0], y2 = y / p.r[1], z2 = z / p.r[2];
  const k1 = Math.sqrt(x2 * x2 + y2 * y2 + z2 * z2);
  return k1 < 1e-9 ? -Math.min(...p.r) : (k0 * (k0 - 1)) / k1;
}

// Kegel mit runden Enden zwischen a und b (Radien r1, r2), nach Inigo Quilez
function sdRoundCone(px, py, pz, p) {
  const sx = p.sx ?? 1;
  const qx = p.a[0] + (px - p.a[0]) / sx;
  const bax = p.b[0] - p.a[0], bay = p.b[1] - p.a[1], baz = p.b[2] - p.a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = p.r1 - p.r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = qx - p.a[0], pay = py - p.a[1], paz = pz - p.a[2];
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const xvx = pax * l2 - bax * y, xvy = pay * l2 - bay * y, xvz = paz * l2 - baz * y;
  const x2 = xvx * xvx + xvy * xvy + xvz * xvz;
  const y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  let d;
  if (Math.sign(z) * a2 * z2 > k) d = Math.sqrt(x2 + z2) * il2 - p.r2;
  else if (Math.sign(y) * a2 * y2 < k) d = Math.sqrt(x2 + y2) * il2 - p.r1;
  else d = (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - p.r1;
  return d * Math.min(1, sx);
}

const sdPrim = (px, py, pz, p) => (p.type === 'e' ? sdEllipsoid(px, py, pz, p) : sdRoundCone(px, py, pz, p));

function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
function smax(a, b, k) { return -smin(-a, -b, k); }

// ---------- Die Formen des Pferdes (Ruhehaltung, Blick nach +z) ----------
const E = (c, r, bone, part, k = 0.08, extra = {}) => ({ type: 'e', c, r, bone, part, k, ...extra });
const C = (a, b, r1, r2, bone, part, k = 0.05, extra = {}) => ({ type: 'c', a, b, r1, r2, bone, part, k, ...extra });

export function horsePrimitives() {
  const P = [];
  const B = PART.body;
  // Rumpf
  P.push(E([0, 1.2, 0.33], [0.265, 0.36, 0.48], { chest: 0.7, body: 0.3 }, B, 0.12));
  P.push(E([0, 1.15, -0.1], [0.305, 0.365, 0.55], { body: 1 }, B, 0.14));
  P.push(E([0, 1.21, -0.7], [0.29, 0.335, 0.39], { hips: 1 }, B, 0.14));
  P.push(E([0, 1.36, -0.62], [0.2, 0.19, 0.4], { hips: 1 }, B, 0.12)); // Kruppe
  P.push(E([0, 1.42, 0.38], [0.11, 0.17, 0.3], { chest: 1 }, B, 0.12)); // Widerrist
  P.push(E([0, 1.05, 0.58], [0.2, 0.2, 0.17], { chest: 1 }, B, 0.1)); // Brust
  P.push(E([0, 0.94, 0.02], [0.2, 0.1, 0.42], { body: 1 }, B, 0.12)); // Bauch
  for (const s of [L, R]) {
    P.push(E([s * 0.14, 1.15, -0.93], [0.14, 0.24, 0.17], { hips: 1 }, B, 0.1)); // Sitzbeinhöcker
    P.push(C([s * 0.13, 1.44, 0.34], [s * 0.17, 1.1, 0.57], 0.075, 0.115, { chest: 1 }, B, 0.09)); // Schulterblatt
  }
  // Hals (seitlich abgeflacht)
  P.push(C([0, 1.3, 0.52], [0, 1.66, 0.85], 0.255, 0.17, { neck1: 1 }, PART.neck, 0.12, { sx: 0.62 }));
  P.push(C([0, 1.66, 0.85], [0, 1.99, 1.05], 0.17, 0.115, { neck2: 1 }, PART.neck, 0.08, { sx: 0.72 }));
  P.push(C([0, 1.52, 0.48], [0, 2.04, 1.0], 0.07, 0.055, { neck1: 0.5, neck2: 0.5 }, PART.neck, 0.08)); // Mähnenkamm
  // Kopf
  P.push(E([0, 1.97, 1.15], [0.1, 0.145, 0.135], { head: 1 }, PART.head, 0.06));
  P.push(C([0, 1.98, 1.13], [0, 1.6, 1.44], 0.095, 0.064, { head: 1 }, PART.head, 0.05, { sx: 0.88 }));
  P.push(E([0, 1.565, 1.465], [0.074, 0.085, 0.082], { head: 1 }, PART.head, 0.04)); // Maul
  for (const s of [L, R]) {
    P.push(E([s * 0.058, 1.87, 1.17], [0.055, 0.1, 0.105], { head: 1 }, PART.head, 0.05)); // Ganasche
    P.push(E([s * 0.085, 1.975, 1.18], [0.035, 0.032, 0.04], { head: 1 }, PART.head, 0.03)); // Augenbogen
  }
  // Schweifrübe
  P.push(C([0, 1.4, -0.98], [0, 1.22, -1.14], 0.065, 0.035, { tail1: 0.6, tail2: 0.4 }, PART.tail, 0.05));
  // Beine
  for (const [key, s] of [['LF', L], ['RF', R]]) {
    const k = (i) => key + i;
    const part = PART[key];
    P.push(C([s * 0.17, 1.1, 0.57], [s * 0.19, 0.93, 0.4], 0.115, 0.09, { [k(1)]: 1 }, part, 0.07)); // Oberarm
    P.push(E([s * 0.185, 0.93, 0.35], [0.065, 0.07, 0.07], { [k(1)]: 0.5, [k(2)]: 0.5 }, part, 0.05)); // Ellbogen
    P.push(C([s * 0.195, 0.92, 0.405], [s * 0.19, 0.52, 0.405], 0.088, 0.055, { [k(2)]: 1 }, part, 0.05)); // Unterarm
    P.push(E([s * 0.195, 0.78, 0.41], [0.07, 0.13, 0.082], { [k(2)]: 1 }, part, 0.04)); // Unterarmmuskel
    P.push(E([s * 0.19, 0.5, 0.41], [0.052, 0.056, 0.055], { [k(2)]: 0.5, [k(3)]: 0.5 }, part, 0.03)); // Vorderfußwurzel
    P.push(C([s * 0.19, 0.5, 0.41], [s * 0.19, 0.19, 0.414], 0.043, 0.039, { [k(3)]: 1 }, part, 0.02)); // Röhrbein
    P.push(E([s * 0.19, 0.17, 0.418], [0.05, 0.052, 0.056], { [k(3)]: 0.5, [k(4)]: 0.5 }, part, 0.025)); // Fesselgelenk
    P.push(C([s * 0.19, 0.17, 0.42], [s * 0.19, 0.075, 0.452], 0.04, 0.039, { [k(4)]: 1 }, part, 0.02)); // Fessel
    P.push(C([s * 0.19, 0.072, 0.458], [s * 0.19, 0.012, 0.478], 0.048, 0.066, { [k(4)]: 1 }, part, 0.012, { hoof: true }));
  }
  for (const [key, s] of [['LH', L], ['RH', R]]) {
    const k = (i) => key + i;
    const part = PART[key];
    P.push(C([s * 0.16, 1.22, -0.8], [s * 0.21, 0.9, -0.53], 0.165, 0.11, { [k(1)]: 1 }, part, 0.1)); // Oberschenkel
    P.push(C([s * 0.21, 0.88, -0.54], [s * 0.2, 0.56, -0.82], 0.1, 0.055, { [k(2)]: 1 }, part, 0.05)); // Unterschenkel
    P.push(E([s * 0.205, 0.74, -0.68], [0.068, 0.12, 0.085], { [k(2)]: 1 }, part, 0.04));
    P.push(E([s * 0.2, 0.545, -0.83], [0.05, 0.065, 0.06], { [k(2)]: 0.5, [k(3)]: 0.5 }, part, 0.03)); // Sprunggelenk
    P.push(C([s * 0.2, 0.6, -0.86], [s * 0.2, 0.52, -0.9], 0.03, 0.035, { [k(2)]: 0.6, [k(3)]: 0.4 }, part, 0.03)); // Fersenhöcker
    P.push(C([s * 0.2, 0.53, -0.825], [s * 0.2, 0.19, -0.79], 0.045, 0.04, { [k(3)]: 1 }, part, 0.02));
    P.push(E([s * 0.2, 0.17, -0.785], [0.05, 0.052, 0.056], { [k(3)]: 0.5, [k(4)]: 0.5 }, part, 0.025));
    P.push(C([s * 0.2, 0.17, -0.785], [s * 0.2, 0.075, -0.752], 0.04, 0.039, { [k(4)]: 1 }, part, 0.02));
    P.push(C([s * 0.2, 0.072, -0.748], [s * 0.2, 0.012, -0.73], 0.048, 0.066, { [k(4)]: 1 }, part, 0.012, { hoof: true }));
  }
  // Einbuchtungen: Nüstern und Maulspalte
  const cut = [];
  for (const s of [L, R]) cut.push(E([s * 0.04, 1.555, 1.535], [0.016, 0.026, 0.02], {}, PART.head, 0.015));
  cut.push(C([-0.065, 1.497, 1.43], [0.065, 1.497, 1.43], 0.008, 0.008, {}, PART.head, 0.01));
  for (const p of P) prepBounds(p);
  for (const p of cut) prepBounds(p);
  return { prims: P, cuts: cut };
}

function prepBounds(p) {
  const m = p.k + 0.03;
  if (p.type === 'e') {
    p.min = p.c.map((v, i) => v - p.r[i] - m);
    p.max = p.c.map((v, i) => v + p.r[i] + m);
  } else {
    const r = Math.max(p.r1, p.r2) / Math.min(1, p.sx ?? 1);
    p.min = [0, 1, 2].map((i) => Math.min(p.a[i], p.b[i]) - r - m);
    p.max = [0, 1, 2].map((i) => Math.max(p.a[i], p.b[i]) + r - 0 + m);
  }
}

/** Gesamter Abstand an einem Punkt (für Normalen und um Punkte auf die Oberfläche zu ziehen). */
export function horseSDF(model, x, y, z) {
  let d = 1;
  for (const p of model.prims) {
    if (x < p.min[0] || y < p.min[1] || z < p.min[2] || x > p.max[0] || y > p.max[1] || z > p.max[2]) continue;
    d = smin(d, sdPrim(x, y, z, p), p.k);
  }
  for (const p of model.cuts) {
    if (x < p.min[0] || y < p.min[1] || z < p.min[2] || x > p.max[0] || y > p.max[1] || z > p.max[2]) continue;
    d = smax(d, -sdPrim(x, y, z, p), p.k);
  }
  return Math.max(d, -y);
}

/**
 * Erzeugt Positionen, Normalen, Dreiecke, Knochengewichte und Teile-IDs.
 * h = Gitterabstand in Metern (kleiner = feiner, aber langsamer).
 */
export function buildHorseBody(h = 0.017) {
  const model = horsePrimitives();
  const x0 = -0.44, y0 = -0.03, z0 = -1.27;
  const nx = Math.ceil(0.88 / h) + 1, ny = Math.ceil(2.28 / h) + 1, nz = Math.ceil(2.95 / h) + 1;
  const field = new Float32Array(nx * ny * nz).fill(1);
  const I = (x, y, z) => x + nx * (y + ny * z);
  const applyPrim = (p, sub) => {
    const ix0 = Math.max(0, Math.floor((p.min[0] - x0) / h)), ix1 = Math.min(nx - 1, Math.ceil((p.max[0] - x0) / h));
    const iy0 = Math.max(0, Math.floor((p.min[1] - y0) / h)), iy1 = Math.min(ny - 1, Math.ceil((p.max[1] - y0) / h));
    const iz0 = Math.max(0, Math.floor((p.min[2] - z0) / h)), iz1 = Math.min(nz - 1, Math.ceil((p.max[2] - z0) / h));
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = z0 + iz * h;
      for (let iy = iy0; iy <= iy1; iy++) {
        const y = y0 + iy * h;
        let i = I(ix0, iy, iz);
        for (let ix = ix0; ix <= ix1; ix++, i++) {
          const d = sdPrim(x0 + ix * h, y, z, p);
          field[i] = sub ? smax(field[i], -d, p.k) : smin(field[i], d, p.k);
        }
      }
    }
  };
  for (const p of model.prims) applyPrim(p, false);
  for (const p of model.cuts) applyPrim(p, true);
  for (let iz = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) {
    const y = y0 + iy * h;
    for (let ix = 0; ix < nx; ix++) { const i = I(ix, iy, iz); field[i] = Math.max(field[i], -y); }
  }

  // ---------- Surface Nets ----------
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const corner = new Float32Array(8);
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const offs = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  for (let iz = 0; iz < nz - 1; iz++) for (let iy = 0; iy < ny - 1; iy++) for (let ix = 0; ix < nx - 1; ix++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      const v = field[I(ix + offs[c][0], iy + offs[c][1], iz + offs[c][2])];
      corner[c] = v;
      if (v < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      const va = corner[a], vb = corner[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += offs[a][0] + (offs[b][0] - offs[a][0]) * t;
      sy += offs[a][1] + (offs[b][1] - offs[a][1]) * t;
      sz += offs[a][2] + (offs[b][2] - offs[a][2]) * t;
      n++;
    }
    cellVert[I(ix, iy, iz)] = pos.length / 3;
    pos.push(x0 + (ix + sx / n) * h, y0 + (iy + sy / n) * h, z0 + (iz + sz / n) * h);
  }
  const idx = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let iz = 1; iz < nz - 1; iz++) for (let iy = 1; iy < ny - 1; iy++) for (let ix = 1; ix < nx - 1; ix++) {
    const v0 = field[I(ix, iy, iz)];
    const in0 = v0 < 0;
    // Kante in x-Richtung
    if (in0 !== (field[I(ix + 1, iy, iz)] < 0)) {
      quad(cellVert[I(ix, iy - 1, iz - 1)], cellVert[I(ix, iy, iz - 1)], cellVert[I(ix, iy, iz)], cellVert[I(ix, iy - 1, iz)], !in0);
    }
    if (in0 !== (field[I(ix, iy + 1, iz)] < 0)) {
      quad(cellVert[I(ix - 1, iy, iz - 1)], cellVert[I(ix - 1, iy, iz)], cellVert[I(ix, iy, iz)], cellVert[I(ix, iy, iz - 1)], !in0);
    }
    if (in0 !== (field[I(ix, iy, iz + 1)] < 0)) {
      quad(cellVert[I(ix - 1, iy - 1, iz)], cellVert[I(ix, iy - 1, iz)], cellVert[I(ix, iy, iz)], cellVert[I(ix - 1, iy, iz)], !in0);
    }
  }

  // ---------- Punkte genau auf die Oberfläche, Normalen aus dem Gradienten ----------
  const count = pos.length / 3;
  const nor = new Float32Array(count * 3);
  const e = h * 0.5;
  for (let i = 0; i < count; i++) {
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let gx = 0, gy = 0, gz = 0;
    for (let it = 0; it < 2; it++) {
      const d = horseSDF(model, x, y, z);
      gx = horseSDF(model, x + e, y, z) - horseSDF(model, x - e, y, z);
      gy = horseSDF(model, x, y + e, z) - horseSDF(model, x, y - e, z);
      gz = horseSDF(model, x, y, z + e) - horseSDF(model, x, y, z - e);
      const gl = Math.hypot(gx, gy, gz) || 1;
      gx /= gl; gy /= gl; gz /= gl;
      if (it === 0) { x -= gx * d; y -= gy * d; z -= gz * d; }
    }
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    nor[i * 3] = gx; nor[i * 3 + 1] = gy; nor[i * 3 + 2] = gz;
  }

  // ---------- Knochengewichte und Teile ----------
  const skinBones = [], skinW = [], part = new Float32Array(count);
  const sigma = 0.022;
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const ds = [];
    let dmin = Infinity, best = null;
    for (const p of model.prims) {
      if (x < p.min[0] || y < p.min[1] || z < p.min[2] || x > p.max[0] || y > p.max[1] || z > p.max[2]) continue;
      const d = sdPrim(x, y, z, p);
      ds.push([d, p]);
      if (d < dmin) { dmin = d; best = p; }
    }
    const acc = {};
    for (const [d, p] of ds) {
      const w = Math.exp(-(d - dmin) / sigma);
      if (w < 0.01) continue;
      for (const [b, bw] of Object.entries(p.bone)) acc[b] = (acc[b] ?? 0) + w * bw;
    }
    const arr = Object.entries(acc).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = arr.reduce((s, [, v]) => s + v, 0) || 1;
    skinBones.push(arr.map(([b]) => b));
    skinW.push(arr.map(([, v]) => v / sum));
    part[i] = best ? best.part : 0;
  }
  return { model, pos: new Float32Array(pos), nor, idx, skinBones, skinW, part };
}
