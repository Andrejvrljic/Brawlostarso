// Der Hof als reine Daten: Gebäude, Zäune, Reitplatz, Parcours, Gelände.
// Kein three.js hier, damit die Tests in Node laufen können.
// Koordinaten in Metern: x = Osten, z = Süden, y = oben.
import { clamp, fbm, smoothstep, closestOnSegment, lerp } from './math.js';

export const WORLD_RADIUS = 185; // weiter kann man nicht laufen/reiten

// ---------- Gebäude (achsparallele Kästen) ----------
export const BUILDINGS = {
  stable: { x: 0, z: -22, w: 26, d: 10, wall: 3.4, ridge: 6.6, name: 'Pferdestall' },
  barn: { x: 26, z: -23, w: 11, d: 12, wall: 4.2, ridge: 7.5, name: 'Heuscheune' },
  house: { x: -28, z: -21, w: 12, d: 10, wall: 5.6, ridge: 9.6, name: 'Wohnhaus' },
  shelter: { x: -52, z: 6, w: 9, d: 5, wall: 2.6, ridge: 3.4, name: 'Unterstand' },
};

// ---------- Koppel und Reitplatz ----------
export const PADDOCK = { x0: -64, z0: 0, x1: -24, z1: 42, gate: { side: 'e', from: 8, to: 12 } };
export const ARENA = { x0: 22, z0: 2, x1: 74, z1: 36, gate: { side: 'w', from: 5, to: 10 } };

// Heuraufe und Wassertrog in der Koppel (das Pferd frisst/trinkt dort selbst)
export const HAYRACK = { x: -44.5, z: 5 };
export const TROUGH = { x: -38, z: 4 };

// Orte, an denen man etwas tun kann
export const SPOTS = {
  hayStore: { x: 26, z: -15.6, name: 'Heulager' },
  tap: { x: -15, z: -15.2, name: 'Wasserhahn' },
  shop: { x: -28, z: -15.4, name: 'Hofladen' },
  board: { x: 19.5, z: 11, name: 'Turnierbrett' },
  bed: { x: -24, z: -15.4, name: 'Haustür' },
  tack: { x: -8, z: -16.4, name: 'Sattelkammer' },
};

export const PLAYER_SPAWN = { x: 2, z: 4, heading: Math.PI };
export const HORSE_SPAWN = { x: -40, z: 22 };

// ---------- Parcours (Springen) ----------
// angle = Richtung, in die man über den Sprung reitet (0 = +z, PI/2 = +x).
export const COURSE = [
  { n: 1, x: 34, z: 9, angle: Math.PI / 2, type: 'steil', color: '#c8392b' },
  { n: 2, x: 53, z: 9, angle: Math.PI / 2, type: 'steil', color: '#2c6fb7' },
  { n: 3, x: 67, z: 20, angle: 0, type: 'oxer', color: '#e0a526' },
  { n: 4, x: 55, z: 30, angle: -Math.PI / 2, type: 'steil', color: '#2f8a46' },
  { n: 5, x: 38, z: 30, angle: -Math.PI / 2, type: 'oxer', color: '#c8392b' },
  { n: 6, x: 29, z: 20, angle: Math.PI, type: 'steil', color: '#7b3fa0' },
  { n: 7, x: 45, z: 19, angle: Math.PI / 2, type: 'oxer', color: '#2c6fb7' },
];
export const JUMP_WIDTH = 3.4; // Breite der Stangen
export const START_LINE = { ax: 27, az: 3, bx: 27, bz: 15 };
export const FINISH_LINE = { ax: 58, az: 14, bx: 58, bz: 26 };

// ---------- Wege (für Bodentextur und Bäume) ----------
// Liste von Polylinien mit Breite. Der Rundweg führt um den Hof herum ins Gelände.
function ring(cx, cz, r, n, wobble) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r + Math.sin(a * 3) * wobble + Math.cos(a * 5) * wobble * 0.5;
    pts.push([cx + Math.cos(a) * rr, cz + Math.sin(a) * rr]);
  }
  return pts;
}
export const PATHS = [
  { w: 3.2, pts: [[-24, 10], [-12, 8], [0, 6], [12, 8.5], [22, 9.5]] }, // Koppeltor – Hof – Reitplatz
  { w: 3, pts: [[0, 6], [0, -12]] }, // zum Stall
  { w: 2.4, pts: [[0, 6], [-6, 30], [-2, 60], [10, 96], [20, 118]] }, // hinaus ins Gelände
  { w: 2.6, pts: ring(0, 10, 122, 48, 9) }, // Rundweg für Ausritte
  { w: 2.2, pts: [[48, 36], [60, 60], [80, 92], [96, 110]] },
];
export const YARD = { x0: -36, z0: -16, x1: 36, z1: 1 }; // gepflasterter/gekiester Hofplatz

// ---------- Gelände ----------
/** Höhe des Geländes. Der Hof selbst ist eben, außen herum sanfte Hügel. */
export function terrainHeight(x, z) {
  const r = Math.hypot(x - 4, z - 8);
  const outer = smoothstep(92, 175, r);
  const hills = (fbm(x * 0.0075 + 3.1, z * 0.0075 - 1.7, 4) - 0.42) * 34 * outer;
  const rim = smoothstep(170, 260, r) * 38; // ferne Hügelkette am Horizont
  const gentle = (fbm(x * 0.04, z * 0.04, 2) - 0.5) * 0.7 * smoothstep(70, 100, r);
  return Math.max(-2, hills + rim + gentle);
}

// ---------- Kollision ----------
/** Zaunrechteck mit Toröffnung als Liste von Strecken. */
export function fenceSegments(area) {
  const { x0, z0, x1, z1, gate } = area;
  const sides = {
    n: [[x0, z0], [x1, z0]],
    s: [[x0, z1], [x1, z1]],
    w: [[x0, z0], [x0, z1]],
    e: [[x1, z0], [x1, z1]],
  };
  const segs = [];
  for (const [side, [[ax, az], [bx, bz]]] of Object.entries(sides)) {
    if (gate && gate.side === side) {
      // Tor: from/to sind Abstände vom Startpunkt der Seite
      const len = Math.hypot(bx - ax, bz - az);
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      segs.push({ ax, az, bx: ax + ux * gate.from, bz: az + uz * gate.from });
      segs.push({ ax: ax + ux * gate.to, az: az + uz * gate.to, bx, bz });
    } else {
      segs.push({ ax, az, bx, bz });
    }
  }
  return segs;
}

/** Endpunkte der Stangen eines Sprungs (quer zur Reitrichtung). */
export function jumpSegment(j) {
  const px = Math.cos(j.angle), pz = -Math.sin(j.angle); // senkrecht zur Reitrichtung
  const h = JUMP_WIDTH / 2;
  return { ax: j.x - px * h, az: j.z - pz * h, bx: j.x + px * h, bz: j.z + pz * h };
}

export function buildColliders() {
  const boxes = [];
  for (const [id, b] of Object.entries(BUILDINGS)) {
    boxes.push({ id, x0: b.x - b.w / 2, z0: b.z - b.d / 2, x1: b.x + b.w / 2, z1: b.z + b.d / 2 });
  }
  // kleine Dinge
  boxes.push({ id: 'trough', x0: TROUGH.x - 1, z0: TROUGH.z - 0.35, x1: TROUGH.x + 1, z1: TROUGH.z + 0.35 });
  boxes.push({ id: 'hayrack', x0: HAYRACK.x - 0.9, z0: HAYRACK.z - 0.45, x1: HAYRACK.x + 0.9, z1: HAYRACK.z + 0.45 });
  const segs = [...fenceSegments(PADDOCK), ...fenceSegments(ARENA)].map((s) => ({ ...s, kind: 'fence' }));
  const jumps = COURSE.map((j) => ({ ...jumpSegment(j), kind: 'jump', n: j.n }));
  return { boxes, segs, jumps, circles: [] };
}

/**
 * Schiebt einen Kreis aus allen Hindernissen heraus.
 * `opts.ignoreJump` = Nummer eines Sprungs, der gerade übersprungen wird (oder 'all').
 * Gibt {x, z, hitJump} zurück (hitJump = Nummer des Sprungs, gegen den man gelaufen ist).
 */
export function resolveCircle(x, z, r, col, opts = {}) {
  let hitJump = null;
  for (let iter = 0; iter < 2; iter++) {
    for (const b of col.boxes) {
      const cx = clamp(x, b.x0, b.x1), cz = clamp(z, b.z0, b.z1);
      let dx = x - cx, dz = z - cz;
      const d = Math.hypot(dx, dz);
      if (d < r) {
        if (d < 1e-6) {
          // Mittelpunkt im Kasten: zur nächsten Kante raus
          const opts4 = [[x - b.x0, -1, 0], [b.x1 - x, 1, 0], [z - b.z0, 0, -1], [b.z1 - z, 0, 1]];
          opts4.sort((p, q) => p[0] - q[0]);
          const [dist, ox, oz] = opts4[0];
          x += ox * (dist + r);
          z += oz * (dist + r);
        } else {
          x = cx + (dx / d) * r;
          z = cz + (dz / d) * r;
        }
      }
    }
    for (const s of col.segs) {
      const c = closestOnSegment(x, z, s.ax, s.az, s.bx, s.bz);
      const rr = r + 0.08;
      if (c.d < rr && c.d > 1e-6) {
        x = c.x + ((x - c.x) / c.d) * rr;
        z = c.z + ((z - c.z) / c.d) * rr;
      }
    }
    if (opts.jumps !== false) {
      for (const s of col.jumps) {
        if (opts.ignoreJump === 'all' || opts.ignoreJump === s.n) continue;
        const c = closestOnSegment(x, z, s.ax, s.az, s.bx, s.bz);
        const rr = r + 0.1;
        if (c.d < rr && c.d > 1e-6) {
          x = c.x + ((x - c.x) / c.d) * rr;
          z = c.z + ((z - c.z) / c.d) * rr;
          hitJump = s.n;
        }
      }
    }
    for (const c of col.circles) {
      const dx = x - c.x, dz = z - c.z;
      const d = Math.hypot(dx, dz), rr = r + c.r;
      if (d < rr && d > 1e-6) {
        x = c.x + (dx / d) * rr;
        z = c.z + (dz / d) * rr;
      }
    }
  }
  const rw = Math.hypot(x, z);
  if (rw > WORLD_RADIUS) {
    x *= WORLD_RADIUS / rw;
    z *= WORLD_RADIUS / rw;
  }
  return { x, z, hitJump };
}

export function inRect(x, z, a, pad = 0) {
  return x > a.x0 + pad && x < a.x1 - pad && z > a.z0 + pad && z < a.z1 - pad;
}

/** Abstand zum nächsten Weg (für Texturen und um Bäume vom Weg fernzuhalten). */
export function distToPath(x, z) {
  let best = Infinity, w = 0;
  for (const p of PATHS) {
    for (let i = 0; i < p.pts.length - 1; i++) {
      const [ax, az] = p.pts[i], [bx, bz] = p.pts[i + 1];
      const c = closestOnSegment(x, z, ax, az, bx, bz);
      const d = c.d - p.w / 2;
      if (d < best) { best = d; w = p.w; }
    }
  }
  return { d: best, w };
}

/** Bodenart an einer Stelle: 0 = Gras, 1 = Erde/Weg, 2 = Sand (Reitplatz). Weiche Werte für Übergänge. */
export function groundMix(x, z) {
  let sand = 0, dirt = 0;
  if (inRect(x, z, ARENA, -0.3)) sand = 1;
  const path = distToPath(x, z);
  dirt = Math.max(dirt, 1 - smoothstep(-0.4, 0.9, path.d));
  // Hofplatz
  const yx = Math.max(YARD.x0 - x, x - YARD.x1, 0), yz = Math.max(YARD.z0 - z, z - YARD.z1, 0);
  dirt = Math.max(dirt, 1 - smoothstep(0, 2.5, Math.hypot(yx, yz)));
  // Ausgetretene Stellen an Tor, Trog und Raufe
  for (const p of [HAYRACK, TROUGH, { x: PADDOCK.x1, z: 10 }, { x: ARENA.x0, z: 9.5 }]) {
    dirt = Math.max(dirt, (1 - smoothstep(0.5, 4.5, Math.hypot(x - p.x, z - p.z))) * 0.85);
  }
  // Ränder der Koppel etwas abgegrast
  if (inRect(x, z, PADDOCK)) dirt = Math.max(dirt, 0.18 * fbm(x * 0.3, z * 0.3, 2));
  return { sand, dirt: dirt * (1 - sand) };
}

/** Darf hier ein Baum/Busch stehen? */
export function freeForTree(x, z, margin = 4) {
  for (const b of Object.values(BUILDINGS)) {
    if (Math.abs(x - b.x) < b.w / 2 + margin + 3 && Math.abs(z - b.z) < b.d / 2 + margin + 3) return false;
  }
  if (inRect(x, z, PADDOCK, -margin) || inRect(x, z, ARENA, -margin)) return false;
  if (x > YARD.x0 - margin && x < YARD.x1 + margin && z > YARD.z0 - 14 && z < YARD.z1 + margin + 4) return false;
  if (distToPath(x, z).d < margin * 0.6) return false;
  return true;
}

export { lerp };
