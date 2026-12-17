// Das Pferd: Skelett, Körper aus Röhren, Mähne/Schweif aus Haarsträhnen,
// Sattelzeug und prozedurale Animation der Gangarten (Schritt, Trab, Galopp …).
import * as THREE from '../vendor/three.bundle.js';
import { Rig, buildStrands, bindMeshes, chainWeights, fixWinding } from './skin.js';
import { buildHorseBody, horseSDF, PART } from './horsebody.js';
import { GAITS, gaitById, coatById, markingById } from './sim.js';
import { clamp, lerp, smoothstep, noise2, rng } from './math.js';

const L = 1, R = -1; // Pferd schaut nach +z, seine linke Seite ist +x
const LEGS = [
  { key: 'LF', s: L, front: true }, { key: 'RF', s: R, front: true },
  { key: 'LH', s: L, front: false }, { key: 'RH', s: R, front: false },
];

function boneDefs() {
  const d = [
    { name: 'body', pos: [0, 1.22, -0.05] },
    { name: 'hips', parent: 'body', pos: [0, 1.3, -0.62] },
    { name: 'chest', parent: 'body', pos: [0, 1.3, 0.42] },
    { name: 'neck1', parent: 'chest', pos: [0, 1.42, 0.66] },
    { name: 'neck2', parent: 'neck1', pos: [0, 1.72, 0.9] },
    { name: 'head', parent: 'neck2', pos: [0, 1.99, 1.07] },
    { name: 'tail1', parent: 'hips', pos: [0, 1.43, -1.02] },
    { name: 'tail2', parent: 'tail1', pos: [0, 1.25, -1.13] },
    { name: 'tail3', parent: 'tail2', pos: [0, 0.98, -1.18] },
  ];
  for (const { key, s, front } of LEGS) {
    const x = s * (front ? 0.19 : 0.2);
    if (front) {
      d.push({ name: key + '1', parent: 'chest', pos: [x, 1.12, 0.5] });
      d.push({ name: key + '2', parent: key + '1', pos: [x * 1.04, 0.9, 0.38] });
      d.push({ name: key + '3', parent: key + '2', pos: [x, 0.5, 0.4] });
      d.push({ name: key + '4', parent: key + '3', pos: [x, 0.17, 0.415] });
    } else {
      d.push({ name: key + '1', parent: 'hips', pos: [x, 1.2, -0.7] });
      d.push({ name: key + '2', parent: key + '1', pos: [x * 1.08, 0.87, -0.5] });
      d.push({ name: key + '3', parent: key + '2', pos: [x, 0.54, -0.82] });
      d.push({ name: key + '4', parent: key + '3', pos: [x, 0.17, -0.785] });
    }
  }
  return d;
}

/** Läuft von p in Richtung dir, bis die Oberfläche erreicht ist. */
function toSurface(model, p, dir, max = 0.5) {
  let t = 0;
  for (; t < max; t += 0.004) {
    if (horseSDF(model, p[0] + dir[0] * t, p[1] + dir[1] * t, p[2] + dir[2] * t) > 0) break;
  }
  return [p[0] + dir[0] * t, p[1] + dir[1] * t, p[2] + dir[2] * t];
}

function strandDefs(model, seed = 3) {
  const r = rng(seed);
  const strands = [];
  // Mähne: entlang des Mähnenkamms, fällt nach rechts (-x)
  const crest = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const c = [0, 2.02 - t * 0.56, 1.06 - t * 0.58];
    crest.push(toSurface(model, c, [0, 0.72, -0.69]));
  }
  const chain = ['head', 'neck2', 'neck1', 'chest'];
  const N = 46;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const f = t * (crest.length - 1), a = Math.floor(Math.min(f, crest.length - 2)), k = f - a;
    const c = crest[a].map((v, m) => v + (crest[a + 1][m] - v) * k);
    const len = 0.2 + Math.sin(t * Math.PI) * 0.12 + r() * 0.06;
    const side = -1;
    const pts = [];
    for (let s = 0; s <= 4; s++) {
      const u = s / 4;
      pts.push([
        c[0] + side * (0.02 + u * 0.11 + u * u * 0.02) + (r() - 0.5) * 0.01,
        c[1] + 0.01 - u * len,
        c[2] - u * 0.03 + (r() - 0.5) * 0.02,
      ]);
    }
    const w = chainWeights(chain, t * 0.95);
    strands.push({ pts, width: 0.075, side: [0, 0.35, 1], w: pts.map(() => w), taper: 0.3 });
  }
  // Stirnschopf: schmale Strähnen, die von zwischen den Ohren flach über die Stirn fallen
  const poll = [0, 2.03, 1.08], muzzle = [0, 1.55, 1.47], fore = [0, 0.63, 0.78];
  for (let i = 0; i < 9; i++) {
    const x = (i / 8 - 0.5) * 0.06 + (r() - 0.5) * 0.008;
    const len = 0.2 + r() * 0.08;
    const pts = [0, 0.33, 0.66, 1].map((u) => {
      const c = poll.map((v, m) => v + (muzzle[m] - v) * (0.02 + u * len));
      c[0] = x * (1 + u * 0.4);
      const q = toSurface(model, c, fore);
      return [q[0], q[1] + fore[1] * 0.007, q[2] + fore[2] * 0.007];
    });
    strands.push({ pts, width: 0.022, side: [1, 0, 0], w: pts.map(() => ({ head: 1 })), taper: 0.6 });
  }
  // Schweif
  const tailChain = ['tail1', 'tail2', 'tail3'];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const start = 0.15 + r() * 0.65; // wo an der Rübe die Strähne beginnt
    const sx = Math.cos(a) * 0.04, sz = Math.sin(a) * 0.03;
    const len = 0.55 + r() * 0.25;
    const pts = [];
    for (let s = 0; s <= 6; s++) {
      const u = s / 6;
      const y = 1.4 - start * 0.25 - u * len;
      pts.push([
        sx * (1 + u * 2.2) + (r() - 0.5) * 0.02,
        y,
        -1.02 - start * 0.12 - Math.min(1, u * 2.5) * 0.08 + sz * (1 + u),
      ]);
    }
    const w = pts.map((p) => chainWeights(tailChain, clamp((1.42 - p[1]) / 0.75, 0, 1)));
    strands.push({ pts, width: 0.07, side: [Math.cos(a + 1.57), 0, Math.sin(a + 1.57) * 0.5], w, taper: 0.4 });
  }
  return strands;
}

function hexColor(h) { return new THREE.Color(h); }

export class HorseModel {
  constructor(tex) {
    this.group = new THREE.Group();
    this.rig = new Rig(boneDefs());
    const hb = buildHorseBody(0.017);
    this.model = hb.model;
    const geo = new THREE.BufferGeometry();
    const n = hb.pos.length / 3;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      hb.skinBones[i].forEach((b, k) => { si[i * 4 + k] = this.rig.index[b]; sw[i * 4 + k] = hb.skinW[i][k]; });
      uv[i * 2] = (hb.pos[i * 3 + 2] + hb.pos[i * 3]) * 2.5;
      uv[i * 2 + 1] = hb.pos[i * 3 + 1] * 2.5;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(hb.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(hb.nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geo.setAttribute('part', new THREE.BufferAttribute(hb.part, 1));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    fixWinding(hb.pos, hb.nor, hb.idx);
    geo.setIndex(hb.idx);
    this.bodyGeo = geo;
    const coatNormal = tex.coatNormal;
    coatNormal.repeat.set(1, 1);
    this.bodyMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.72, metalness: 0, envMapIntensity: 0.45, specularIntensity: 0.45,
      sheen: 0.2, sheenRoughness: 0.7, sheenColor: new THREE.Color(0.3, 0.2, 0.12),
      normalMap: coatNormal, normalScale: new THREE.Vector2(0.25, 0.25),
    });
    this.body = new THREE.SkinnedMesh(geo, this.bodyMat);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.hairMat = new THREE.MeshStandardMaterial({
      map: tex.hair, alphaTest: 0.32, side: THREE.DoubleSide, roughness: 0.55, color: 0x222222,
    });
    this.hair = new THREE.SkinnedMesh(buildStrands(this.rig, strandDefs(this.model)), this.hairMat);
    this.hair.castShadow = true;
    this.group.add(this.body, this.hair);
    bindMeshes(this.rig, [this.body, this.hair]);
    this.addFace();
    this.addTack();
    this.reins = null;

    this.phase = 0;
    this.gaitA = GAITS[0];
    this.gaitB = GAITS[0];
    this.blend = 1;
    this.idleT = 0;
    this.headDown = 0; // 0 = normal, 1 = grasen
    this.earTwitch = [0, 0];
    this.tailSwish = 0;
    this.tailSwishT = 0;
    this.time = 0;
    this.lastPhase = {};
    this.onFootfall = null;
    this.blink = 0;
  }

  addFace() {
    const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x120c08, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 });
    const earMat = this.bodyMat;
    this.ears = [];
    for (const s of [L, R]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 16, 12), eyeMat);
      eye.scale.set(0.7, 1, 1.15);
      const es = toSurface(this.model, [0, 1.975, 1.195], [s, 0, 0]);
      this.rig.attach('head', eye, [es[0] - s * 0.011, es[1], es[2]]);
      // Ohr: abgeflachter Kegel mit Vertex-Farbe aus dem Fell
      const eg = new THREE.ConeGeometry(0.036, 0.14, 10, 3, true);
      eg.translate(0, 0.08, 0);
      eg.scale(1, 1, 0.55);
      const cols = new Float32Array(eg.attributes.position.count * 3);
      eg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const ear = new THREE.Mesh(eg, earMat);
      const pivot = new THREE.Group();
      pivot.add(ear);
      ear.rotation.set(-0.25, 0, -s * 0.28);
      const eb = toSurface(this.model, [s * 0.055, 2.0, 1.07], [0, 1, 0]);
      this.rig.attach('head', pivot, [eb[0], eb[1] - 0.015, eb[2]]);
      ear.castShadow = true;
      this.ears.push(pivot);
    }
    this.earGeos = this.ears.map((p) => p.children[0].geometry);
  }

  addTack() {
    const leather = new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.45, metalness: 0.05 });
    const darkLeather = new THREE.MeshStandardMaterial({ color: 0x1e130c, roughness: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, roughness: 0.25, metalness: 1 });
    this.padMat = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.85 });
    const tack = new THREE.Group();
    // Schabracke: gebogene Platte über dem Rücken
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.62, 28, 1, true, -1.05, 2.1), this.padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.scale.set(0.86, 1, 1);
    pad.position.set(0, 1.19 - 1.22, 0.16 + 0.05);
    pad.material.side = THREE.DoubleSide;
    tack.add(pad);
    // Sattel
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.405, 0.405, 0.48, 24, 1, true, -0.7, 1.4), leather);
    seat.rotation.x = -Math.PI / 2;
    seat.scale.set(0.86, 1, 1);
    seat.position.set(0, 1.2 - 1.22, 0.21 + 0.05);
    seat.material.side = THREE.DoubleSide;
    tack.add(seat);
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), leather);
    pommel.scale.set(1.1, 0.55, 0.6);
    pommel.position.set(0, 1.585 - 1.22, 0.44 + 0.05);
    tack.add(pommel);
    const cantle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), leather);
    cantle.scale.set(1.15, 0.55, 0.5);
    cantle.position.set(0, 1.575 - 1.22, 0.0 + 0.05);
    tack.add(cantle);
    // Sattelblätter
    for (const s of [L, R]) {
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.3, 0.26), leather);
      flap.position.set(s * 0.315, 1.33 - 1.22, 0.3 + 0.05);
      flap.rotation.z = s * 0.38;
      flap.rotation.x = -0.15;
      tack.add(flap);
      // Steigbügelriemen + Bügel
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.52, 0.03), darkLeather);
      strap.position.set(s * 0.34, 1.22 - 1.22, 0.3 + 0.05);
      strap.rotation.z = s * 0.12;
      tack.add(strap);
      const stirrup = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 6, 16), metal);
      stirrup.position.set(s * 0.37, 0.93 - 1.22, 0.3 + 0.05);
      stirrup.rotation.y = Math.PI / 2;
      tack.add(stirrup);
    }
    // Sattelgurt
    const girth = new THREE.Mesh(new THREE.CylinderGeometry(0.395, 0.395, 0.07, 30, 1, true), darkLeather);
    girth.rotation.x = Math.PI / 2;
    girth.scale.set(0.86, 1, 1);
    girth.position.set(0, 1.17 - 1.22, 0.38 + 0.05);
    girth.material.side = THREE.DoubleSide;
    tack.add(girth);
    tack.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    this.rig.attach('body', tack, [0, 1.22, -0.05]);
    this.tack = tack;

    // Trense am Kopf
    const bridle = new THREE.Group();
    const band = (r, y, z, rx, sx = 1) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.009, 6, 24), darkLeather);
      m.position.set(0, y, z);
      m.rotation.x = rx;
      m.scale.x = sx;
      bridle.add(m);
    };
    band(0.088, 1.66 - 1.99, 1.4 - 1.07, 0.7, 0.95); // Nasenriemen
    band(0.11, 1.96 - 1.99, 1.08 - 1.07, 0.45, 0.95); // Kehlriemen/Genick
    for (const s of [L, R]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.5, 0.02), darkLeather);
      cheek.position.set(s * 0.1, 1.79 - 1.99, 1.26 - 1.07);
      cheek.rotation.x = -0.72;
      bridle.add(cheek);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.005, 6, 12), metal);
      ring.position.set(s * 0.07, 1.585 - 1.99, 1.44 - 1.07);
      ring.rotation.y = Math.PI / 2;
      bridle.add(ring);
    }
    const brow = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.008, 6, 20, Math.PI), darkLeather);
    brow.position.set(0, 2.05 - 1.99, 1.12 - 1.07);
    brow.rotation.x = -0.9;
    bridle.add(brow);
    this.rig.attach('head', bridle, [0, 1.99, 1.07]);
    this.bridle = bridle;
    // Bit-Positionen für die Zügel
    this.bitL = new THREE.Object3D();
    this.bitR = new THREE.Object3D();
    this.rig.attach('head', this.bitL, [0.07, 1.585, 1.44]);
    this.rig.attach('head', this.bitR, [-0.07, 1.585, 1.44]);
    // Sitzpunkt für die Reiterin
    this.seat = new THREE.Object3D();
    this.rig.attach('body', this.seat, [0, 1.6, 0.2]);
    // Zügel: zwei dünne Zylinder, werden jedes Frame ausgerichtet
    const reinGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 5, 1, true);
    reinGeo.translate(0, 0.5, 0);
    reinGeo.rotateX(Math.PI / 2);
    this.reinMeshes = [new THREE.Mesh(reinGeo, darkLeather), new THREE.Mesh(reinGeo, darkLeather)];
    for (const m of this.reinMeshes) {
      m.frustumCulled = false;
      m.visible = false;
    }
    this.setSaddled(false);
  }

  /** Zügel in die Szene hängen (nicht ans Pferd, weil sie zwei Punkte verbinden). */
  addReinsTo(scene) { for (const m of this.reinMeshes) scene.add(m); }

  updateReins(handL, handR) {
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    [[this.bitL, handL], [this.bitR, handR]].forEach(([bit, hand], i) => {
      const m = this.reinMeshes[i];
      if (!hand || !this.tack.visible) { m.visible = false; return; }
      bit.getWorldPosition(a);
      b.copy(hand);
      m.visible = true;
      m.position.copy(a);
      m.lookAt(b);
      m.scale.set(1, 1, a.distanceTo(b));
    });
  }

  setSaddled(on, padColor) {
    this.tack.visible = on;
    if (padColor) this.padMat.color.set(padColor);
  }

  /** Fellfarbe, Abzeichen und Schmutz (0..1) auf die Vertex-Farben schreiben. */
  setCoat(coatId, markingId, dirt = 0) {
    const coat = coatById(coatId), mk = markingById(markingId);
    const g = this.bodyGeo;
    const pos = g.attributes.position, col = g.attributes.color;
    const part = g.attributes.part.array, nor = g.attributes.normal;
    const body = hexColor(coat.body), mane = hexColor(coat.mane);
    const points = coat.points ? hexColor(coat.points) : null;
    const white = new THREE.Color(0.93, 0.92, 0.89);
    const hoof = new THREE.Color(0.17, 0.14, 0.12), hoofLight = new THREE.Color(0.45, 0.4, 0.32);
    const mud = new THREE.Color(0.24, 0.17, 0.1);
    const muzzleDark = new THREE.Color(0.12, 0.1, 0.09), muzzleGrey = new THREE.Color(0.25, 0.23, 0.22);
    const c = new THREE.Color();
    // Kopfachse: Genick -> Maul, "vorne" = Stirnseite
    const PX = 0, PY = 2.06, PZ = 1.04, AX = 0, AY = 1.53 - 2.06, AZ = 1.5 - 1.04;
    const AL2 = AY * AY + AZ * AZ;
    const legOf = { [PART.LF]: 0, [PART.RF]: 1, [PART.LH]: 2, [PART.RH]: 3 };
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const p = part[i];
      c.copy(body);
      // leichte Schattierung: Rücken dunkler, Bauch etwas heller, Fellwirbel
      const shade = 0.93 + noise2(x * 6 + 5, z * 6 + y * 3) * 0.12 + (y - 1.2) * 0.05;
      c.multiplyScalar(shade);
      const trunk = p === PART.body || p === PART.neck || (y > 0.85 && legOf[p] !== undefined);
      if (coat.dapple && trunk) {
        const d = 0.5 * (noise2(z * 13 + x * 7 + 3, y * 13 - x * 5) + noise2(z * 9 - x * 11, y * 9 + x * 6 + 7));
        if (d > 0.55) c.lerp(white, smoothstep(0.55, 0.7, d) * 0.55);
        if (p === PART.neck) c.lerp(white, 0.2);
      }
      if (coat.dapple && p === PART.head) c.lerp(white, 0.35);
      // Aalstrich entlang der Rückenlinie
      if (coat.stripe && (p === PART.body || p === PART.neck) && Math.abs(x) < 0.035 && nor.getY(i) > 0.75) {
        c.lerp(mane, 0.85 * smoothstep(0.035, 0.015, Math.abs(x)));
      }
      if (p === PART.tail) c.copy(mane);
      if (p === PART.head) {
        const s = ((y - PY) * AY + (z - PZ) * AZ) / AL2; // 0 = Genick, 1 = Maul
        // dunkles Maul (Nüstern, Lippen)
        const mz = Math.hypot(x, y - 1.56, z - 1.47);
        if (!coat.dapple) c.lerp(muzzleDark, smoothstep(0.13, 0.07, mz) * 0.8);
        else c.lerp(muzzleGrey, smoothstep(0.12, 0.06, mz));
        // Abzeichen: Vorderseite des Kopfes (Normale zeigt nach vorne-oben)
        const front = nor.getY(i) * 0.63 + nor.getZ(i) * 0.78;
        const ax = Math.abs(x);
        let wmark = 0;
        if (front > 0.3) {
          if (mk.blaze === 1) wmark = (s > 0.17 && s < 0.33 && ax < 0.03 + (0.33 - Math.abs(s - 0.25)) * 0.1) ? 1 : 0;
          if (mk.blaze === 2) wmark = (s > 0.12 && s < 0.88 && ax < 0.018 + s * 0.012) ? 1 : 0;
          if (mk.blaze === 3) wmark = (s > 0.1 && s < 0.97 && ax < 0.03 + s * 0.035) ? 1 : 0;
        }
        if (wmark) c.copy(white);
      }
      const leg = legOf[p];
      if (leg !== undefined || (p === PART.body && y < 0.6)) {
        const l = leg !== undefined ? leg : (x > 0 ? 0 : 1) + (z < 0 ? 2 : 0);
        if (points) c.lerp(points, smoothstep(0.62, 0.5, y));
        const sock = mk.socks[l];
        const top = sock >= 1.5 ? 0.43 : 0.25;
        if (sock > 0) c.lerp(white, smoothstep(top + 0.02, top - 0.01, y));
        if (y < 0.078) c.copy(sock > 0 ? hoofLight : hoof);
        else if (dirt > 0) c.lerp(mud, dirt * smoothstep(0.5, 0.12, y) * 0.85);
      }
      if (dirt > 0 && p === PART.body) c.lerp(mud, dirt * 0.45 * smoothstep(1.05, 0.8, y) + dirt * 0.12 * noise2(x * 8, z * 8));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    // Ohren in Fellfarbe (innen etwas dunkler)
    for (const eg of this.earGeos) {
      const ec = eg.attributes.color;
      for (let i = 0; i < ec.count; i++) {
        const t = eg.attributes.position.getY(i) / 0.14;
        c.copy(body).multiplyScalar(0.9 - t * 0.1);
        if (points) c.lerp(points, t * 0.6);
        if (coat.dapple) c.lerp(white, 0.3);
        ec.setXYZ(i, c.r, c.g, c.b);
      }
      ec.needsUpdate = true;
    }
    this.hairMat.color.copy(mane);
    this.bodyMat.sheenColor.copy(body).multiplyScalar(0.6);
    this.coatKey = `${coatId}|${markingId}|${dirt.toFixed(2)}`;
  }

  /**
   * Animation. st = {
   *   gait: Gangart-ID, speed: m/s, turn: rad/s, mode: 'move'|'graze'|'eat'|'drink'|'idle',
   *   jump: null | {t: 0..1}, lookAt: Winkel zum Spieler (optional) }
   */
  update(dt, st) {
    this.time += dt;
    const rig = this.rig;
    rig.resetPose();
    const target = gaitById(st.gait);
    if (target !== this.gaitB) {
      this.gaitA = this.blend < 0.5 ? this.gaitA : this.gaitB;
      this.gaitB = target;
      this.blend = 0;
    }
    this.blend = Math.min(1, this.blend + dt * 3);
    const gA = this.gaitA, gB = this.gaitB, w = smoothstep(0, 1, this.blend);
    // Frequenz passend zur tatsächlichen Geschwindigkeit (sonst rutschen die Hufe)
    const baseFreq = lerp(gA.freq, gB.freq, w);
    const baseSpeed = lerp(gA.speed, gB.speed, w);
    const ratio = baseSpeed > 0.1 ? clamp(st.speed / baseSpeed, 0.5, 1.35) : 0;
    const freq = baseFreq * (baseSpeed > 0.1 ? ratio : 0);
    this.phase = (this.phase + freq * dt) % 1;
    const moving = st.speed > 0.15 && gB.id !== 'halt';
    const moveW = this.moveW = lerp(this.moveW ?? 0, moving ? 1 : 0, 1 - Math.exp(-dt * 6));

    // Beine
    const amps = { walk: 0.36, trot: 0.44, canter: 0.5, gallop: 0.62, halt: 0 };
    for (const leg of LEGS) {
      const a = this.legPose(gA, leg, amps[gA.id]);
      const b = this.legPose(gB, leg, amps[gB.id]);
      for (let i = 0; i < 4; i++) {
        rig.get(leg.key + (i + 1)).rotation.x = lerp(a[i], b[i], w) * moveW;
      }
      // Hufschlag erkennen (für Geräusche)
      const p = (this.phase - (gB.phases[leg.key] ?? 0) + 1) % 1;
      const last = this.lastPhase[leg.key] ?? p;
      if (moving && p < last && this.onFootfall && st.speed > 0.3) this.onFootfall(leg.key, gB.id);
      this.lastPhase[leg.key] = p;
    }

    // Körperbewegung
    const body = rig.get('body');
    const ph = this.phase * Math.PI * 2;
    let bob = 0, pitch = 0, neckNod = 0;
    const bobFor = (g) => {
      if (g.id === 'walk') return [Math.cos(ph * 2) * g.bob, Math.sin(ph * 2) * 0.012, Math.sin(ph * 2) * 0.07];
      if (g.id === 'trot') return [-Math.abs(Math.cos(ph * 2)) * g.bob + g.bob * 0.5, 0, Math.sin(ph * 2) * 0.02];
      if (g.id === 'canter') return [Math.sin(ph) * g.bob, Math.sin(ph + 1.2) * 0.075, Math.sin(ph + 2.2) * 0.12];
      if (g.id === 'gallop') return [Math.sin(ph) * g.bob, Math.sin(ph + 1.2) * 0.06, Math.sin(ph + 2.2) * 0.1];
      return [0, 0, 0];
    };
    const ba = bobFor(gA), bb = bobFor(gB);
    bob = lerp(ba[0], bb[0], w) * moveW;
    pitch = lerp(ba[1], bb[1], w) * moveW;
    neckNod = lerp(ba[2], bb[2], w) * moveW;
    // Atmen
    const breathe = Math.sin(this.time * 1.6) * 0.004;
    body.position.y += bob + breathe;
    body.rotation.x = pitch;
    body.rotation.z = clamp(-st.turn * st.speed * 0.012, -0.08, 0.08);

    // Kopf und Hals
    const wantDown = st.mode === 'graze' || st.mode === 'eat' ? 1 : st.mode === 'drink' ? 1.12 : 0;
    this.headDown = lerp(this.headDown, wantDown, 1 - Math.exp(-dt * 1.8));
    const hd = this.headDown;
    const n1 = rig.get('neck1'), n2 = rig.get('neck2'), head = rig.get('head');
    const speedTuck = gB.id === 'canter' || gB.id === 'trot' ? 0.12 * moveW : 0; // Anlehnung beim Reiten
    n1.rotation.x = neckNod + hd * 0.95 + (st.ridden ? 0.1 : 0);
    n2.rotation.x = hd * 0.4 + speedTuck * 0.5 - neckNod * 0.4;
    head.rotation.x = hd * 0.25 + speedTuck + (st.ridden ? 0.18 : 0);
    if (st.mode === 'graze' || st.mode === 'eat') head.rotation.x += Math.sin(this.time * 7) * 0.03; // kauen
    // zur Seite schauen (Spieler beobachten / in Kurven)
    const look = clamp((st.lookAt ?? 0) * (1 - hd) + st.turn * 0.35, -0.6, 0.6);
    this.look = lerp(this.look ?? 0, look, 1 - Math.exp(-dt * 3));
    n1.rotation.y = this.look * 0.5;
    n2.rotation.y = this.look * 0.4;
    head.rotation.y = this.look * 0.3;

    // Ohren
    this.idleT -= dt;
    if (this.idleT < 0) {
      this.idleT = 1 + Math.random() * 3;
      this.earTwitch = [Math.random() - 0.5, Math.random() - 0.5].map((v) => v * 1.2);
      if (Math.random() < 0.35) this.tailSwishT = 1.2;
    }
    this.ears.forEach((e, i) => {
      const forward = st.ridden ? -0.25 : 0;
      e.rotation.y = lerp(e.rotation.y, this.earTwitch[i] * (moving ? 0.4 : 1), 1 - Math.exp(-dt * 6));
      e.rotation.x = forward + (st.mood !== undefined && st.mood < 30 ? 0.9 : 0);
    });

    // Schweif
    this.tailSwishT = Math.max(0, this.tailSwishT - dt);
    const swish = Math.sin(this.time * 9) * smoothstep(0, 0.4, this.tailSwishT) * 0.35;
    const t1 = rig.get('tail1'), t2 = rig.get('tail2'), t3 = rig.get('tail3');
    const lift = (gB.id === 'canter' || gB.id === 'gallop') ? 0.35 * moveW : 0;
    t1.rotation.x = -lift - 0.05 + Math.sin(ph) * 0.06 * moveW;
    t2.rotation.x = lift * 0.6 - Math.sin(ph) * 0.1 * moveW;
    t3.rotation.x = lift * 0.3 + Math.sin(ph + 1) * 0.1 * moveW;
    t1.rotation.z = swish * 0.5;
    t2.rotation.z = swish;
    t3.rotation.z = swish * 1.4 + Math.sin(this.time * 2) * 0.03;

    // Sprung
    if (st.jump) this.jumpPose(st.jump.t);
  }

  /** Winkel der vier Beinknochen für eine Gangart. */
  legPose(gait, leg, A) {
    if (gait.id === 'halt') return [0, 0, 0, 0];
    const p = (this.phase - gait.phases[leg.key] + 1) % 1;
    const duty = gait.duty;
    let q, f = 0, load = 0;
    if (p < duty) {
      const s = p / duty;
      q = 1 - 2 * s;
      load = Math.sin(Math.PI * s);
    } else {
      const u = (p - duty) / (1 - duty);
      q = -1 + 2 * smoothstep(0, 1, u);
      f = Math.sin(Math.PI * Math.min(1, u * 1.1));
    }
    const fl = { walk: 0.75, trot: 1.05, canter: 1.0, gallop: 1.1 }[gait.id] ?? 1;
    if (leg.front) {
      return [
        -q * A * 0.55 - f * 0.1,
        -q * A * 0.45 - f * 0.55 * fl,
        f * 1.45 * fl,
        f * 0.7 - load * 0.28,
      ];
    }
    return [
      -q * A * 0.75 - f * 0.12,
      q * A * 0.1 + f * 0.42 * fl,
      -q * A * 0.12 - f * 0.95 * fl,
      f * 0.85 - load * 0.25,
    ];
  }

  jumpPose(t) {
    const rig = this.rig;
    const up = smoothstep(0, 0.25, t) * (1 - smoothstep(0.35, 0.6, t));
    const down = smoothstep(0.45, 0.7, t) * (1 - smoothstep(0.85, 1, t));
    const tuck = smoothstep(0.08, 0.3, t) * (1 - smoothstep(0.6, 0.85, t));
    const hindPush = smoothstep(0, 0.15, t) * (1 - smoothstep(0.3, 0.5, t));
    const hindTuck = smoothstep(0.35, 0.55, t) * (1 - smoothstep(0.8, 1, t));
    rig.get('body').rotation.x = -0.32 * up + 0.26 * down;
    for (const s of ['L', 'R']) {
      rig.get(s + 'F1').rotation.x = -0.5 * tuck;
      rig.get(s + 'F2').rotation.x = -0.9 * tuck;
      rig.get(s + 'F3').rotation.x = 2.0 * tuck;
      rig.get(s + 'F4').rotation.x = 0.6 * tuck;
      rig.get(s + 'H1').rotation.x = 0.55 * hindPush - 0.5 * hindTuck;
      rig.get(s + 'H2').rotation.x = -0.2 * hindPush + 0.5 * hindTuck;
      rig.get(s + 'H3').rotation.x = 0.3 * hindPush - 0.9 * hindTuck;
      rig.get(s + 'H4').rotation.x = 0.2 * hindPush + 0.6 * hindTuck;
    }
    rig.get('neck1').rotation.x += 0.35 * tuck - 0.1 * up;
    rig.get('head').rotation.x += 0.1 * tuck;
  }
}
