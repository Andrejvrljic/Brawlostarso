// Gebäude, Zäune, Reitplatz mit Sprüngen und Kleinkram auf dem Hof.
import * as THREE from '../vendor/three.bundle.js';
import {
  BUILDINGS, PADDOCK, ARENA, HAYRACK, TROUGH, SPOTS, COURSE, JUMP_WIDTH, START_LINE, FINISH_LINE,
  fenceSegments, terrainHeight,
} from './layout.js';
import * as TX from './textures.js';
import { rng } from './math.js';

const { mergeGeometries } = THREE.BufferGeometryUtils;

/** Box mit UVs in Weltmaßstab (Textur wiederholt sich alle `tile` Meter). */
function boxGeo(w, h, d, tile = 1) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile);
    }
  }
  return g;
}

function placed(geo, x, y, z, ry = 0, rx = 0, rz = 0) {
  const g = geo.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  return g;
}

function mesh(geo, mat, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

/** Giebeldreiecke (an den Schmalseiten x = ±w/2), First entlang x. */
function gableGeo(w, d, wall, ridge, tile) {
  const pos = [], uv = [];
  for (const s of [-1, 1]) {
    const x = (s * w) / 2;
    const tri = [[x, wall, -d / 2], [x, wall, d / 2], [x, ridge, 0]];
    if (s < 0) tri.reverse();
    for (const p of tri) {
      pos.push(...p);
      uv.push(p[2] / tile, p[1] / tile);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function roofGeo(w, d, wall, ridge, over = 0.6, thick = 0.14) {
  const run = d / 2 + over;
  const slope = (ridge - wall) / (d / 2);
  const len = Math.hypot(run, run * slope);
  const ang = Math.atan(slope);
  const parts = [];
  for (const s of [-1, 1]) {
    const g = boxGeo(w + over * 2, thick, len, 2.2);
    g.translate(0, 0, (s * len) / 2);
    g.rotateX(s * ang);
    g.translate(0, ridge + thick / 2, 0);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

export class Buildings {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    world.scene.add(this.group);
    const t = {
      planks: TX.plankTextures([88, 50, 32]),
      planksLight: TX.plankTextures([150, 112, 70], 7),
      roof: TX.roofTextures([136, 58, 40]),
      roofDark: TX.roofTextures([70, 64, 60]),
      plaster: TX.plasterTexture(),
      stone: TX.stoneTextures(),
      hay: world.tex.hay,
    };
    this.t = t;
    const M = (o) => new THREE.MeshStandardMaterial(o);
    this.mat = {
      wood: M({ map: t.planks.map, normalMap: t.planks.normalMap, roughness: 0.85, side: THREE.DoubleSide }),
      woodLight: M({ map: t.planksLight.map, normalMap: t.planksLight.normalMap, roughness: 0.8, side: THREE.DoubleSide }),
      beam: M({ color: 0x3a2a1e, roughness: 0.8, map: t.planks.map }),
      roof: M({ map: t.roof.map, normalMap: t.roof.normalMap, roughness: 0.75, side: THREE.DoubleSide }),
      roofDark: M({ map: t.roofDark.map, normalMap: t.roofDark.normalMap, roughness: 0.7, side: THREE.DoubleSide }),
      plaster: M({ map: t.plaster, roughness: 0.92, side: THREE.DoubleSide }),
      stone: M({ map: t.stone.map, normalMap: t.stone.normalMap, roughness: 0.9 }),
      dark: M({ color: 0x0c0a08, roughness: 1 }),
      white: M({ color: 0xeeece6, roughness: 0.6 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x1a2630, roughness: 0.05, metalness: 0.1, clearcoat: 1 }),
      metal: M({ color: 0xb8bcc0, roughness: 0.35, metalness: 0.9 }),
      hay: M({ map: t.hay, roughness: 0.95 }),
      fenceBrown: M({ map: t.planks.map, color: 0xb89a80, roughness: 0.85 }),
      fenceWhite: M({ color: 0xf1efe9, roughness: 0.55 }),
      green: M({ color: 0x2e5a35, roughness: 0.6 }),
    };
    this.jumps = new Map();
    this.buildStable();
    this.buildBarn();
    this.buildHouse();
    this.buildShelter();
    this.buildFences();
    this.buildArena();
    this.buildPaddockStuff();
    this.buildProps();
  }

  gable(b, wallMat, roofMat) {
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    const tile = wallMat === this.mat.plaster ? 3 : 1.4;
    g.add(mesh(boxGeo(b.w, b.wall, b.d, tile).translate(0, b.wall / 2, 0), wallMat));
    g.add(mesh(gableGeo(b.w, b.d, b.wall, b.ridge, tile), wallMat));
    g.add(mesh(roofGeo(b.w, b.d, b.wall, b.ridge), roofMat));
    // Sockel aus Naturstein
    g.add(mesh(boxGeo(b.w + 0.12, 0.6, b.d + 0.12, 1.6).translate(0, 0.3, 0), this.mat.stone));
    this.group.add(g);
    return g;
  }

  buildStable() {
    const b = BUILDINGS.stable;
    const g = this.gable(b, this.mat.wood, this.mat.roof);
    const front = b.d / 2 + 0.03;
    // Boxentüren (Halbtüren), oben offen
    const doorXs = [-10.5, -6.5, 6.5, 10.5];
    for (const x of doorXs) {
      g.add(mesh(boxGeo(1.5, 2.5, 0.1).translate(x, 1.25, front), this.mat.beam));
      g.add(mesh(boxGeo(1.25, 1.1, 0.06, 0.8).translate(x, 0.65, front + 0.05), this.mat.woodLight));
      g.add(mesh(boxGeo(1.25, 1.0, 0.05).translate(x, 1.75, front + 0.03), this.mat.dark, { cast: false }));
      // Diagonalstrebe
      const brace = boxGeo(0.08, 1.45, 0.04).rotateZ(0.85).translate(x, 0.65, front + 0.09);
      g.add(mesh(brace, this.mat.beam));
    }
    // großes Tor in der Mitte
    g.add(mesh(boxGeo(4.2, 3.0, 0.12).translate(0, 1.5, front), this.mat.beam));
    g.add(mesh(boxGeo(3.8, 2.8, 0.06).translate(0, 1.4, front + 0.02), this.mat.dark, { cast: false }));
    // Schiebetor halb offen
    g.add(mesh(boxGeo(2.0, 2.8, 0.08, 1).translate(2.6, 1.4, front + 0.12), this.mat.woodLight));
    g.add(mesh(boxGeo(5.5, 0.08, 0.08).translate(1.2, 2.9, front + 0.16), this.mat.metal));
    // Schild
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(3, 0.75),
      new THREE.MeshStandardMaterial({ map: TX.signTexture(['Lindenhof'], { w: 512, h: 128 }), roughness: 0.7 }),
    );
    sign.position.set(0, 3.25, front + 0.08);
    g.add(sign);
    // Sattelkammer-Tür
    const tx = SPOTS.tack.x - b.x;
    g.add(mesh(boxGeo(1.1, 2.2, 0.1).translate(tx, 1.1, front), this.mat.beam));
    g.add(mesh(boxGeo(0.95, 2.05, 0.06, 0.8).translate(tx, 1.05, front + 0.05), this.mat.woodLight));
    const tsign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.3),
      new THREE.MeshStandardMaterial({ map: TX.signTexture(['Sattelkammer'], { w: 512, h: 170 }), roughness: 0.7 }),
    );
    tsign.position.set(tx, 2.45, front + 0.06);
    g.add(tsign);
    // Lampen
    for (const x of [-4, 4]) this.lamp(g, x, 2.9, front + 0.25);
    // Wasserhahn mit Eimer
    const tap = new THREE.Group();
    tap.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 8).translate(0, 0.5, 0), this.mat.metal));
    tap.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.25, 8).rotateX(Math.PI / 2).translate(0, 0.95, 0.12), this.mat.metal));
    tap.add(mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12).translate(0, 1.02, 0.02), new THREE.MeshStandardMaterial({ color: 0xb02a20 })));
    const bucket = mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.28, 16).translate(0, 0.14, 0.35), new THREE.MeshStandardMaterial({ color: 0x2f6db0, roughness: 0.5 }));
    tap.add(bucket);
    tap.position.set(SPOTS.tap.x, 0, SPOTS.tap.z - 1.4);
    this.group.add(tap);
  }

  lamp(parent, x, y, z) {
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xffc070, emissiveIntensity: 0 });
    const housing = mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.2, 12).translate(x, y, z), new THREE.MeshStandardMaterial({ color: 0x1d2a24, metalness: 0.6, roughness: 0.4 }));
    const bulb = mesh(new THREE.SphereGeometry(0.08, 12, 8).translate(x, y - 0.1, z), bulbMat, { cast: false });
    parent.add(housing, bulb);
    const light = new THREE.PointLight(0xffb866, 0, 14, 1.6);
    light.position.set(x, y - 0.3, z + 0.3);
    parent.add(light);
    this.world.addLamp(light, bulb);
  }

  buildBarn() {
    const b = BUILDINGS.barn;
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    // drei Wände (vorne offen)
    g.add(mesh(boxGeo(b.w, b.wall, 0.2, 1.4).translate(0, b.wall / 2, -b.d / 2), this.mat.wood));
    for (const s of [-1, 1]) g.add(mesh(boxGeo(0.2, b.wall, b.d, 1.4).translate((s * b.w) / 2, b.wall / 2, 0), this.mat.wood));
    g.add(mesh(gableGeo(b.d, b.w, b.wall, b.ridge, 1.4).rotateY(Math.PI / 2), this.mat.wood));
    const roof = roofGeo(b.d, b.w, b.wall, b.ridge).rotateY(Math.PI / 2);
    g.add(mesh(roof, this.mat.roofDark));
    // Pfosten vorne
    for (const x of [-b.w / 2 + 0.1, 0, b.w / 2 - 0.1]) g.add(mesh(boxGeo(0.25, b.wall, 0.25).translate(x, b.wall / 2, b.d / 2 - 0.1), this.mat.beam));
    g.add(mesh(boxGeo(b.w, 0.3, 0.25).translate(0, b.wall - 0.15, b.d / 2 - 0.1), this.mat.beam));
    // Boden
    g.add(mesh(boxGeo(b.w, 0.05, b.d, 2).translate(0, 0.02, 0), this.mat.stone, { cast: false }));
    // Heuballen gestapelt
    const bale = boxGeo(1.0, 0.45, 0.5, 1);
    const parts = [];
    const r = rng(4);
    for (let layer = 0; layer < 6; layer++) {
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 9; col++) {
          if (layer > 3 && row < 1) continue;
          if (row === 3 && layer > 2 - (col % 3)) continue;
          const x = -4.3 + col * 1.03 + (r() - 0.5) * 0.05;
          const z = -b.d / 2 + 0.6 + row * 1.0 + (r() - 0.5) * 0.06;
          parts.push(placed(bale, x, 0.25 + layer * 0.46, z, (layer % 2) * 0.02 + (r() - 0.5) * 0.04));
        }
      }
    }
    g.add(mesh(mergeGeometries(parts), this.mat.hay));
    this.group.add(g);
    // ein Ballen vorne zum Mitnehmen
    this.group.add(mesh(placed(bale, SPOTS.hayStore.x + 1.4, 0.25, SPOTS.hayStore.z - 0.8, 0.4), this.mat.hay));
  }

  buildHouse() {
    const b = BUILDINGS.house;
    const g = this.gable(b, this.mat.plaster, this.mat.roof);
    const fz = b.d / 2 + 0.04;
    // Fachwerk vorne und an den Seiten
    const beams = [];
    const beam = (w, h, x, y, z, rz = 0, ry = 0) => beams.push(boxGeo(w, h, 0.08).rotateZ(rz).rotateY(ry).translate(x, y, z));
    for (const y of [0.62, 2.75, 2.95, 5.5]) beam(b.w, 0.18, 0, y, fz);
    for (let i = 0; i <= 8; i++) {
      const x = -b.w / 2 + 0.1 + (i * (b.w - 0.2)) / 8;
      beam(0.18, 2.1, x, 1.7, fz);
      beam(0.18, 2.5, x, 4.2, fz);
    }
    for (const x of [-4.4, 4.4]) {
      beam(0.15, 2.8, x + 0.75, 4.2, fz, 0.6);
      beam(0.15, 2.8, x - 0.75, 4.2, fz, -0.6);
    }
    for (const s of [-1, 1]) {
      for (const y of [0.62, 2.85, 5.5]) beams.push(boxGeo(0.08, 0.18, b.d).translate((s * (b.w / 2 + 0.04)), y, 0));
      for (let i = 0; i <= 5; i++) {
        const z = -b.d / 2 + 0.1 + (i * (b.d - 0.2)) / 5;
        beams.push(boxGeo(0.08, 4.9, 0.18).translate(s * (b.w / 2 + 0.04), 3.05, z));
      }
    }
    g.add(mesh(mergeGeometries(beams), this.mat.beam));
    // Fenster
    const winParts = [], frameParts = [];
    const win = (x, y, z, ry) => {
      winParts.push(boxGeo(1.0, 1.25, 0.04).rotateY(ry).translate(x, y, z));
      for (const [w, h, dx, dy] of [[1.12, 0.08, 0, 0.66], [1.12, 0.08, 0, -0.66], [0.08, 1.3, 0.56, 0], [0.08, 1.3, -0.56, 0], [0.05, 1.25, 0, 0], [1.0, 0.05, 0, 0.18]]) {
        frameParts.push(boxGeo(w, h, 0.07).translate(dx, dy, 0.02).rotateY(ry).translate(x, y, z));
      }
    };
    for (const x of [-4.4, -1.6, 4.4, 1.6]) {
      if (Math.abs(x) > 1 && Math.abs(x) < 2) win(x, 4.2, fz, 0);
      else { win(x, 1.75, fz, 0); win(x, 4.2, fz, 0); }
    }
    for (const s of [-1, 1]) for (const z of [-2.2, 2.2]) win(s * (b.w / 2 + 0.03), 4.2, z, (s * Math.PI) / 2);
    g.add(mesh(mergeGeometries(winParts), this.mat.glass));
    g.add(mesh(mergeGeometries(frameParts), this.mat.white));
    // Blumenkästen mit roten Geranien
    const boxes = [], flowers = [];
    const r = rng(8);
    for (const x of [-4.4, 4.4, -1.6, 1.6]) {
      boxes.push(boxGeo(1.1, 0.2, 0.22).translate(x, 3.45, fz + 0.12));
      for (let i = 0; i < 9; i++) {
        flowers.push(new THREE.IcosahedronGeometry(0.06 + r() * 0.03, 0).translate(x - 0.48 + i * 0.12, 3.6 + r() * 0.06, fz + 0.12 + (r() - 0.5) * 0.1));
      }
    }
    g.add(mesh(mergeGeometries(boxes), this.mat.beam));
    g.add(mesh(mergeGeometries(flowers), new THREE.MeshStandardMaterial({ color: 0xc8202a, roughness: 0.6 })));
    // Haustür + Ladentür
    for (const [x, col] of [[SPOTS.bed.x - b.x, 0x2e5a35], [SPOTS.shop.x - b.x, 0x6d2a1e]]) {
      g.add(mesh(boxGeo(1.3, 2.35, 0.1).translate(x, 1.18, fz), this.mat.beam));
      g.add(mesh(boxGeo(1.1, 2.2, 0.06).translate(x, 1.1, fz + 0.05), new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 })));
      g.add(mesh(new THREE.SphereGeometry(0.035, 8, 8).translate(x + 0.4, 1.05, fz + 0.12), this.mat.metal));
    }
    const shopSign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 0.6),
      new THREE.MeshStandardMaterial({ map: TX.signTexture(['Hofladen', 'Futter & Zubehör']), roughness: 0.7 }),
    );
    shopSign.position.set(SPOTS.shop.x - b.x, 2.65, fz + 0.06);
    g.add(shopSign);
    // Schornstein
    g.add(mesh(boxGeo(0.7, 2.4, 0.7, 1.6).translate(3, b.ridge - 0.4, -1), this.mat.stone));
    this.lamp(g, (SPOTS.bed.x + SPOTS.shop.x) / 2 - b.x, 2.6, fz + 0.2);
    // Bank
    const bench = [boxGeo(1.6, 0.06, 0.4).translate(0, 0.45, 0), boxGeo(1.6, 0.4, 0.05).translate(0, 0.7, -0.18)];
    for (const x of [-0.7, 0.7]) bench.push(boxGeo(0.06, 0.45, 0.35).translate(x, 0.22, 0));
    const bg = mergeGeometries(bench);
    bg.translate(3.5, 0, fz + 0.6);
    g.add(mesh(bg, this.mat.woodLight));
  }

  buildShelter() {
    const b = BUILDINGS.shelter;
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    g.add(mesh(boxGeo(b.w, b.wall, 0.15, 1.4).translate(0, b.wall / 2, -b.d / 2), this.mat.wood));
    for (const s of [-1, 1]) g.add(mesh(boxGeo(0.15, b.wall, b.d, 1.4).translate((s * b.w) / 2, b.wall / 2, 0), this.mat.wood));
    const roof = boxGeo(b.w + 0.8, 0.12, b.d + 1.2, 2.2);
    roof.rotateX(-0.14);
    roof.translate(0, b.wall + 0.35, 0.2);
    g.add(mesh(roof, this.mat.roofDark));
    for (const x of [-b.w / 2, b.w / 2]) g.add(mesh(boxGeo(0.18, b.wall + 0.2, 0.18).translate(x, (b.wall + 0.2) / 2, b.d / 2), this.mat.beam));
    // Stroh am Boden
    g.add(mesh(boxGeo(b.w - 0.3, 0.06, b.d - 0.3, 1).translate(0, 0.03, 0), this.mat.hay, { cast: false }));
    this.group.add(g);
  }

  fence(area, style) {
    const segs = fenceSegments(area);
    const white = style === 'white';
    const posts = [], rails = [];
    const railYs = white ? [0.55, 1.05] : [0.45, 0.85, 1.25];
    const postH = white ? 1.3 : 1.45;
    const post = white ? boxGeo(0.12, postH, 0.12) : new THREE.CylinderGeometry(0.07, 0.08, postH, 8);
    for (const s of segs) {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      const n = Math.max(1, Math.round(len / 2.6));
      const ang = Math.atan2(s.bx - s.ax, s.bz - s.az);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        posts.push(placed(post, s.ax + (s.bx - s.ax) * t, postH / 2, s.az + (s.bz - s.az) * t, ang));
      }
      for (const y of railYs) {
        const rail = white ? boxGeo(0.05, 0.14, len, 2) : new THREE.CylinderGeometry(0.05, 0.05, len, 6).rotateX(Math.PI / 2);
        rails.push(placed(rail, (s.ax + s.bx) / 2, y, (s.az + s.bz) / 2, ang));
      }
    }
    const mat = white ? this.mat.fenceWhite : this.mat.fenceBrown;
    this.group.add(mesh(mergeGeometries(posts), mat));
    this.group.add(mesh(mergeGeometries(rails), mat));
  }

  buildFences() {
    this.fence(PADDOCK, 'brown');
    this.fence(ARENA, 'white');
    // offene Tore (verzinkt), zur Seite geschwungen
    const gate = (x, z, ang) => {
      const parts = [];
      for (const y of [0.25, 0.65, 1.05]) parts.push(new THREE.CylinderGeometry(0.025, 0.025, 3.6, 6).rotateZ(Math.PI / 2).translate(1.8, y, 0));
      for (const xx of [0, 1.2, 2.4, 3.6]) parts.push(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 6).translate(xx, 0.65, 0));
      const g = mergeGeometries(parts);
      g.rotateY(ang);
      g.translate(x, 0, z);
      this.group.add(mesh(g, this.mat.metal));
    };
    gate(PADDOCK.x1, PADDOCK.z0 + PADDOCK.gate.to, -1.21);
    gate(ARENA.x0, ARENA.z0 + ARENA.gate.from, 1.93);
  }

  buildArena() {
    // Sprünge
    const standardMat = this.mat.fenceWhite;
    for (const j of COURSE) {
      const jump = new THREE.Group();
      jump.position.set(j.x, 0, j.z);
      jump.rotation.y = j.angle; // lokale x-Achse = quer zur Reitrichtung, lokale z = Reitrichtung
      const colMat = new THREE.MeshStandardMaterial({ color: j.color, roughness: 0.5 });
      const poleMat = new THREE.MeshStandardMaterial({ map: TX.poleTexture(j.color), roughness: 0.45 });
      const rows = j.type === 'oxer' ? [-0.45, 0.45] : [0];
      const standards = [];
      for (const zOff of rows) {
        for (const s of [-1, 1]) {
          const x = s * (JUMP_WIDTH / 2 + 0.08);
          standards.push(boxGeo(0.12, 1.75, 0.12).translate(x, 0.875, zOff));
          standards.push(boxGeo(0.12, 0.08, 0.6).translate(x, 0.04, zOff)); // Fuß
          // Flügel
          if (zOff === rows[0]) {
            standards.push(boxGeo(0.7, 0.08, 0.06).translate(x + s * 0.4, 1.4, zOff));
            standards.push(boxGeo(0.7, 0.08, 0.06).translate(x + s * 0.4, 0.4, zOff));
            standards.push(boxGeo(0.08, 1.5, 0.06).translate(x + s * 0.78, 0.75, zOff));
            for (let i = 0; i < 4; i++) standards.push(boxGeo(0.04, 1.0, 0.04).translate(x + s * (0.12 + i * 0.16), 0.9, zOff));
          }
        }
      }
      jump.add(mesh(mergeGeometries(standards), standardMat));
      // farbige Kappen
      for (const zOff of rows) for (const s of [-1, 1]) {
        jump.add(mesh(boxGeo(0.14, 0.22, 0.14).translate(s * (JUMP_WIDTH / 2 + 0.08), 1.65, zOff), colMat));
      }
      // Nummer
      const num = new THREE.Mesh(
        new THREE.PlaneGeometry(0.34, 0.34),
        new THREE.MeshStandardMaterial({ map: TX.signTexture([String(j.n)], { w: 128, h: 128, bg: '#ffffff', fg: '#1a1a1a' }), roughness: 0.6 }),
      );
      num.position.set(JUMP_WIDTH / 2 + 0.08, 1.25, rows[0] - 0.07);
      num.rotation.y = Math.PI;
      jump.add(num);
      // Stangen
      const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, JUMP_WIDTH, 12).rotateZ(Math.PI / 2);
      const poles = [];
      for (const zOff of rows) {
        for (let i = 0; i < 3; i++) {
          const p = mesh(poleGeo, poleMat);
          p.userData = { row: zOff, idx: i };
          p.position.z = zOff;
          jump.add(p);
          poles.push(p);
        }
      }
      // Bodenstange vor dem Sprung (Grundlinie)
      const ground = mesh(poleGeo, poleMat);
      ground.position.set(0, 0.06, rows[0] - 0.35);
      jump.add(ground);
      this.group.add(jump);
      this.jumps.set(j.n, { def: j, group: jump, poles, height: 0.8, falling: [] });
    }
    this.setJumpHeight(0.7);
    // Start-/Ziellinie: rote Fahne rechts, weiße links
    for (const L of [START_LINE, FINISH_LINE]) {
      for (const [x, z, c] of [[L.ax, L.az, 0xffffff], [L.bx, L.bz, 0xc8202a]]) {
        const f = new THREE.Group();
        f.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.6, 6).translate(0, 0.8, 0), this.mat.metal));
        const flag = mesh(new THREE.PlaneGeometry(0.45, 0.3).translate(0.225, 1.4, 0), new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, roughness: 0.8 }));
        f.add(flag);
        f.position.set(x, 0, z);
        this.group.add(f);
      }
    }
    // Turnierbrett
    const board = new THREE.Group();
    board.add(mesh(boxGeo(0.12, 2.2, 0.12).translate(-0.8, 1.1, 0), this.mat.beam));
    board.add(mesh(boxGeo(0.12, 2.2, 0.12).translate(0.8, 1.1, 0), this.mat.beam));
    const bm = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.0),
      new THREE.MeshStandardMaterial({ map: TX.signTexture(['Turniere', 'Klasse E · A · L · M'], { w: 512, h: 300 }), roughness: 0.7 }),
    );
    bm.position.set(0, 1.55, 0.07);
    board.add(bm, mesh(boxGeo(1.8, 1.1, 0.1).translate(0, 1.55, 0), this.mat.woodLight));
    board.position.set(SPOTS.board.x, 0, SPOTS.board.z);
    board.rotation.y = -Math.PI / 2 + 0.3;
    this.group.add(board);
  }

  /** Höhe aller Sprünge setzen und herabgefallene Stangen zurücklegen. */
  setJumpHeight(h) {
    for (const jp of this.jumps.values()) {
      jp.height = h;
      jp.falling = [];
      jp.knocked = false;
      for (const p of jp.poles) {
        const oxerFront = jp.def.type === 'oxer' && p.userData.row < 0;
        const top = oxerFront ? h - 0.1 : h;
        const ys = [top, top * 0.62, top * 0.3];
        p.position.set(0, ys[p.userData.idx], p.userData.row);
        p.rotation.set(0, 0, 0);
        p.visible = !(oxerFront && p.userData.idx === 2);
      }
    }
  }

  /** Oberste Stange fällt herunter. */
  knock(n) {
    const jp = this.jumps.get(n);
    if (!jp || jp.knocked) return;
    jp.knocked = true;
    const top = jp.poles.filter((p) => p.userData.idx === 0).pop();
    jp.falling.push({ p: top, t: 0, y0: top.position.y, side: Math.random() < 0.5 ? -1 : 1 });
  }

  update(dt) {
    for (const jp of this.jumps.values()) {
      for (const f of jp.falling) {
        f.t = Math.min(1, f.t + dt * 1.6);
        const e = f.t * f.t;
        f.p.position.y = f.y0 + (0.05 - f.y0) * e;
        f.p.position.z = f.p.userData.row + 0.5 * f.t;
        f.p.rotation.z = f.side * 0.12 * f.t;
      }
    }
  }

  buildPaddockStuff() {
    // Heuraufe
    const rack = new THREE.Group();
    const parts = [];
    for (const x of [-0.85, 0.85]) for (const z of [-0.4, 0.4]) parts.push(boxGeo(0.1, 1.5, 0.1).translate(x, 0.75, z));
    for (const z of [-0.4, 0.4]) {
      parts.push(boxGeo(1.8, 0.1, 0.06).translate(0, 1.45, z));
      parts.push(boxGeo(1.8, 0.1, 0.06).translate(0, 0.5, z));
      for (let i = 0; i < 9; i++) parts.push(boxGeo(0.04, 0.95, 0.04).translate(-0.8 + i * 0.2, 0.98, z));
    }
    parts.push(boxGeo(1.8, 0.06, 0.86).translate(0, 0.48, 0));
    const roof = boxGeo(2.2, 0.08, 1.3, 2).rotateX(0.12).translate(0, 1.75, 0);
    rack.add(mesh(mergeGeometries(parts), this.mat.woodLight));
    rack.add(mesh(roof, this.mat.roofDark));
    this.rackHay = mesh(boxGeo(1.7, 0.9, 0.75, 1).translate(0, 0.45, 0), this.mat.hay);
    this.rackHay.position.y = 0.5;
    rack.add(this.rackHay);
    rack.position.set(HAYRACK.x, 0, HAYRACK.z);
    this.group.add(rack);
    // Wassertrog
    const trough = new THREE.Group();
    const tMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, metalness: 0.8, roughness: 0.45 });
    const tp = [
      boxGeo(2.0, 0.55, 0.05).translate(0, 0.28, -0.32), boxGeo(2.0, 0.55, 0.05).translate(0, 0.28, 0.32),
      boxGeo(0.05, 0.55, 0.66).translate(-1, 0.28, 0), boxGeo(0.05, 0.55, 0.66).translate(1, 0.28, 0),
      boxGeo(2.0, 0.05, 0.66).translate(0, 0.05, 0),
    ];
    trough.add(mesh(mergeGeometries(tp), tMat));
    this.troughWater = mesh(new THREE.PlaneGeometry(1.95, 0.6).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({
      color: 0x30454a, roughness: 0.02, metalness: 0, transmission: 0, clearcoat: 1,
    }), { cast: false });
    trough.add(this.troughWater);
    trough.position.set(TROUGH.x, 0, TROUGH.z);
    this.group.add(trough);
  }

  /** Füllstände von Raufe (0..100) und Trog (0..100) anzeigen. */
  setLevels(rack, trough) {
    const r = Math.max(0.02, rack / 100);
    this.rackHay.scale.y = r;
    this.rackHay.visible = rack > 1;
    this.troughWater.position.y = 0.08 + (trough / 100) * 0.42;
    this.troughWater.visible = trough > 1;
  }

  buildProps() {
    const r = rng(17);
    // Rundballen (in Folie) am Feldrand
    const round = new THREE.CylinderGeometry(0.75, 0.75, 1.2, 24).rotateZ(Math.PI / 2);
    const wrapMat = new THREE.MeshStandardMaterial({ color: 0xe9ebe6, roughness: 0.28, metalness: 0 });
    const spots = [[-70, -40], [-68.5, -41.6], [-71, -38], [80, -30], [81.6, -30.4], [55, 60], [-90, 50], [-88.6, 51]];
    const parts = spots.map(([x, z]) => placed(round, x, 0.75 + terrainHeight(x, z), z, r() * 3));
    this.group.add(mesh(mergeGeometries(parts), wrapMat));
    // Aufsteigehilfe am Reitplatz
    const block = [boxGeo(0.8, 0.25, 0.5).translate(0, 0.125, 0), boxGeo(0.8, 0.25, 0.25).translate(0, 0.375, -0.12)];
    const bg = mergeGeometries(block);
    bg.translate(ARENA.x0 - 2.5, 0, ARENA.z0 + 3.2);
    this.group.add(mesh(bg, this.mat.green));
    // Hoflaternen
    for (const [x, z] of [[-14, -2], [14, -2]]) {
      const g = new THREE.Group();
      g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 8).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({ color: 0x1d2a24, metalness: 0.6, roughness: 0.4 })));
      g.position.set(x, 0, z);
      this.group.add(g);
      this.lamp(g, 0, 3.3, 0);
    }
    // Schubkarre am Stall
    const wb = new THREE.Group();
    wb.add(mesh(new THREE.CylinderGeometry(0.45, 0.3, 0.35, 12, 1, true).translate(0, 0.55, 0), new THREE.MeshStandardMaterial({ color: 0x2a6a3a, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.4 })));
    wb.add(mesh(new THREE.TorusGeometry(0.17, 0.06, 8, 16).rotateY(Math.PI / 2).translate(0, 0.2, 0.55), this.mat.dark));
    for (const s of [-1, 1]) wb.add(mesh(boxGeo(0.04, 0.04, 1.5).rotateX(-0.25).translate(s * 0.25, 0.5, -0.3), this.mat.beam));
    wb.position.set(-16.5, 0, -14.5);
    wb.rotation.y = 0.6;
    this.group.add(wb);
  }
}
