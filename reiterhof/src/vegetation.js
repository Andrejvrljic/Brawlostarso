// Gras (instanziert, wiegt sich im Wind), Wiesenblumen, Bäume und Büsche.
import * as THREE from '../vendor/three.bundle.js';
import { terrainHeight, freeForTree, BUILDINGS, PADDOCK, ARENA, PATHS, inRect, WORLD_RADIUS } from './layout.js';
import { sampleSplat } from './world.js';
import * as TX from './textures.js';
import { rng, clamp } from './math.js';

const { mergeGeometries } = THREE.BufferGeometryUtils;

const windUniforms = { uTime: { value: 0 } };

function bladeClump() {
  // 5 Halme pro Büschel, jeder aus 3 Segmenten
  const pos = [], h = [], nor = [], idx = [];
  const r = rng(2);
  for (let b = 0; b < 7; b++) {
    const ang = r() * Math.PI;
    const ox = (r() - 0.5) * 0.22, oz = (r() - 0.5) * 0.22;
    const height = 0.2 + r() * 0.26, width = 0.012 + r() * 0.01;
    const lean = (r() - 0.5) * 0.18;
    const cx = Math.cos(ang), cz = Math.sin(ang);
    const base = pos.length / 3;
    const levels = [0, 0.35, 0.7];
    levels.forEach((t, i) => {
      const w = width * (1 - t * 0.6);
      const y = t * height, off = lean * t * t;
      for (const s of [-1, 1]) {
        pos.push(ox + cx * w * s + off, y, oz + cz * w * s + off * 0.5);
        h.push(t);
        nor.push(0, 1, 0);
      }
      if (i > 0) {
        const a = base + (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    pos.push(ox + lean, height, oz + lean * 0.5);
    h.push(1);
    nor.push(0, 1, 0);
    const a = base + 4;
    idx.push(a, a + 1, base + 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('bladeH', new THREE.Float32BufferAttribute(h, 1));
  g.setIndex(idx);
  return g;
}

function grassMaterial(fadeNear, fadeFar) {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime;
    sh.uniforms.uFade = { value: new THREE.Vector2(fadeNear, fadeFar) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float bladeH;\nvarying float vH;\nuniform float uTime;\nuniform vec2 uFade;')
      .replace('#include <begin_vertex>', `
vec3 transformed = vec3(position);
vH = bladeH;
vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
vec3 wp = (modelMatrix * vec4(ip, 1.0)).xyz;
float dist = distance(wp.xz, cameraPosition.xz);
float fade = 1.0 - smoothstep(uFade.x, uFade.y, dist);
float wind = sin(uTime * 1.7 + wp.x * 0.23 + wp.z * 0.11) * 0.6 + sin(uTime * 3.1 + wp.x * 0.8 - wp.z * 0.5) * 0.22;
transformed.y *= fade;
transformed.xz += vec2(wind * 0.16, wind * 0.06) * bladeH * bladeH;
`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.32, 1.05, vH);');
  };
  return mat;
}

function leafMaterial(map) {
  const mat = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `
vec3 transformed = vec3(position);
vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
float sway = sin(uTime * 1.3 + ip.x * 0.3 + position.y * 0.6) * 0.06 + sin(uTime * 3.7 + position.x * 2.0) * 0.02;
transformed.x += sway * max(position.y - 2.0, 0.0) * 0.18;
transformed.z += sway * max(position.y - 2.0, 0.0) * 0.1;
`);
  };
  return mat;
}

/** Ein Baum als zwei Geometrien: Stamm/Äste und Blätterkarten. */
function makeTree(seed, kind) {
  const r = rng(seed);
  const wood = [], leaves = [];
  const cfg = {
    linde: { h: 7.5, r0: 0.38, branches: 7, crown: [4.2, 4.6], cards: 150, card: 1.9 },
    eiche: { h: 6.5, r0: 0.45, branches: 6, crown: [5, 3.8], cards: 140, card: 2.0 },
    birke: { h: 9, r0: 0.2, branches: 5, crown: [2.4, 4.5], cards: 90, card: 1.5 },
    busch: { h: 0.4, r0: 0.06, branches: 0, crown: [1.4, 0.9], cards: 26, card: 1.3 },
  }[kind];
  const trunkTop = new THREE.Vector3((r() - 0.5) * 0.6, cfg.h, (r() - 0.5) * 0.6);
  // Stamm aus mehreren Stücken mit leichtem Knick
  const segs = 4;
  let prev = new THREE.Vector3(0, -0.3, 0);
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const p = new THREE.Vector3(trunkTop.x * t + (r() - 0.5) * 0.2, cfg.h * t, trunkTop.z * t + (r() - 0.5) * 0.2);
    const rr0 = cfg.r0 * (1 - (t - 1 / segs) * 0.65), rr1 = cfg.r0 * (1 - t * 0.65);
    wood.push(cylBetween(prev, p, rr0, rr1));
    prev = p;
  }
  const tips = [trunkTop.clone()];
  for (let b = 0; b < cfg.branches; b++) {
    const t = 0.45 + r() * 0.5;
    const start = new THREE.Vector3(trunkTop.x * t, cfg.h * t, trunkTop.z * t);
    const a = (b / cfg.branches) * Math.PI * 2 + r() * 0.6;
    const len = cfg.crown[0] * (0.45 + r() * 0.35);
    const end = start.clone().add(new THREE.Vector3(Math.cos(a) * len, len * (0.5 + r() * 0.5), Math.sin(a) * len));
    wood.push(cylBetween(start, end, cfg.r0 * 0.35, cfg.r0 * 0.1));
    tips.push(end);
  }
  // Blätterkarten
  const center = new THREE.Vector3(trunkTop.x, kind === 'busch' ? 0.75 : cfg.h + cfg.crown[1] * 0.15, trunkTop.z);
  const card = new THREE.PlaneGeometry(cfg.card, cfg.card);
  for (let i = 0; i < cfg.cards; i++) {
    let p;
    if (i < tips.length * 6 && kind !== 'busch') {
      p = tips[i % tips.length].clone().add(new THREE.Vector3((r() - 0.5) * 2, (r() - 0.3) * 1.6, (r() - 0.5) * 2));
    } else {
      const u = r() * Math.PI * 2, v = Math.acos(2 * r() - 1), rad = Math.cbrt(r());
      p = new THREE.Vector3(
        Math.sin(v) * Math.cos(u) * cfg.crown[0] * rad,
        Math.cos(v) * cfg.crown[1] * rad,
        Math.sin(v) * Math.sin(u) * cfg.crown[0] * rad,
      ).add(center);
    }
    const g = card.clone();
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r() * Math.PI, r() * Math.PI, r() * Math.PI)));
    g.translate(p.x, p.y, p.z);
    // Normalen nach außen (weiche, runde Krone)
    const n = g.attributes.normal, pp = g.attributes.position;
    for (let k = 0; k < n.count; k++) {
      const d = new THREE.Vector3(pp.getX(k) - center.x, (pp.getY(k) - center.y) * 0.8 + 1.2, pp.getZ(k) - center.z).normalize();
      n.setXYZ(k, d.x, d.y, d.z);
    }
    leaves.push(g);
  }
  return {
    wood: wood.length ? mergeGeometries(wood) : null,
    leaves: mergeGeometries(leaves),
  };
}

function cylBetween(a, b, r0, r1) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, len, 8, 1, false);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(a, q, new THREE.Vector3(1, 1, 1)));
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * len * 0.8);
  return g;
}

export class Vegetation {
  constructor(world, quality, colliders) {
    this.world = world;
    this.group = new THREE.Group();
    world.scene.add(this.group);
    this.chunks = [];
    this.buildGrass(quality.grass);
    this.buildTrees(quality.trees, colliders);
  }

  buildGrass(density) {
    const world = this.world;
    const clump = bladeClump();
    const far = 26 + density * 30;
    const mat = grassMaterial(far * 0.6, far);
    this.grassFar = far;
    const flowerGeo = new THREE.IcosahedronGeometry(0.03, 0);
    const flowerMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    const C = 16;
    const r = rng(99);
    const color = new THREE.Color();
    const flowerCols = [0xf4f2ea, 0xf6d23a, 0xb28be0, 0xf2f0f6, 0xe85a8a];
    for (let cx = -112; cx < 120; cx += C) {
      for (let cz = -96; cz < 136; cz += C) {
        const mid = { x: cx + C / 2, z: cz + C / 2 };
        if (Math.hypot(mid.x - 4, mid.z - 10) > 120) continue;
        const n = Math.floor(C * C * 4.5 * density);
        const mats = [], cols = [], flowers = [];
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
        for (let i = 0; i < n; i++) {
          const x = cx + r() * C, z = cz + r() * C;
          const sp = sampleSplat(world.splat, x, z);
          if (sp.sand > 0.15 || sp.dirt > 0.55 + r() * 0.3) continue;
          let blocked = false;
          for (const b of Object.values(BUILDINGS)) {
            if (Math.abs(x - b.x) < b.w / 2 + 0.3 && Math.abs(z - b.z) < b.d / 2 + 0.3) { blocked = true; break; }
          }
          if (blocked) continue;
          const inPad = inRect(x, z, PADDOCK);
          let hScale = inPad ? 0.55 + r() * 0.3 : 0.85 + r() * 0.55;
          hScale *= 1 - sp.dirt * 0.8;
          p.set(x, terrainHeight(x, z), z);
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2);
          s.set(1 + r() * 0.4, hScale, 1 + r() * 0.4);
          mats.push(m.compose(p, q, s).clone());
          // dunkleres, saftiges Grün bis trockenes Gelbgrün
          const dry = r() < 0.12 ? 0.5 : r() * 0.25;
          const k = 0.8 + r() * 0.35;
          color.setRGB((0.3 + dry * 0.32) * k, (0.46 + dry * 0.05) * k, (0.14 + dry * 0.02) * k, THREE.SRGBColorSpace);
          cols.push(color.clone());
          if (!inPad && r() < 0.012) {
            flowers.push({ p: new THREE.Vector3(x, p.y + 0.32 * hScale + 0.05, z), c: flowerCols[Math.floor(r() * flowerCols.length)] });
          }
        }
        if (!mats.length) continue;
        const im = new THREE.InstancedMesh(clump, mat, mats.length);
        mats.forEach((mm, i) => { im.setMatrixAt(i, mm); im.setColorAt(i, cols[i]); });
        im.receiveShadow = true;
        im.castShadow = false;
        im.computeBoundingSphere();
        this.group.add(im);
        const chunk = { mesh: im, x: mid.x, z: mid.z, flowers: null };
        if (flowers.length) {
          const fm = new THREE.InstancedMesh(flowerGeo, flowerMat, flowers.length);
          flowers.forEach((f, i) => {
            fm.setMatrixAt(i, new THREE.Matrix4().makeTranslation(f.p.x, f.p.y, f.p.z));
            fm.setColorAt(i, color.set(f.c));
          });
          fm.computeBoundingSphere();
          this.group.add(fm);
          chunk.flowers = fm;
        }
        this.chunks.push(chunk);
      }
    }
  }

  buildTrees(density, colliders) {
    const r = rng(1234);
    const barkT = TX.barkTextures();
    const barkMat = new THREE.MeshStandardMaterial({ map: barkT.map, normalMap: barkT.normalMap, roughness: 0.95 });
    const birchMat = new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.7, map: barkT.map });
    const leafMats = [leafMaterial(TX.leafTexture(0)), leafMaterial(TX.leafTexture(0.5)), leafMaterial(TX.leafTexture(0.2))];
    const variants = {
      linde: [makeTree(1, 'linde'), makeTree(2, 'linde'), makeTree(3, 'linde')],
      eiche: [makeTree(11, 'eiche'), makeTree(12, 'eiche')],
      birke: [makeTree(21, 'birke'), makeTree(22, 'birke')],
      busch: [makeTree(31, 'busch'), makeTree(32, 'busch')],
    };
    const placements = { linde: [], eiche: [], birke: [], busch: [] };
    const add = (kind, x, z, scale = 1) => {
      placements[kind].push({ x, z, y: terrainHeight(x, z), s: scale * (0.8 + r() * 0.4), rot: r() * Math.PI * 2, v: Math.floor(r() * variants[kind].length) });
      if (kind !== 'busch' && Math.hypot(x, z) < WORLD_RADIUS + 5) colliders.circles.push({ x, z, r: 0.45 * scale });
    };
    // Lindenallee entlang des Weges ins Gelände
    const allee = PATHS[2].pts;
    for (let i = 0; i < allee.length - 1; i++) {
      const [ax, az] = allee[i], [bx, bz] = allee[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let d = 6; d < len; d += 11) {
        const x = ax + ((bx - ax) * d) / len, z = az + ((bz - az) * d) / len;
        for (const s of [-1, 1]) {
          const tx = x + nx * s * 5, tz = z + nz * s * 5;
          if (!inRect(tx, tz, PADDOCK, -3) && !inRect(tx, tz, ARENA, -3)) add('linde', tx, tz, 1.05);
        }
      }
    }
    // Hofbäume hinter den Gebäuden
    for (const [x, z, k] of [[-44, -30, 'linde'], [-12, -36, 'eiche'], [14, -38, 'linde'], [40, -34, 'eiche'], [-58, -14, 'birke'], [-62, -22, 'birke'], [46, -14, 'birke']]) add(k, x, z, 1.1);
    // Büsche an den Zäunen und Gebäuden
    for (let i = 0; i < 40 * density; i++) {
      const side = r();
      let x, z;
      if (side < 0.35) { x = PADDOCK.x0 - 2.5 - r() * 2; z = PADDOCK.z0 + r() * (PADDOCK.z1 - PADDOCK.z0); }
      else if (side < 0.6) { x = ARENA.x0 + r() * (ARENA.x1 - ARENA.x0); z = ARENA.z1 + 2.5 + r() * 2; }
      else { x = -40 + r() * 90; z = -32 - r() * 8; }
      add('busch', x, z, 0.9 + r() * 0.6);
    }
    // Waldstücke und einzelne Bäume in der Landschaft
    const n = Math.floor(620 * density);
    let tries = 0;
    while (tries++ < n * 6 && placements.linde.length + placements.eiche.length + placements.birke.length < n) {
      const a = r() * Math.PI * 2;
      const rad = 60 + Math.pow(r(), 0.7) * 300;
      const x = Math.cos(a) * rad + 4, z = Math.sin(a) * rad + 8;
      if (!freeForTree(x, z, 5)) continue;
      // Wälder in Gruppen: Rauschen entscheidet, wo dichter Wald steht
      const forest = Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.017 - 0.4) + Math.sin((x + z) * 0.009);
      const keep = rad > 140 ? forest > 0.35 || r() < 0.08 : r() < 0.18;
      if (!keep) continue;
      const kind = r() < 0.2 ? 'birke' : r() < 0.55 ? 'eiche' : 'linde';
      add(kind, x, z, rad > 200 ? 1.2 : 1);
    }
    // Instanzen erzeugen
    const color = new THREE.Color();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (const [kind, list] of Object.entries(placements)) {
      variants[kind].forEach((v, vi) => {
        const items = list.filter((it) => it.v === vi);
        if (!items.length) return;
        const leafMat = leafMats[kind === 'birke' ? 1 : kind === 'eiche' ? 2 : vi % 2];
        const lm = new THREE.InstancedMesh(v.leaves, leafMat, items.length);
        const wm = v.wood ? new THREE.InstancedMesh(v.wood, kind === 'birke' ? birchMat : barkMat, items.length) : null;
        items.forEach((it, i) => {
          p.set(it.x, it.y, it.z);
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.rot);
          s.setScalar(it.s);
          m.compose(p, q, s);
          lm.setMatrixAt(i, m);
          color.setHSL(0.22 + (r() - 0.5) * 0.06, 0.35 + r() * 0.25, 0.62 + r() * 0.14, THREE.SRGBColorSpace);
          lm.setColorAt(i, color);
          if (wm) wm.setMatrixAt(i, m);
        });
        for (const im of [lm, wm]) {
          if (!im) continue;
          im.castShadow = true;
          im.receiveShadow = true;
          im.computeBoundingSphere();
          this.group.add(im);
        }
      });
    }
  }

  update(dt, camPos) {
    windUniforms.uTime.value += dt;
    const far = this.grassFar + 14;
    for (const c of this.chunks) {
      const vis = Math.hypot(c.x - camPos.x, c.z - camPos.z) < far;
      c.mesh.visible = vis;
      if (c.flowers) c.flowers.visible = vis;
    }
  }
}

export { clamp };
