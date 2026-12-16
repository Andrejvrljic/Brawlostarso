// Alle spielbaren Kämpfer. Einen neuen Kämpfer hinzufügen = ein neues Objekt in FIGHTERS.
// Siehe CONTRIBUTING.md für eine Schritt-für-Schritt-Anleitung.
//
// Angriffsarten (attack.kind):
//   'shot'   – ein einzelnes Projektil
//   'burst'  – mehrere Projektile kurz hintereinander (shots, interval)
//   'spread' – mehrere Projektile gleichzeitig im Fächer (count, angle)
//   'lob'    – Wurfgeschoss über Wände hinweg, explodiert am Ziel (radius, flight)
//
// Super-Arten (super.kind):
//   'ring'    – Projektile in alle Richtungen
//   'charge'  – Ansturm nach vorne, schubst Gegner weg und kann Kisten zerstören
//   'beam'    – sofortiger Laserstrahl, durchdringt Gegner
//   'lob'     – großes Wurfgeschoss (wie attack 'lob')
//
// superCost = Schaden, den man austeilen muss, bis die Super voll ist.
// stats = nur für die Anzeige im Menü (1 bis 5).

import { circle, roundRectPath, starPath } from './draw.js';

function eyes(ctx, r, aim, opts = {}) {
  const ex = Math.cos(aim), ey = Math.sin(aim);
  const px = -ey, py = ex;
  const off = r * (opts.forward ?? 0.38);
  const spread = r * (opts.spread ?? 0.34);
  const size = r * (opts.size ?? 0.23);
  for (const s of [-1, 1]) {
    const x = ex * off + px * spread * s;
    const y = ey * off + py * spread * s;
    ctx.fillStyle = '#fff';
    circle(ctx, x, y, size);
    ctx.fillStyle = opts.pupil ?? '#1a1a2e';
    circle(ctx, x + ex * size * 0.4, y + ey * size * 0.4, size * 0.55);
  }
}

function drawFunke(ctx, r, aim, t) {
  ctx.save();
  ctx.rotate(t * 2.5);
  ctx.fillStyle = '#ff8a00';
  starPath(ctx, 0, 0, 9, r * 1.18, r * 0.72);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#ffd23f';
  circle(ctx, 0, 0, r * 0.84);
  ctx.fillStyle = '#fff1a8';
  circle(ctx, -r * 0.28, -r * 0.3, r * 0.3);
  eyes(ctx, r * 0.9, aim);
}

function drawBrocken(ctx, r, aim) {
  ctx.fillStyle = '#7d5f49';
  roundRectPath(ctx, -r, -r, r * 2, r * 2, r * 0.45);
  ctx.fill();
  ctx.fillStyle = '#a3836a';
  roundRectPath(ctx, -r * 0.82, -r * 0.86, r * 1.64, r * 1.3, r * 0.35);
  ctx.fill();
  ctx.strokeStyle = '#5a4334';
  ctx.lineWidth = Math.max(1.5, r * 0.08);
  ctx.beginPath();
  ctx.moveTo(-r * 0.55, r * 0.7);
  ctx.lineTo(-r * 0.2, r * 0.25);
  ctx.lineTo(-r * 0.4, -r * 0.05);
  ctx.stroke();
  ctx.fillStyle = '#6abf4b';
  circle(ctx, r * 0.5, -r * 0.78, r * 0.28);
  circle(ctx, r * 0.18, -r * 0.88, r * 0.22);
  // Fäuste
  const ex = Math.cos(aim), ey = Math.sin(aim);
  ctx.fillStyle = '#5f4838';
  for (const s of [-1, 1]) circle(ctx, ex * r * 0.75 - ey * r * 0.85 * s, ey * r * 0.75 + ex * r * 0.85 * s, r * 0.32);
  eyes(ctx, r, aim, { size: 0.2 });
}

function drawLyra(ctx, r, aim, t) {
  // Antenne
  ctx.strokeStyle = '#d1c4ff';
  ctx.lineWidth = Math.max(2, r * 0.12);
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.6);
  ctx.quadraticCurveTo(r * 0.1, -r * 1.2, r * 0.35, -r * 1.35);
  ctx.stroke();
  ctx.fillStyle = `rgba(95, 242, 255, ${0.6 + 0.4 * Math.sin(t * 6)})`;
  circle(ctx, r * 0.35, -r * 1.35, r * 0.2);
  // Körper
  ctx.fillStyle = '#6a3df0';
  circle(ctx, 0, 0, r);
  ctx.fillStyle = '#9673ff';
  circle(ctx, -r * 0.25, -r * 0.3, r * 0.5);
  // Visier zeigt in Zielrichtung
  ctx.save();
  ctx.rotate(aim);
  ctx.fillStyle = '#1d1340';
  roundRectPath(ctx, r * 0.12, -r * 0.62, r * 0.7, r * 1.24, r * 0.3);
  ctx.fill();
  ctx.fillStyle = '#5ff2ff';
  roundRectPath(ctx, r * 0.3, -r * 0.46, r * 0.36, r * 0.92, r * 0.16);
  ctx.fill();
  ctx.restore();
}

function drawKessel(ctx, r, aim, t) {
  // Henkel
  ctx.strokeStyle = '#2f3d44';
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.beginPath();
  ctx.arc(0, -r * 0.15, r * 0.95, Math.PI * 1.12, Math.PI * 1.88);
  ctx.stroke();
  // Topf
  ctx.fillStyle = '#455a64';
  circle(ctx, 0, 0, r);
  ctx.fillStyle = '#62757f';
  circle(ctx, -r * 0.3, -r * 0.3, r * 0.42);
  // brodelnde Brühe
  ctx.fillStyle = '#7cff6b';
  circle(ctx, 0, -r * 0.08, r * 0.62);
  for (let i = 0; i < 3; i++) {
    const phase = (t * 1.4 + i / 3) % 1;
    ctx.fillStyle = `rgba(210, 255, 190, ${1 - phase})`;
    circle(ctx, Math.cos(i * 2.1) * r * 0.3, -r * 0.08 - phase * r * 0.45 + Math.sin(i * 2.1) * r * 0.2, r * 0.14 * (1 - phase * 0.6));
  }
  eyes(ctx, r, aim, { forward: 0.6, size: 0.18, spread: 0.3 });
}

export const FIGHTERS = [
  {
    id: 'funke',
    name: 'Funke',
    role: 'Flitzer',
    desc: 'Schnell und flink. Feuert Salven aus drei Blitzen. Super: ein Blitzring in alle Richtungen.',
    color: '#ffd23f',
    hp: 2800, speed: 262, radius: 19,
    ammo: 3, reload: 0.95, cooldown: 0.3,
    attack: { kind: 'burst', shots: 3, interval: 0.07, damage: 320, speed: 950, range: 450, spread: 0.05, size: 6, look: 'bolt', sound: 'shoot' },
    super: { kind: 'ring', bullets: 14, damage: 420, speed: 720, range: 380, size: 8, look: 'bolt', aiRange: 260 },
    superCost: 2300,
    stats: { hp: 2, speed: 5, damage: 2, range: 3 },
    draw: drawFunke,
  },
  {
    id: 'brocken',
    name: 'Brocken',
    role: 'Panzer',
    desc: 'Viel Leben, kurze Reichweite. Schleudert einen Fächer aus Steinen. Super: Ansturm, der Gegner wegschubst und Kisten zertrümmert.',
    color: '#a3836a',
    hp: 5200, speed: 228, radius: 23,
    ammo: 3, reload: 1.5, cooldown: 0.45,
    attack: { kind: 'spread', count: 5, angle: 0.55, damage: 320, speed: 820, range: 300, size: 7, look: 'rock', sound: 'shotgun' },
    super: { kind: 'charge', distance: 360, speed: 950, damage: 1300, knock: 140, breaksCrates: true, aiRange: 320, aiNeedsLos: true },
    superCost: 3000,
    stats: { hp: 5, speed: 3, damage: 4, range: 1 },
    draw: drawBrocken,
  },
  {
    id: 'lyra',
    name: 'Lyra',
    role: 'Scharfschützin',
    desc: 'Trifft aus großer Entfernung hart, hält aber wenig aus. Super: ein Laserstrahl, der alle Gegner in einer Linie trifft.',
    color: '#8f6bff',
    hp: 2600, speed: 232, radius: 19,
    ammo: 3, reload: 1.9, cooldown: 0.5,
    attack: { kind: 'shot', damage: 1100, speed: 1400, range: 660, size: 7, look: 'laser', sound: 'snipe' },
    super: { kind: 'beam', damage: 1900, range: 950, width: 26, aiRange: 850, aiNeedsLos: true },
    superCost: 2600,
    stats: { hp: 1, speed: 3, damage: 4, range: 5 },
    draw: drawLyra,
  },
  {
    id: 'kessel',
    name: 'Kessel',
    role: 'Werfer',
    desc: 'Wirft brodelnde Tränke über Wände. Super: eine Riesenblase, die explodiert und Kisten sprengt.',
    color: '#7cff6b',
    hp: 3000, speed: 230, radius: 20,
    ammo: 3, reload: 1.7, cooldown: 0.5,
    attack: { kind: 'lob', damage: 1000, radius: 66, range: 430, flight: 0.75, sound: 'lob' },
    super: { kind: 'lob', damage: 1700, radius: 130, range: 480, flight: 0.9, breaksCrates: true, big: true, aiRange: 470 },
    superCost: 2400,
    stats: { hp: 2, speed: 3, damage: 3, range: 4 },
    draw: drawKessel,
  },
];

export function getFighter(id) {
  return FIGHTERS.find((f) => f.id === id) ?? FIGHTERS[0];
}
