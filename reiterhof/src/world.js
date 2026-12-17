// Szene, Himmel, Sonne, Tageszeit, Gelände mit Bodentexturen.
import * as THREE from '../vendor/three.bundle.js';
import { terrainHeight, ARENA, PATHS, YARD, HAYRACK, TROUGH, PADDOCK } from './layout.js';
import { clamp, lerp, smoothstep, noise2 } from './math.js';
import * as TX from './textures.js';

export const QUALITY = {
  low: { shadow: 1024, grass: 0.3, pixelRatio: 1, trees: 0.6, antialias: false },
  medium: { shadow: 2048, grass: 0.65, pixelRatio: 1.25, trees: 0.85, antialias: true },
  high: { shadow: 4096, grass: 1, pixelRatio: 2, trees: 1, antialias: true },
};

export function createRenderer(canvas, q) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: q.antialias, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  TX.setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  return renderer;
}

// Splat-Karte: welche Bodenart wo liegt (R = Erde/Weg, G = Sand)
export const SPLAT = { x0: -150, z0: -140, size: 300, res: 1024 };

function makeSplat() {
  const { res, size, x0, z0 } = SPLAT;
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const ctx = c.getContext('2d');
  const k = res / size;
  const X = (x) => (x - x0) * k, Z = (z) => (z - z0) * k;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, res, res);
  ctx.globalCompositeOperation = 'lighter';
  // Wege
  ctx.filter = 'blur(2px)';
  ctx.strokeStyle = '#ff0000';
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const p of PATHS) {
    ctx.lineWidth = p.w * k;
    ctx.beginPath();
    p.pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z))));
    ctx.stroke();
  }
  // Hof
  ctx.fillStyle = '#ff0000';
  ctx.beginPath();
  ctx.roundRect(X(YARD.x0), Z(YARD.z0 - 14), (YARD.x1 - YARD.x0) * k, (YARD.z1 - YARD.z0 + 14) * k, 4 * k);
  ctx.fill();
  // ausgetretene Stellen
  for (const p of [HAYRACK, TROUGH, { x: PADDOCK.x1, z: 10 }, { x: ARENA.x0, z: 9.5 }]) {
    const g = ctx.createRadialGradient(X(p.x), Z(p.z), 0, X(p.x), Z(p.z), 5 * k);
    g.addColorStop(0, 'rgba(230,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(X(p.x) - 6 * k, Z(p.z) - 6 * k, 12 * k, 12 * k);
  }
  // Reitplatz (Sand)
  ctx.filter = 'blur(1px)';
  ctx.fillStyle = '#00ff00';
  ctx.fillRect(X(ARENA.x0 - 0.2), Z(ARENA.z0 - 0.2), (ARENA.x1 - ARENA.x0 + 0.4) * k, (ARENA.z1 - ARENA.z0 + 0.4) * k);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';
  // ausgefranste Ränder mit Rauschen
  const img = ctx.getImageData(0, 0, res, res);
  const d = img.data;
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const i = (y * res + x) * 4;
      if (d[i] > 0 && d[i] < 250) {
        const n = noise2(x * 0.08, y * 0.08) * 0.8 + noise2(x * 0.4, y * 0.4) * 0.4;
        d[i] = clamp((d[i] / 255 - 0.5) * 2.2 + 0.5 + (n - 0.6) * 0.9, 0, 1) * 255;
      }
      d[i + 2] = noise2(x * 0.02, y * 0.02) * 255; // B = großflächige Farbvariation
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return { tex, data: d };
}

/** Bodenart aus der Splat-Karte lesen (für Gras-Verteilung und Hufgeräusche). */
export function sampleSplat(splat, x, z) {
  const { res, size, x0, z0 } = SPLAT;
  const px = Math.floor(((x - x0) / size) * res), pz = Math.floor(((z - z0) / size) * res);
  if (px < 0 || pz < 0 || px >= res || pz >= res) return { dirt: 0, sand: 0 };
  const i = (pz * res + px) * 4;
  return { dirt: splat.data[i] / 255, sand: splat.data[i + 1] / 255 };
}

function makeTerrain(tex, splat) {
  const size = 1400, seg = 320;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  geo.translate(4, 0, 8);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)));
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      grassMap: { value: tex.grass },
      dirtMap: { value: tex.dirt },
      sandMap: { value: tex.sand },
      noiseMap: { value: tex.noise },
      splatMap: { value: splat.tex },
      splatOrigin: { value: new THREE.Vector2(SPLAT.x0, SPLAT.z0) },
      splatSize: { value: SPLAT.size },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
uniform sampler2D grassMap, dirtMap, sandMap, noiseMap, splatMap;
uniform vec2 splatOrigin;
uniform float splatSize;`)
      .replace('#include <map_fragment>', `
vec2 wuv = vWPos.xz;
vec4 sp = texture2D(splatMap, (wuv - splatOrigin) / splatSize);
float macro = texture2D(noiseMap, wuv / 140.0).r;
float macro2 = texture2D(noiseMap, wuv / 37.0 + 0.3).r;
vec3 g = texture2D(grassMap, wuv / 3.2).rgb;
vec3 g2 = texture2D(grassMap, wuv / 17.0).rgb;
g = mix(g, g2, 0.4);
g *= mix(vec3(0.82, 0.9, 0.72), vec3(1.12, 1.05, 0.9), macro) * (0.85 + macro2 * 0.3);
vec3 d = texture2D(dirtMap, wuv / 2.6).rgb * (0.85 + macro2 * 0.25);
vec3 s = texture2D(sandMap, wuv / 3.0).rgb;
float dm = sp.r;
float sm = sp.g;
vec3 col = mix(g, d, dm);
col = mix(col, s, sm);
diffuseColor.rgb *= col;
`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.97, 0.88, sp.g);');
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Sterne für die Nacht. */
function makeStars() {
  const n = 1500, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * r * 4000, Math.abs(u) * 4000 + 100, Math.sin(a) * r * 4000], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  return new THREE.Points(g, m);
}

export class World {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.q = quality;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 5000);
    this.tex = {
      grass: TX.grassTexture(), dirt: TX.dirtTexture(), sand: TX.sandTexture(), noise: TX.noiseTexture(),
      hair: TX.hairTexture(), coatNormal: TX.coatNormal(), hay: TX.hayTexture(),
    };
    this.splat = makeSplat();
    this.terrain = makeTerrain(this.tex, this.splat);
    this.scene.add(this.terrain);

    // Himmel
    this.sky = new THREE.Sky();
    this.sky.scale.setScalar(4000);
    const su = this.sky.material.uniforms;
    su.turbidity.value = 4.5;
    su.rayleigh.value = 1.4;
    su.mieCoefficient.value = 0.004;
    su.mieDirectionalG.value = 0.82;
    this.scene.add(this.sky);
    this.stars = makeStars();
    this.scene.add(this.stars);

    // Licht
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(quality.shadow, quality.shadow);
    const S = 38;
    Object.assign(sh.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 400 });
    sh.bias = -0.0004;
    sh.normalBias = 0.03; // verhindert Schattenakne auf Gesicht und Fell
    sh.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbcd4ff, 0x4d5a2e, 0.5);
    this.scene.add(this.hemi);
    this.scene.fog = new THREE.Fog(0xbfd2e6, 90, 700);

    // Umgebungslicht (Spiegelungen, indirektes Licht) aus dem Himmel
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Sky();
    this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    this.envRT = null;
    this.lastEnvMinute = -999;
    this.sunDir = new THREE.Vector3();
    this.lamps = [];
  }

  /** Lampen (nachts an). */
  addLamp(light, bulb) { this.lamps.push({ light, bulb }); }

  /** Sonnenstand und Licht für eine Uhrzeit (Minuten). */
  setTime(minute, focus) {
    const m = ((minute % 1440) + 1440) % 1440;
    // Sommer in Deutschland: Sonnenaufgang ~5:30, Untergang ~21:30, höchster Stand ~13:30
    const rise = 330, set = 1290;
    const dayT = (m - rise) / (set - rise);
    const elev = Math.sin(Math.PI * clamp(dayT, -0.25, 1.25)) * 58; // Grad
    const az = lerp(115, -115, clamp(dayT, -0.2, 1.2)); // Osten (+x) -> Süden (+z) -> Westen (-x)
    const phi = THREE.MathUtils.degToRad(90 - elev), theta = THREE.MathUtils.degToRad(az);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    // In unserer Welt ist Norden -z, Osten +x, Süden +z
    const sd = this.sunDir;
    const dir = new THREE.Vector3(sd.x, sd.y, sd.z);
    this.sky.material.uniforms.sunPosition.value.copy(dir);
    const day = smoothstep(-4, 8, elev); // 0 Nacht .. 1 Tag
    const golden = smoothstep(18, 2, elev) * smoothstep(-5, 2, elev);
    // Sonne / Mond
    const sunColor = new THREE.Color().setRGB(1, lerp(0.96, 0.62, golden), lerp(0.9, 0.38, golden));
    if (elev > -2) {
      this.sun.color.copy(sunColor);
      this.sun.intensity = 3.0 * smoothstep(-2, 10, elev);
      this.sun.position.copy(focus).addScaledVector(dir, 150);
    } else {
      // Mondlicht
      this.sun.color.setRGB(0.55, 0.65, 0.95);
      this.sun.intensity = 0.3;
      const moon = new THREE.Vector3(-dir.x, Math.max(0.4, -dir.y), -dir.z).normalize();
      this.sun.position.copy(focus).addScaledVector(moon, 150);
    }
    // Schattenkamera auf Texel einrasten (kein Flimmern)
    const texel = (2 * 38) / this.q.shadow;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.sub(focus).add(this.sun.target.position);
    this.sun.target.updateMatrixWorld();

    this.hemi.intensity = lerp(0.2, 0.75, day);
    this.hemi.color.setRGB(lerp(0.25, 0.74, day), lerp(0.3, 0.83, day), lerp(0.5, 1, day));
    this.renderer.toneMappingExposure = lerp(0.95, 0.5, day);
    // Nebel in Horizontfarbe
    const fogDay = new THREE.Color(0xc3d5e8), fogGold = new THREE.Color(0xe8b98f), fogNight = new THREE.Color(0x0b1020);
    const fog = fogNight.clone().lerp(fogDay, day).lerp(fogGold, golden * 0.7);
    this.scene.fog.color.copy(fog);
    this.stars.material.opacity = 1 - smoothstep(-8, 2, elev);
    this.scene.environmentIntensity = lerp(0.16, 0.6, day);
    for (const { light, bulb } of this.lamps) {
      const on = 1 - smoothstep(-2, 6, elev);
      light.intensity = on * 18;
      light.visible = on > 0.01;
      if (bulb) bulb.material.emissiveIntensity = on * 3;
    }
    this.elev = elev;
    // Umgebungskarte gelegentlich neu berechnen
    if (Math.abs(minute - this.lastEnvMinute) > 20) {
      this.lastEnvMinute = minute;
      const eu = this.envSky.material.uniforms;
      for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) eu[k].value = this.sky.material.uniforms[k].value;
      eu.sunPosition.value.copy(dir);
      if (elev < -2) eu.sunPosition.value.set(0, -0.05, 1); // Dämmerung statt Schwarz
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}
