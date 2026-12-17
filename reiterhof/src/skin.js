// Baut weiche, animierbare Körper (Pferd, Reiterin) aus „Röhren“ entlang eines Skeletts.
// Jede Röhre hat Querschnitte (Ellipsen) an Kontrollpunkten; dazwischen wird glatt interpoliert.
// Jeder Punkt hängt mit Gewichten an Knochen -> Gelenke biegen sich weich (SkinnedMesh).
import * as THREE from '../vendor/three.bundle.js';

export class Rig {
  /** defs: [{name, parent, pos:[x,y,z]}] – pos ist die Weltposition in Ruhehaltung. */
  constructor(defs) {
    this.bones = [];
    this.byName = {};
    this.index = {};
    this.restWorld = {};
    this.restLocal = {};
    defs.forEach((d, i) => {
      const b = new THREE.Bone();
      b.name = d.name;
      const pw = d.parent ? this.restWorld[d.parent] : [0, 0, 0];
      b.position.set(d.pos[0] - pw[0], d.pos[1] - pw[1], d.pos[2] - pw[2]);
      if (d.parent) this.byName[d.parent].add(b);
      this.bones.push(b);
      this.byName[d.name] = b;
      this.index[d.name] = i;
      this.restWorld[d.name] = d.pos;
      this.restLocal[d.name] = b.position.clone();
    });
    this.root = this.bones[0];
    this.skeleton = new THREE.Skeleton(this.bones);
  }

  get(name) { return this.byName[name]; }

  resetPose() {
    for (const b of this.bones) {
      b.rotation.set(0, 0, 0);
      b.position.copy(this.restLocal[b.name]);
    }
  }

  /** Hängt ein starres Objekt an einen Knochen (Position in Weltkoordinaten der Ruhehaltung). */
  attach(boneName, obj, worldPos) {
    const w = this.restWorld[boneName];
    obj.position.set(worldPos[0] - w[0], worldPos[1] - w[1], worldPos[2] - w[2]);
    this.byName[boneName].add(obj);
    return obj;
  }
}

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function normWeights(w) {
  const arr = Object.entries(w).filter(([, v]) => v > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = arr.reduce((s, [, v]) => s + v, 0) || 1;
  return arr.map(([k, v]) => [k, v / sum]);
}

function mixWeights(a, b, t) {
  const out = {};
  for (const [k, v] of Object.entries(a)) out[k] = (out[k] ?? 0) + v * (1 - t);
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + v * t;
  return out;
}

const asWeights = (pt) => pt.w ?? { [pt.bone]: 1 };

/**
 * Baut die Geometrie aller Röhren.
 * tube = { id, radial, steps, ref:[x,y,z], cap:[start,end], points:[{p, r:[rx,ry], bone|w, top, bottom, off:[n,b]}] }
 * Zusätzliche Attribute: part (Röhren-ID), along (0..1 entlang der Röhre), ang (Winkel im Querschnitt).
 */
export function buildTubes(rig, tubes) {
  const pos = [], nor = [], uv = [], si = [], sw = [], part = [], along = [], ang = [];
  const idx = [];
  for (const tube of tubes) {
    const radial = tube.radial ?? 16;
    const steps = tube.steps ?? 4;
    const P = tube.points;
    const ref = v3(tube.ref ?? [1, 0, 0]);
    // 1) Ringe erzeugen
    const rings = [];
    for (let i = 0; i < P.length - 1; i++) {
      const last = i === P.length - 2;
      for (let s = 0; s <= (last ? steps : steps - 1); s++) {
        const t = s / steps;
        const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
        const p = [0, 1, 2].map((k) => catmull(a.p[k], b.p[k], c.p[k], d.p[k], t));
        const rx = Math.max(0.002, catmull(a.r[0], b.r[0], c.r[0], d.r[0], t));
        const ry = Math.max(0.002, catmull(a.r[1], b.r[1], c.r[1], d.r[1], t));
        const lerpOpt = (key, def) => (b[key] ?? def) * (1 - t) + (c[key] ?? def) * t;
        rings.push({
          p: v3(p), rx, ry,
          top: lerpOpt('top', 1), bottom: lerpOpt('bottom', 1),
          offN: (b.off?.[0] ?? 0) * (1 - t) + (c.off?.[0] ?? 0) * t,
          offB: (b.off?.[1] ?? 0) * (1 - t) + (c.off?.[1] ?? 0) * t,
          w: mixWeights(asWeights(b), asWeights(c), t),
        });
      }
    }
    // 2) Tangenten und Rahmen
    for (let i = 0; i < rings.length; i++) {
      const p0 = rings[Math.max(0, i - 1)].p, p1 = rings[Math.min(rings.length - 1, i + 1)].p;
      const T = p1.clone().sub(p0).normalize();
      const N = ref.clone().sub(T.clone().multiplyScalar(ref.dot(T))).normalize();
      const B = new THREE.Vector3().crossVectors(T, N);
      Object.assign(rings[i], { T, N, B });
    }
    // 3) Kappen (Halbkugeln) an den Enden
    const [capStart, capEnd] = tube.cap ?? [true, true];
    const capRings = (ring, dir, count = 4) => {
      const out = [];
      const len = Math.min(ring.rx, ring.ry) * (tube.capLen ?? 0.9);
      for (let k = 1; k <= count; k++) {
        const th = (k / count) * (Math.PI / 2);
        const sc = Math.max(Math.cos(th), 0.001);
        out.push({
          ...ring,
          p: ring.p.clone().addScaledVector(ring.T, dir * Math.sin(th) * len),
          rx: ring.rx * sc, ry: ring.ry * sc,
          capNormal: dir * Math.sin(th),
        });
      }
      return out;
    };
    let all = rings;
    if (capStart) all = [...capRings(rings[0], -1).reverse(), ...all];
    if (capEnd) all = [...all, ...capRings(rings[rings.length - 1], 1)];
    // Länge für UV
    let total = 0;
    const acc = [0];
    for (let i = 1; i < all.length; i++) {
      total += all[i].p.distanceTo(all[i - 1].p);
      acc.push(total);
    }
    // 4) Vertices
    const base = pos.length / 3;
    const tmp = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < all.length; i++) {
      const R = all[i];
      const ws = normWeights(R.w);
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const shape = sa > 0 ? 1 + (R.top - 1) * sa : 1 + (R.bottom - 1) * -sa;
        const rx = R.rx * shape;
        tmp.copy(R.p)
          .addScaledVector(R.N, ca * rx + R.offN)
          .addScaledVector(R.B, sa * R.ry + R.offB);
        pos.push(tmp.x, tmp.y, tmp.z);
        n.set(0, 0, 0).addScaledVector(R.N, ca / Math.max(rx, 1e-3)).addScaledVector(R.B, sa / Math.max(R.ry, 1e-3)).normalize();
        if (R.capNormal) {
          const c = R.capNormal;
          n.multiplyScalar(Math.sqrt(1 - c * c)).addScaledVector(R.T, c).normalize();
        }
        nor.push(n.x, n.y, n.z);
        uv.push(j / radial, acc[i]);
        for (let k = 0; k < 4; k++) {
          si.push(ws[k] ? rig.index[ws[k][0]] : 0);
          sw.push(ws[k] ? ws[k][1] : 0);
        }
        part.push(tube.id);
        along.push(total > 0 ? acc[i] / total : 0);
        ang.push(a);
      }
    }
    // 5) Dreiecke
    for (let i = 0; i < all.length - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const a = base + i * (radial + 1) + j;
        const b = a + radial + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  g.setAttribute('ang', new THREE.Float32BufferAttribute(ang, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  fixWinding(pos, nor, idx);
  g.setIndex(idx);
  return g;
}

/**
 * Dreht Dreiecke um, deren Umlaufsinn nicht zu den Vertex-Normalen passt
 * (sonst sieht man durch die Vorderseite auf die Innenseite).
 */
export function fixWinding(pos, nor, idx) {
  let flipped = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const nx = nor[a] + nor[b] + nor[c], ny = nor[a + 1] + nor[b + 1] + nor[c + 1], nz = nor[a + 2] + nor[b + 2] + nor[c + 2];
    if (fx * nx + fy * ny + fz * nz < 0) {
      const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp;
      flipped++;
    }
  }
  return flipped;
}

/**
 * Haarsträhnen als schmale Bänder (für Mähne, Schweif, Pferdeschwanz).
 * strands: [{pts:[[x,y,z]...], width, side:[x,y,z] (Richtung der Breite), w:[weights pro Punkt]}]
 */
export function buildStrands(rig, strands) {
  const pos = [], nor = [], uv = [], si = [], sw = [], idx = [];
  for (const s of strands) {
    const base = pos.length / 3;
    const side = v3(s.side ?? [1, 0, 0]).normalize();
    const n = s.pts.length;
    for (let i = 0; i < n; i++) {
      const p = v3(s.pts[i]);
      const nxt = v3(s.pts[Math.min(n - 1, i + 1)]), prv = v3(s.pts[Math.max(0, i - 1)]);
      const T = nxt.sub(prv).normalize();
      const N = new THREE.Vector3().crossVectors(T, side).normalize();
      const w = s.width * (1 - (i / (n - 1)) * (s.taper ?? 0.6));
      for (const k of [-1, 1]) {
        const q = p.clone().addScaledVector(side, (k * w) / 2);
        pos.push(q.x, q.y, q.z);
        nor.push(N.x, N.y, N.z);
        uv.push(k < 0 ? s.u0 ?? 0 : s.u1 ?? 1, i / (n - 1));
        const ws = normWeights(s.w[i]);
        for (let m = 0; m < 4; m++) {
          si.push(ws[m] ? rig.index[ws[m][0]] : 0);
          sw.push(ws[m] ? ws[m][1] : 0);
        }
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  return g;
}

/** Erstellt SkinnedMeshes, die sich ein Skelett teilen. Muss in Ruhehaltung passieren. */
export function bindMeshes(rig, meshes) {
  const [main] = meshes;
  main.add(rig.root);
  main.updateMatrixWorld(true);
  rig.skeleton.calculateInverses();
  for (const m of meshes) {
    m.frustumCulled = false;
    m.bind(rig.skeleton, main.matrixWorld);
  }
}

/** Gewichte entlang einer Knochenkette interpolieren (t = 0..1 über die Kette). */
export function chainWeights(chain, t) {
  const f = Math.min(chain.length - 1 - 1e-6, Math.max(0, t * (chain.length - 1)));
  const i = Math.floor(f), k = f - i;
  return { [chain[i]]: 1 - k, [chain[Math.min(chain.length - 1, i + 1)]]: k };
}
