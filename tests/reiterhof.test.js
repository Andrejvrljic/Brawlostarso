// Tests für das Reiterhof-Spiel „Lindenhof“ (nur Logik, keine Grafik).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAITS, COATS, newGame, tickHorse, jumpOutcome, idealTakeoff, scoreRound, rank, rivalResults,
  CLASSES, courseLength, allowedTime, buy, giveOats, canSaddle, canMount, sleep, serialize, deserialize,
  takeHay, fillRack, fillBucket, pourTrough, paddockFeeding, maxGaitFor, formatClock,
} from '../reiterhof/src/sim.js';
import {
  COURSE, ARENA, PADDOCK, BUILDINGS, buildColliders, resolveCircle, inRect, terrainHeight,
  PLAYER_SPAWN, HORSE_SPAWN, jumpSegment, JUMP_WIDTH, SPOTS, START_LINE, FINISH_LINE,
} from '../reiterhof/src/layout.js';
import { rng } from '../reiterhof/src/math.js';

test('Gangarten: jede hat Fußfolge für alle vier Beine und wird schneller', () => {
  for (let i = 0; i < GAITS.length; i++) {
    const g = GAITS[i];
    assert.deepEqual(Object.keys(g.phases).sort(), ['LF', 'LH', 'RF', 'RH']);
    if (i > 0) assert.ok(g.speed > GAITS[i - 1].speed, g.id);
  }
  // Trab ist ein Zweitakt: diagonale Beinpaare (fast) gleichzeitig
  const trot = GAITS.find((g) => g.id === 'trot').phases;
  assert.ok(Math.abs(trot.LH - trot.RF) < 0.05 && Math.abs(trot.RH - trot.LF) < 0.05);
});

test('Fellfarben haben gültige Hex-Farben', () => {
  for (const c of COATS) {
    for (const k of ['body', 'mane']) assert.match(c[k], /^#[0-9a-f]{6}$/i);
  }
});

test('Ohne Pflege werden Bedürfnisse schlechter, alles bleibt in 0..100', () => {
  const s = newGame();
  const h = s.horse;
  const before = { food: h.food, water: h.water };
  for (let i = 0; i < 2000; i++) tickHorse(h, 1, { activity: 'ridden', gait: 'gallop' });
  assert.ok(h.food < before.food && h.water < before.water);
  for (const k of ['food', 'water', 'clean', 'energy', 'mood', 'bond']) {
    assert.ok(h[k] >= 0 && h[k] <= 100, `${k}=${h[k]}`);
  }
  assert.equal(h.energy, 0);
  assert.equal(maxGaitFor(h), 'walk');
});

test('Ausruhen bringt Kraft zurück', () => {
  const h = newGame().horse;
  h.energy = 10;
  for (let i = 0; i < 60; i++) tickHorse(h, 1, { activity: 'idle' });
  assert.ok(h.energy > 20);
});

test('Satteln nur sauber, Reiten nur gesattelt', () => {
  const h = newGame().horse;
  h.clean = 10;
  assert.equal(canSaddle(h).ok, false);
  assert.equal(canMount(h).ok, false);
  h.clean = 80;
  assert.equal(canSaddle(h).ok, true);
  h.saddled = true;
  assert.equal(canMount(h).ok, true);
});

test('Kraftfutter höchstens zweimal am Tag', () => {
  const s = newGame();
  s.inv.oats = 5;
  assert.equal(giveOats(s).ok, true);
  assert.equal(giveOats(s).ok, true);
  assert.equal(giveOats(s).ok, false);
  sleep(s);
  assert.equal(giveOats(s).ok, true);
});

test('Heu und Wasser: holen, bringen, Pferd frisst und trinkt', () => {
  const s = newGame();
  s.rack = 0;
  s.trough = 0;
  s.horse.food = 20;
  s.horse.water = 20;
  assert.equal(fillRack(s).ok, false);
  assert.equal(takeHay(s).ok, true);
  assert.equal(fillRack(s).ok, true);
  assert.equal(s.rack, 100);
  assert.equal(fillBucket(s).ok, true);
  assert.equal(pourTrough(s).ok, true);
  assert.equal(s.trough, 50);
  for (let i = 0; i < 30; i++) paddockFeeding(s, 1, { rack: true });
  for (let i = 0; i < 30; i++) paddockFeeding(s, 1, { trough: true });
  assert.ok(s.horse.food > 40 && s.horse.water > 40);
  assert.ok(s.rack < 100 && s.trough < 50);
});

test('Schlafen: nächster Tag 7 Uhr, Pferd ausgeruht', () => {
  const s = newGame();
  s.minute = 22 * 60;
  s.horse.energy = 5;
  sleep(s);
  assert.equal(s.day, 2);
  assert.equal(formatClock(s.minute), '07:00');
  assert.equal(s.horse.energy, 100);
});

test('Hofladen: Geld wird abgezogen, zu teuer geht nicht', () => {
  const s = newGame();
  s.money = 10;
  assert.equal(buy(s, 'hay').ok, true);
  assert.equal(s.money, 4);
  assert.equal(buy(s, 'oats').ok, false);
  assert.equal(s.money, 4);
});

test('Springen: guter Absprung im Galopp ist sicherer als im Trab mit schlechtem Absprung', () => {
  const horse = { ...newGame().horse, mood: 100, bond: 100, energy: 100, jumping: 60 };
  const h = 0.85;
  const good = jumpOutcome({ takeoff: idealTakeoff(h), gait: 'canter', height: h, horse, rand: () => 0.99 });
  const bad = jumpOutcome({ takeoff: idealTakeoff(h) + 1.4, gait: 'trot', height: h, horse, rand: () => 0.99 });
  assert.ok(good.pKnock < bad.pKnock);
  assert.equal(jumpOutcome({ takeoff: 2, gait: 'halt', height: h, horse }).result, 'refuse');
});

test('Wertung: Fehler und Zeitfehler, zwei Verweigerungen = ausgeschieden', () => {
  assert.deepEqual(scoreRound({ knocks: 1, refusals: 0, time: 52.2, allowed: 50 }).penalties, 4 + 3);
  assert.equal(scoreRound({ knocks: 0, refusals: 2, time: 40, allowed: 50 }).eliminated, true);
  const ranked = rank([
    { name: 'a', penalties: 4, time: 30, eliminated: false },
    { name: 'b', penalties: 0, time: 50, eliminated: false },
    { name: 'c', penalties: Infinity, time: 10, eliminated: true },
    { name: 'd', penalties: 0, time: 45, eliminated: false },
  ]);
  assert.deepEqual(ranked.map((r) => r.name), ['d', 'b', 'a', 'c']);
  const rivals = rivalResults(CLASSES[0], 50, 42);
  assert.equal(rivals.length, 7);
  assert.equal(new Set(rivals.map((r) => r.name)).size, 7);
});

test('Erlaubte Zeit für den Parcours ist sinnvoll', () => {
  const t = allowedTime(courseLength(COURSE));
  assert.ok(t > 20 && t < 120, `t=${t}`);
});

test('Parcours: alle Sprünge liegen mit Platz im Reitplatz und überschneiden sich nicht', () => {
  for (const j of COURSE) {
    const s = jumpSegment(j);
    assert.ok(inRect(s.ax, s.az, ARENA, 3) && inRect(s.bx, s.bz, ARENA, 3), `Sprung ${j.n}`);
    for (const k of COURSE) {
      if (k !== j) assert.ok(Math.hypot(j.x - k.x, j.z - k.z) > JUMP_WIDTH + 4, `${j.n}/${k.n}`);
    }
  }
  for (const L of [START_LINE, FINISH_LINE]) {
    assert.ok(inRect(L.ax, L.az, ARENA) && inRect(L.bx, L.bz, ARENA));
  }
});

test('Spawns und Aktionsorte sind frei und auf ebenem Boden', () => {
  const col = buildColliders();
  for (const p of [PLAYER_SPAWN, HORSE_SPAWN, ...Object.values(SPOTS)]) {
    const r = resolveCircle(p.x, p.z, 0.3, col);
    assert.ok(Math.hypot(r.x - p.x, r.z - p.z) < 0.01, `${p.name ?? ''} ${p.x},${p.z}`);
    assert.ok(Math.abs(terrainHeight(p.x, p.z)) < 0.5);
  }
  assert.ok(inRect(HORSE_SPAWN.x, HORSE_SPAWN.z, PADDOCK));
});

test('Zäune halten auf, durch das Tor kommt man durch', () => {
  const col = buildColliders();
  // gegen den Koppelzaun laufen
  let p = { x: PADDOCK.x1 - 2, z: 25 };
  for (let i = 0; i < 100; i++) p = resolveCircle(p.x + 0.1, p.z, 0.5, col);
  assert.ok(p.x < PADDOCK.x1, 'Zaun hält nicht');
  // durchs Tor (Ostseite, z 8..12)
  p = { x: PADDOCK.x1 - 2, z: 10 };
  for (let i = 0; i < 100; i++) p = resolveCircle(p.x + 0.1, p.z, 0.5, col);
  assert.ok(p.x > PADDOCK.x1 + 2, 'Tor ist zu');
});

test('Gebäude sind nicht betretbar', () => {
  const col = buildColliders();
  const b = BUILDINGS.stable;
  const p = resolveCircle(b.x + 0.5, b.z + 0.3, 0.4, col);
  assert.ok(!(Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.z - b.z) < b.d / 2));
});

test('Sprung blockiert ohne Absprung, beim Springen nicht', () => {
  const col = buildColliders();
  const j = COURSE[0]; // Reitrichtung +x
  let p = { x: j.x - 3, z: j.z };
  let hit = null;
  for (let i = 0; i < 60; i++) {
    const r = resolveCircle(p.x + 0.1, p.z, 0.6, col);
    p = r;
    hit = hit ?? r.hitJump;
  }
  assert.equal(hit, j.n);
  assert.ok(p.x < j.x);
  p = { x: j.x - 3, z: j.z };
  for (let i = 0; i < 60; i++) p = resolveCircle(p.x + 0.1, p.z, 0.6, col, { ignoreJump: j.n });
  assert.ok(p.x > j.x + 2);
});

test('Gelände: Hof ist eben, außen gibt es Hügel', () => {
  assert.ok(Math.abs(terrainHeight(0, 0)) < 0.01);
  assert.ok(Math.abs(terrainHeight(50, 20)) < 0.01);
  const r = rng(3);
  let maxH = 0;
  for (let i = 0; i < 400; i++) {
    const a = r() * Math.PI * 2;
    maxH = Math.max(maxH, terrainHeight(Math.cos(a) * 240, Math.sin(a) * 240));
  }
  assert.ok(maxH > 10);
});

test('Spielstand: speichern und laden', () => {
  const s = newGame({ horse: { name: 'Sturmwind', coat: 'rappe' } });
  s.money = 321;
  const back = deserialize(serialize(s));
  assert.equal(back.money, 321);
  assert.equal(back.horse.name, 'Sturmwind');
  assert.equal(deserialize('kaputt'), null);
  assert.equal(deserialize('{"version":99}'), null);
});
