// Die Reiterin: Körper aus Röhren am Skelett, Reitkleidung, Haare mit Pferdeschwanz, Reithelm.
// Animationen: stehen, gehen, laufen, reiten (Schritt/Trab/Galopp/Sprung), putzen, tragen.
import * as THREE from '../vendor/three.bundle.js';
import { Rig, buildTubes, buildStrands, bindMeshes } from './skin.js';
import { clamp, lerp, smoothstep, rng } from './math.js';

function boneDefs() {
  const d = [
    { name: 'hips', pos: [0, 0.9, 0] },
    { name: 'spine', parent: 'hips', pos: [0, 1.04, 0] },
    { name: 'chest', parent: 'spine', pos: [0, 1.2, 0] },
    { name: 'neck', parent: 'chest', pos: [0, 1.37, -0.01] },
    { name: 'head', parent: 'neck', pos: [0, 1.45, 0] },
  ];
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    d.push({ name: S + 'UpLeg', parent: 'hips', pos: [s * 0.085, 0.86, 0] });
    d.push({ name: S + 'Leg', parent: S + 'UpLeg', pos: [s * 0.085, 0.47, 0.01] });
    d.push({ name: S + 'Foot', parent: S + 'Leg', pos: [s * 0.085, 0.075, -0.01] });
    d.push({ name: S + 'Arm', parent: 'chest', pos: [s * 0.165, 1.31, -0.01] });
    d.push({ name: S + 'Fore', parent: S + 'Arm', pos: [s * 0.19, 1.04, -0.02] });
    d.push({ name: S + 'Hand', parent: S + 'Fore', pos: [s * 0.2, 0.8, 0.0] });
  }
  return d;
}

const P_TORSO = 0, P_HEAD = 1, P_LEG = 2, P_ARM = 4, P_FOOT = 6;

function tubeDefs() {
  const t = [];
  t.push({
    id: P_TORSO, radial: 20, steps: 4, ref: [1, 0, 0],
    points: [
      { p: [0, 0.79, 0.0], r: [0.1, 0.075], bone: 'hips' },
      { p: [0, 0.86, 0.0], r: [0.148, 0.098], bone: 'hips' },
      { p: [0, 0.95, -0.005], r: [0.152, 0.1], bone: 'hips' },
      { p: [0, 1.05, 0.0], r: [0.125, 0.085], w: { hips: 0.3, spine: 0.7 } },
      { p: [0, 1.14, 0.0], r: [0.132, 0.088], bone: 'spine' },
      { p: [0, 1.22, 0.0], r: [0.145, 0.098], w: { spine: 0.3, chest: 0.7 }, off: [0, -0.01] },
      { p: [0, 1.3, -0.005], r: [0.158, 0.09], bone: 'chest' },
      { p: [0, 1.355, -0.01], r: [0.1, 0.065], bone: 'chest' },
      { p: [0, 1.4, -0.01], r: [0.048, 0.05], w: { chest: 0.3, neck: 0.7 } },
      { p: [0, 1.46, 0.0], r: [0.046, 0.048], bone: 'neck' },
    ],
  });
  t.push({
    id: P_HEAD, radial: 20, steps: 4, ref: [1, 0, 0],
    points: [
      { p: [0, 1.435, 0.015], r: [0.05, 0.05], bone: 'head' },
      { p: [0, 1.47, 0.004], r: [0.07, 0.082], bone: 'head', off: [0, -0.01] },
      { p: [0, 1.52, -0.012], r: [0.084, 0.1], bone: 'head' },
      { p: [0, 1.575, -0.02], r: [0.088, 0.106], bone: 'head' },
      { p: [0, 1.625, -0.026], r: [0.074, 0.09], bone: 'head' },
    ],
  });
  for (const [S, s, id] of [['L', 1, P_LEG], ['R', -1, P_LEG + 1]]) {
    const k = (n) => S + n;
    t.push({
      id, radial: 14, steps: 3, ref: [1, 0, 0], cap: [false, true],
      points: [
        { p: [s * 0.08, 0.96, 0], r: [0.08, 0.085], bone: 'hips' },
        { p: [s * 0.088, 0.82, 0.005], r: [0.082, 0.088], bone: k('UpLeg') },
        { p: [s * 0.088, 0.64, 0.01], r: [0.064, 0.07], bone: k('UpLeg') },
        { p: [s * 0.086, 0.47, 0.012], r: [0.05, 0.054], w: { [k('UpLeg')]: 0.5, [k('Leg')]: 0.5 } },
        { p: [s * 0.086, 0.34, 0.0], r: [0.054, 0.058], bone: k('Leg') },
        { p: [s * 0.086, 0.18, -0.005], r: [0.044, 0.048], bone: k('Leg') },
        { p: [s * 0.086, 0.08, -0.01], r: [0.042, 0.046], w: { [k('Leg')]: 0.6, [k('Foot')]: 0.4 } },
      ],
    });
    t.push({
      id: P_FOOT + (s > 0 ? 0 : 1), radial: 12, steps: 2, ref: [1, 0, 0],
      points: [
        { p: [s * 0.086, 0.06, -0.06], r: [0.04, 0.045], bone: k('Foot') },
        { p: [s * 0.086, 0.045, 0.03], r: [0.045, 0.04], bone: k('Foot') },
        { p: [s * 0.086, 0.035, 0.13], r: [0.038, 0.03], bone: k('Foot') },
      ],
    });
    t.push({
      id: P_ARM + (s > 0 ? 0 : 1), radial: 12, steps: 3, ref: [0, 0, 1], cap: [true, true],
      points: [
        { p: [s * 0.12, 1.32, -0.01], r: [0.05, 0.05], bone: 'chest' },
        { p: [s * 0.17, 1.3, -0.01], r: [0.048, 0.05], bone: k('Arm') },
        { p: [s * 0.18, 1.17, -0.015], r: [0.04, 0.042], bone: k('Arm') },
        { p: [s * 0.19, 1.04, -0.02], r: [0.034, 0.036], w: { [k('Arm')]: 0.5, [k('Fore')]: 0.5 } },
        { p: [s * 0.195, 0.92, -0.012], r: [0.031, 0.034], bone: k('Fore') },
        { p: [s * 0.2, 0.81, 0.0], r: [0.023, 0.026], w: { [k('Fore')]: 0.5, [k('Hand')]: 0.5 } },
        { p: [s * 0.2, 0.76, 0.004], r: [0.018, 0.034], bone: k('Hand') },
        { p: [s * 0.2, 0.7, 0.006], r: [0.012, 0.026], bone: k('Hand') },
      ],
    });
  }
  return t;
}

function hairStrands() {
  const r = rng(12);
  const strands = [];
  // Pferdeschwanz: hinten am Kopf
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ox = Math.cos(a) * 0.018, oz = Math.sin(a) * 0.012;
    const len = 0.26 + r() * 0.06;
    const pts = [];
    for (let s = 0; s <= 5; s++) {
      const u = s / 5;
      pts.push([ox * (1 + u * 2.5), 1.6 - u * len, -0.1 - Math.sin(u * 1.4) * 0.05 + oz]);
    }
    strands.push({ pts, width: 0.05, side: [Math.cos(a + 1.57), 0, Math.sin(a + 1.57)], w: pts.map(() => ({ head: 1 })), taper: 0.5 });
  }
  // Pony / Seitensträhnen
  for (const s of [1, -1]) {
    for (let i = 0; i < 2; i++) {
      const x = s * (0.096 + i * 0.006);
      const pts = [[x, 1.62, 0.03 - i * 0.025], [x * 1.02, 1.55, 0.035 - i * 0.025], [x * 0.98, 1.47, 0.025 - i * 0.025]];
      strands.push({ pts, width: 0.03, side: [0, 0, 1], w: pts.map(() => ({ head: 1 })), taper: 0.5 });
    }
  }
  return strands;
}

const COLORS = {
  skin: '#e7b796',
  shirt: '#273a5c',
  breeches: '#ddd2bd',
  boots: '#141212',
  hair: '#5a3a22',
};

export class RiderModel {
  constructor(tex) {
    this.group = new THREE.Group();
    this.rig = new Rig(boneDefs());
    this.geo = buildTubes(this.rig, tubeDefs());
    this.paint();
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
    this.body = new THREE.SkinnedMesh(this.geo, this.mat);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    const hairMat = new THREE.MeshStandardMaterial({
      map: tex.hair, alphaTest: 0.3, side: THREE.DoubleSide, color: COLORS.hair, roughness: 0.6,
    });
    this.hair = new THREE.SkinnedMesh(buildStrands(this.rig, hairStrands()), hairMat);
    this.hair.castShadow = false; // Haare werfen keinen Schatten ins Gesicht
    this.group.add(this.body, this.hair);
    bindMeshes(this.rig, [this.body, this.hair]);
    this.addHead(hairMat);
    this.addProps(tex);
    this.walkPhase = 0;
    this.time = 0;
    this.handL = new THREE.Object3D();
    this.handR = new THREE.Object3D();
    this.rig.attach('LHand', this.handL, [0.2, 0.75, 0.02]);
    this.rig.attach('RHand', this.handR, [-0.2, 0.75, 0.02]);
  }

  paint() {
    const g = this.geo;
    const col = g.attributes.color, part = g.attributes.part.array, along = g.attributes.along.array;
    const pos = g.attributes.position;
    const C = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, new THREE.Color(v)]));
    const c = new THREE.Color();
    for (let i = 0; i < col.count; i++) {
      const p = part[i], s = along[i], y = pos.getY(i);
      if (p === P_TORSO) c.copy(y > 1.39 ? C.skin : y > 0.985 ? C.shirt : C.breeches);
      else if (p === P_HEAD) c.copy(C.skin);
      else if (p === P_LEG || p === P_LEG + 1) c.copy(y < 0.5 ? C.boots : C.breeches);
      else if (p === P_FOOT || p === P_FOOT + 1) c.copy(C.boots);
      else c.copy(s > 0.78 ? C.skin : C.shirt);
      // Gürtel
      if (p === P_TORSO && y > 0.965 && y < 0.995) c.set('#3b2619');
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  addHead(hairMat) {
    const head = 'head';
    // Haarkappe
    const capGeo = new THREE.SphereGeometry(0.1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.6);
    const capMat = new THREE.MeshStandardMaterial({ color: COLORS.hair, roughness: 0.65 });
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.scale.set(1.0, 1.18, 1.18);
    cap.rotation.x = -0.75;
    this.rig.attach(head, cap, [0, 1.578, -0.022]);
    this.hairCap = cap;
    // Zopfgummi
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.008, 6, 12), new THREE.MeshStandardMaterial({ color: 0x9a2a4a }));
    tie.rotation.x = Math.PI / 2;
    this.rig.attach(head, tie, [0, 1.6, -0.1]);
    // Augen, Brauen, Nase, Mund
    const eyeW = new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.3 });
    const iris = new THREE.MeshPhysicalMaterial({ color: 0x3d2a1a, roughness: 0.1, clearcoat: 1 });
    const brow = new THREE.MeshStandardMaterial({ color: 0x4a2f1c, roughness: 0.9 });
    for (const s of [1, -1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), eyeW);
      e.scale.set(1.25, 0.7, 0.5);
      this.rig.attach(head, e, [s * 0.036, 1.545, 0.092]);
      const i = new THREE.Mesh(new THREE.SphereGeometry(0.0068, 10, 8), iris);
      i.scale.set(1, 1, 0.6);
      this.rig.attach(head, i, [s * 0.036, 1.545, 0.0965]);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.005, 0.008), brow);
      b.rotation.z = s * 0.1;
      this.rig.attach(head, b, [s * 0.038, 1.567, 0.094]);
    }
    const skin = new THREE.MeshStandardMaterial({ color: COLORS.skin, roughness: 0.7 });
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.01, 10, 8), skin);
    nose.scale.set(0.8, 1.4, 1);
    this.rig.attach(head, nose, [0, 1.522, 0.1]);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.005, 0.004), new THREE.MeshStandardMaterial({ color: 0xc27a72 }));
    this.rig.attach(head, mouth, [0, 1.493, 0.094]);
    for (const s of [1, -1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), skin);
      ear.scale.set(0.5, 1, 0.8);
      this.rig.attach(head, ear, [s * 0.085, 1.535, -0.014]);
    }
    // Reithelm (nur beim Reiten)
    const helmet = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.118, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshPhysicalMaterial({ color: 0x15171c, roughness: 0.55, sheen: 1, sheenColor: new THREE.Color(0.25, 0.25, 0.3) }),
    );
    shell.scale.set(1.04, 1.05, 1.12);
    helmet.add(shell);
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.122, 0.012, 24, 1, false, -0.9, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x0e0f12, roughness: 0.4 }),
    );
    visor.position.set(0, -0.01, 0.025);
    visor.rotation.x = 0.18;
    visor.scale.set(1, 1, 1.25);
    helmet.add(visor);
    helmet.rotation.x = -0.15;
    helmet.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    this.rig.attach(head, helmet, [0, 1.585, -0.02]);
    this.helmet = helmet;
    helmet.visible = false;
  }

  addProps(tex) {
    // Heuballen zum Tragen
    const bale = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.6), new THREE.MeshStandardMaterial({ map: tex.hay, roughness: 0.95 }));
    bale.castShadow = true;
    this.bale = bale;
    // Eimer
    const bucket = new THREE.Group();
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.25, 18, 1, true), new THREE.MeshStandardMaterial({ color: 0x2f6db0, roughness: 0.45, side: THREE.DoubleSide }));
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.1, 18), b.material);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = -0.125;
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.12, 18), new THREE.MeshStandardMaterial({ color: 0x4a6f80, roughness: 0.05, metalness: 0.2 }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.07;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.005, 6, 20, Math.PI), new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 1, roughness: 0.3 }));
    handle.position.y = 0.12;
    bucket.add(b, bottom, water, handle);
    bucket.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    this.bucket = bucket;
    // Bürste
    const brush = new THREE.Group();
    const wood = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.16), new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.6 }));
    const bristles = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.15), new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 1 }));
    bristles.position.y = -0.03;
    brush.add(wood, bristles);
    this.brush = brush;
    this.carry = null;
    this.group.add(bale, bucket);
    this.rig.attach('RHand', brush, [-0.2, 0.73, 0.04]);
    brush.visible = false;
    bale.visible = false;
    bucket.visible = false;
  }

  setCarry(what) {
    this.carry = what;
    this.bale.visible = what === 'hay';
    this.bucket.visible = what === 'water';
  }

  /**
   * st = { mode: 'stand'|'walk'|'ride'|'brush', speed, gait, horsePhase, jumpT, turn }
   */
  update(dt, st) {
    this.time += dt;
    const rig = this.rig;
    rig.resetPose();
    const g = (n) => rig.get(n);
    this.helmet.visible = st.mode === 'ride';
    this.hairCap.visible = true;
    this.brush.visible = st.mode === 'brush';
    const breathe = Math.sin(this.time * 2.2) * 0.012;
    g('chest').rotation.x = breathe;

    if (st.mode === 'ride') {
      this.ridePose(st);
    } else {
      const speed = st.speed ?? 0;
      const run = smoothstep(2.0, 3.5, speed);
      const stride = lerp(1.45, 2.6, run); // Meter pro Doppelschritt
      this.walkPhase = (this.walkPhase + (speed / stride) * dt) % 1;
      const w = smoothstep(0.05, 0.4, speed);
      const ph = this.walkPhase * Math.PI * 2;
      const amp = lerp(0.42, 0.7, run) * w;
      for (const [S, k] of [['L', 0], ['R', Math.PI]]) {
        const a = ph + k;
        g(S + 'UpLeg').rotation.x = -Math.sin(a) * amp;
        // Knie beugt sich in der Schwungphase
        const swing = Math.max(0, Math.cos(a - 0.6));
        g(S + 'Leg').rotation.x = (swing * lerp(0.75, 1.5, run) + 0.05) * w;
        g(S + 'Foot').rotation.x = -Math.sin(a) * 0.2 * w;
        // Arme gegengleich
        g(S + 'Arm').rotation.x = Math.sin(a) * lerp(0.35, 0.65, run) * w;
        g(S + 'Fore').rotation.x = -(0.15 + run * 0.9) * w - 0.08;
        g(S + 'Arm').rotation.z = (S === 'L' ? 1 : -1) * (0.06 + run * 0.05);
      }
      g('hips').position.y += -Math.abs(Math.cos(ph)) * 0.025 * w + 0.012 * w;
      g('hips').rotation.y = Math.sin(ph) * 0.1 * w;
      g('chest').rotation.y = -Math.sin(ph) * 0.14 * w;
      g('spine').rotation.x = run * 0.12;
      if (this.carry === 'hay') {
        for (const S of ['L', 'R']) {
          g(S + 'Arm').rotation.x = -0.75;
          g(S + 'Arm').rotation.z = S === 'L' ? 0.25 : -0.25;
          g(S + 'Fore').rotation.x = -0.9;
          g(S + 'Fore').rotation.z = S === 'L' ? -0.35 : 0.35;
        }
      }
      if (this.carry === 'water') {
        g('RArm').rotation.x = 0;
        g('RArm').rotation.z = -0.18;
        g('RFore').rotation.x = 0;
      }
      if (st.mode === 'brush') {
        const b = this.time * 5;
        g('RArm').rotation.x = -1.1 + Math.sin(b) * 0.25;
        g('RArm').rotation.z = -0.2 + Math.cos(b) * 0.15;
        g('RFore').rotation.x = -0.6 + Math.sin(b) * 0.2;
        g('LArm').rotation.x = -0.4;
        g('LFore').rotation.x = -0.6;
      }
      if (st.mode === 'pet') {
        const b = this.time * 3;
        g('RArm').rotation.x = -1.25;
        g('RFore').rotation.x = -0.3 + Math.sin(b) * 0.15;
      }
      if (st.wave) {
        g('RArm').rotation.z = -2.6;
        g('RFore').rotation.z = Math.sin(this.time * 9) * 0.4;
      }
    }
    // getragene Dinge an die Hände hängen
    if (this.carry) {
      this.group.updateMatrixWorld(true);
      if (this.carry === 'hay') {
        const p = new THREE.Vector3();
        this.handL.getWorldPosition(p);
        const q = new THREE.Vector3();
        this.handR.getWorldPosition(q);
        p.add(q).multiplyScalar(0.5);
        this.group.worldToLocal(p);
        this.bale.position.set(p.x, p.y + 0.02, p.z + 0.1);
      } else {
        const p = new THREE.Vector3();
        this.handR.getWorldPosition(p);
        this.group.worldToLocal(p);
        this.bucket.position.set(p.x, p.y - 0.22, p.z);
      }
    }
  }

  ridePose(st) {
    const rig = this.rig;
    const g = (n) => rig.get(n);
    const gait = st.gait ?? 'halt';
    const hp = (st.horsePhase ?? 0) * Math.PI * 2;
    const jump = st.jumpT != null ? Math.sin(Math.PI * clamp(st.jumpT, 0, 1)) : 0;
    // Sitz: Hüfte auf Sattel, Oberschenkel nach vorne und außen, Unterschenkel hängt
    let lean = 0.08, post = 0;
    if (gait === 'trot') post = Math.max(0, Math.sin(hp * 2)) * 0.07; // Leichttraben
    if (gait === 'canter' || gait === 'gallop') lean = 0.22;
    if (gait === 'gallop') { lean = 0.55; post = 0.08; } // leichter Sitz
    lean += jump * 0.55;
    post += jump * 0.1;
    g('hips').position.y += post;
    g('hips').position.z += post * 0.3;
    g('spine').rotation.x = lean * 0.6 + (gait === 'canter' ? Math.sin(hp) * 0.05 : 0);
    g('chest').rotation.x = lean * 0.4;
    g('head').rotation.x = -lean * 0.6;
    for (const [S, s] of [['L', 1], ['R', -1]]) {
      g(S + 'UpLeg').rotation.x = -0.8 - post * 1.2;
      g(S + 'UpLeg').rotation.z = s * 0.75;
      g(S + 'Leg').rotation.x = 1.15 + post * 1.0;
      g(S + 'Leg').rotation.z = -s * 0.55;
      g(S + 'Foot').rotation.x = -0.45;
      // Hände vor dem Bauch, Zügel
      g(S + 'Arm').rotation.x = -0.35 - lean * 0.3;
      g(S + 'Arm').rotation.z = s * 0.12;
      g(S + 'Fore').rotation.x = -1.15 + lean * 0.2 - jump * 0.3;
      g(S + 'Fore').rotation.z = -s * 0.25;
      g(S + 'Hand').rotation.x = 0.2;
    }
    // Lenken: Hand der Innenseite etwas zurück
    const turn = clamp(st.turn ?? 0, -1, 1);
    g('LFore').rotation.x += Math.max(0, turn) * 0.3;
    g('RFore').rotation.x += Math.max(0, -turn) * 0.3;
    g('head').rotation.y = turn * 0.25;
  }
}
