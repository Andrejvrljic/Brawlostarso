// Spiellogik ohne Grafik: Bedürfnisse des Pferdes, Zeit, Geld, Turniere.
// Kein three.js hier – wird in Node getestet.
import { clamp, rng } from './math.js';

// 1 echte Sekunde = 1 Spielminute -> ein Tag dauert 24 Minuten.
export const GAME_MINUTES_PER_SECOND = 1;
export const DAY_START = 7 * 60;

// ---------- Gangarten ----------
// phases: wann im Bewegungszyklus der jeweilige Huf aufsetzt (0..1).
// duty: Anteil des Zyklus, in dem der Huf am Boden ist.
// L/R = links/rechts, F = vorne, H = hinten. Galopp ist Rechtsgalopp.
export const GAITS = [
  { id: 'halt', name: 'Halt', speed: 0, freq: 0, duty: 1, bob: 0, drain: -0.25,
    phases: { LF: 0, RF: 0, LH: 0, RH: 0 } },
  { id: 'walk', name: 'Schritt', speed: 1.7, freq: 0.95, duty: 0.64, bob: 0.018, drain: -0.12,
    phases: { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 } },
  { id: 'trot', name: 'Trab', speed: 3.7, freq: 1.45, duty: 0.44, bob: 0.045, drain: 0.12,
    phases: { LH: 0, RF: 0.02, RH: 0.5, LF: 0.52 } },
  { id: 'canter', name: 'Galopp', speed: 6.4, freq: 1.75, duty: 0.38, bob: 0.06, drain: 0.45,
    phases: { LH: 0, RH: 0.3, LF: 0.32, RF: 0.58 } },
  { id: 'gallop', name: 'Renngalopp', speed: 10.5, freq: 2.15, duty: 0.3, bob: 0.05, drain: 1.25,
    phases: { LH: 0, RH: 0.12, LF: 0.42, RF: 0.54 } },
];
export const gaitById = (id) => GAITS.find((g) => g.id === id) ?? GAITS[0];
export const gaitIndex = (id) => GAITS.findIndex((g) => g.id === id);

// ---------- Fellfarben ----------
// body/mane/points als Hex. points = Farbe der Beine unten (Braune haben schwarze Beine).
export const COATS = [
  { id: 'fuchs', name: 'Fuchs', body: '#8b4a22', mane: '#7a3b18', points: null, dapple: false },
  { id: 'brauner', name: 'Brauner', body: '#5b331d', mane: '#17110e', points: '#1c1512', dapple: false },
  { id: 'rappe', name: 'Rappe', body: '#1d1918', mane: '#121010', points: null, dapple: false },
  { id: 'schimmel', name: 'Apfelschimmel', body: '#bdb8ae', mane: '#d9d6d0', points: '#7d7a76', dapple: true },
  { id: 'falbe', name: 'Falbe', body: '#b79563', mane: '#2a2119', points: '#2a2119', dapple: false, stripe: true },
  { id: 'palomino', name: 'Palomino', body: '#c99b55', mane: '#efe6cf', points: null, dapple: false },
];
export const coatById = (id) => COATS.find((c) => c.id === id) ?? COATS[0];

export const MARKINGS = [
  { id: 'none', name: 'Keine Abzeichen', blaze: 0, socks: [0, 0, 0, 0] },
  { id: 'stern', name: 'Stern', blaze: 1, socks: [0, 0, 0, 0] },
  { id: 'blesse', name: 'Blesse', blaze: 2, socks: [0, 0, 0, 0] },
  { id: 'blesse-socken', name: 'Blesse + Socken hinten', blaze: 2, socks: [0, 0, 1, 1] },
  { id: 'stiefel', name: 'Schnippe + 4 Stiefel', blaze: 3, socks: [1, 1, 1.6, 1.6] },
];
export const markingById = (id) => MARKINGS.find((m) => m.id === id) ?? MARKINGS[0];

export const BREEDS = ['Hannoveraner', 'Trakehner', 'Holsteiner', 'Oldenburger', 'Deutsches Reitpony', 'Westfale'];

// ---------- Pferd ----------
export const NEEDS = [
  { key: 'food', name: 'Futter' },
  { key: 'water', name: 'Wasser' },
  { key: 'clean', name: 'Pflege' },
  { key: 'energy', name: 'Kraft' },
  { key: 'mood', name: 'Laune' },
  { key: 'bond', name: 'Vertrauen' },
];

export function createHorse({ name = 'Luna', coat = 'fuchs', marking = 'blesse', breed = 'Hannoveraner' } = {}) {
  return {
    name, coat, marking, breed,
    food: 75, water: 70, clean: 45, energy: 100, mood: 65, bond: 20,
    jumping: 8, fitness: 15,
    saddled: false,
    petCooldown: 0,
    oatsToday: 0,
  };
}

/**
 * Lässt Zeit vergehen. dt in Spielminuten.
 * ctx.activity: 'idle' | 'ridden' | 'led'
 * ctx.gait: Gangart-ID beim Reiten
 * ctx.grazing: steht auf Gras (Koppel) und grast
 */
export function tickHorse(h, dt, ctx = {}) {
  const ridden = ctx.activity === 'ridden';
  const gait = gaitById(ctx.gait ?? 'halt');
  h.food -= 0.07 * dt;
  h.water -= 0.1 * dt;
  h.clean -= (0.012 + (ridden ? 0.03 * gaitIndex(gait.id) : 0)) * dt;
  if (ctx.grazing) h.food += 0.05 * dt;

  if (ridden) {
    // gute Kondition = weniger anstrengend
    const fit = 1 - h.fitness / 220;
    const drain = gait.drain > 0 ? gait.drain * fit : gait.drain;
    h.energy -= drain * dt;
    if (gait.id === 'trot' || gait.id === 'canter') h.fitness += 0.006 * dt;
    if (gait.id === 'gallop') h.fitness += 0.01 * dt;
    h.water -= 0.03 * gaitIndex(gait.id) * dt; // Bewegung macht durstig
  } else {
    const hungry = h.food < 15 || h.water < 15;
    h.energy += (hungry ? 0.05 : 0.3) * dt;
  }
  // Laune folgt langsam dem Wohlbefinden
  const wellbeing = (h.food + h.water + h.clean + h.energy) / 4;
  const target = clamp(wellbeing * 0.8 + h.bond * 0.2, 0, 100);
  h.mood += (target - h.mood) * clamp(0.004 * dt, 0, 1);
  h.bond -= 0.002 * dt;
  h.petCooldown = Math.max(0, h.petCooldown - dt);
  clampHorse(h);
  return h;
}

export function clampHorse(h) {
  for (const { key } of NEEDS) h[key] = clamp(h[key], 0, 100);
  h.jumping = clamp(h.jumping, 0, 100);
  h.fitness = clamp(h.fitness, 0, 100);
}

/** Was das Pferd gerade am dringendsten braucht (für Hinweise). */
export function horseWish(h) {
  if (h.water < 30) return 'Dein Pferd hat Durst.';
  if (h.food < 30) return 'Dein Pferd hat Hunger.';
  if (h.energy < 20) return 'Dein Pferd ist erschöpft und braucht Ruhe.';
  if (h.clean < 30) return 'Dein Pferd ist schmutzig – Zeit zum Putzen.';
  if (h.mood < 35) return 'Dein Pferd ist schlecht gelaunt.';
  return null;
}

// ---------- Pflege-Aktionen (geben eine Meldung zurück) ----------
export function giveCarrot(state) {
  const h = state.horse;
  if (state.inv.carrot <= 0) return { ok: false, msg: 'Du hast keine Karotten mehr. Im Hofladen gibt es welche.' };
  state.inv.carrot--;
  h.food += 2;
  h.mood += 8;
  h.bond += 2.5;
  clampHorse(h);
  return { ok: true, msg: `${h.name} knabbert zufrieden die Karotte.` };
}

export function giveOats(state) {
  const h = state.horse;
  if (state.inv.oats <= 0) return { ok: false, msg: 'Kein Kraftfutter mehr. Im Hofladen gibt es welches.' };
  if (h.oatsToday >= 2) return { ok: false, msg: 'Mehr als zwei Portionen Kraftfutter am Tag sind ungesund.' };
  state.inv.oats--;
  h.oatsToday++;
  h.food += 18;
  h.energy += 15;
  h.mood += 4;
  clampHorse(h);
  return { ok: true, msg: `${h.name} frisst das Kraftfutter.` };
}

export function pet(state) {
  const h = state.horse;
  if (h.petCooldown > 0) return { ok: true, msg: `${h.name} stupst dich mit der Nase an.` };
  h.mood += 4;
  h.bond += 1.2;
  h.petCooldown = 15;
  clampHorse(h);
  return { ok: true, msg: `Du kraulst ${h.name} am Hals.` };
}

/** Putzen: wird jede Sekunde aufgerufen, solange man die Taste hält. */
export function brushTick(state, dt) {
  const h = state.horse;
  h.clean += 9 * dt;
  h.bond += 0.25 * dt;
  h.mood += 0.6 * dt;
  clampHorse(h);
  return h.clean >= 100;
}

export function canSaddle(h) {
  if (h.saddled) return { ok: false, msg: 'Das Pferd ist schon gesattelt.' };
  if (h.clean < 40) return { ok: false, msg: 'Erst putzen! Dreck unter dem Sattel scheuert.' };
  return { ok: true, msg: `Du sattelst ${h.name} und legst die Trense an.` };
}

export function canMount(h) {
  if (!h.saddled) return { ok: false, msg: 'Erst satteln.' };
  if (h.energy < 12) return { ok: false, msg: `${h.name} ist zu erschöpft zum Reiten.` };
  if (h.food < 8 || h.water < 8) return { ok: false, msg: `${h.name} muss erst fressen und trinken.` };
  return { ok: true, msg: 'Aufgesessen! W/S = Gangart, A/D = lenken, Leertaste = springen.' };
}

/** Höchste Gangart, die das Pferd gerade noch mitmacht. */
export function maxGaitFor(h) {
  if (h.energy < 6) return 'walk';
  if (h.energy < 18) return 'trot';
  if (h.energy < 35) return 'canter';
  return 'gallop';
}

// ---------- Springen ----------
/** Ideale Absprungentfernung vor einem Sprung (Meter). */
export const idealTakeoff = (height) => 0.9 + height * 1.2;

/**
 * Ergebnis eines Sprungversuchs.
 * takeoff = Abstand zum Sprung beim Absprung, gait = Gangart-ID, height in Metern.
 * Gibt {result: 'clear'|'knock'|'refuse', pKnock, pRefuse} zurück.
 */
export function jumpOutcome({ takeoff, gait, height, horse, rand = Math.random }) {
  const h = horse;
  let pRefuse = 0.02 + (1 - h.mood / 100) * 0.18 + (1 - h.bond / 100) * 0.1;
  if (h.energy < 20) pRefuse += 0.3;
  if (gait === 'walk') pRefuse += 0.5;
  if (gait === 'halt') pRefuse = 1;
  pRefuse += Math.max(0, height - 0.5 - h.jumping / 100) * 0.4;
  pRefuse = clamp(pRefuse, 0, 1);

  const err = Math.abs(takeoff - idealTakeoff(height));
  let pKnock = 0.03 + err * err * 0.35;
  pKnock += { walk: 0.5, trot: 0.18, canter: 0, gallop: 0.12 }[gait] ?? 0;
  pKnock += Math.max(0, height - 0.55 - (h.jumping / 100) * 0.75) * 0.9;
  if (h.energy < 30) pKnock += 0.12;
  pKnock = clamp(pKnock, 0, 0.95);

  if (rand() < pRefuse) return { result: 'refuse', pKnock, pRefuse };
  return { result: rand() < pKnock ? 'knock' : 'clear', pKnock, pRefuse };
}

/** Pferd lernt durch Springen. */
export function learnJump(h, result, height) {
  if (result === 'clear') h.jumping += 0.8 + height;
  else if (result === 'knock') h.jumping += 0.3;
  h.bond += result === 'clear' ? 0.4 : 0;
  h.energy -= 1.5 + height * 2;
  clampHorse(h);
}

// ---------- Turniere ----------
export const CLASSES = [
  { id: 'E', name: 'Springreiter-WB Klasse E', height: 0.6, fee: 15, prizes: [90, 60, 40], minJumping: 0 },
  { id: 'A', name: 'Springprüfung Klasse A*', height: 0.85, fee: 30, prizes: [220, 140, 90], minJumping: 20 },
  { id: 'L', name: 'Springprüfung Klasse L', height: 1.05, fee: 50, prizes: [450, 280, 170], minJumping: 45 },
  { id: 'M', name: 'Springprüfung Klasse M*', height: 1.25, fee: 90, prizes: [900, 560, 340], minJumping: 70 },
];
export const classById = (id) => CLASSES.find((c) => c.id === id);

/** Parcourslänge über alle Sprünge (Meter) mit 60 % Zuschlag für Wendungen und Anreiten. */
export function courseLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  return len * 1.6;
}

/** Erlaubte Zeit bei 350 m/min (wie bei echten Springen der Klassen E–L). */
export const allowedTime = (lengthM) => Math.ceil(lengthM / (350 / 60));

export function scoreRound({ knocks, refusals, time, allowed, eliminated = false }) {
  if (eliminated || refusals >= 2) return { eliminated: true, penalties: Infinity, time };
  const timeFaults = Math.max(0, Math.ceil(time - allowed));
  return { eliminated: false, penalties: knocks * 4 + refusals * 4 + timeFaults, timeFaults, time };
}

const RIVALS = [
  'Mia Lindner', 'Hannah Graf', 'Lea Sommer', 'Emma Brandt', 'Sophie Winkler', 'Clara Vogt',
  'Marie Kühn', 'Lina Petersen', 'Paula Hartmann', 'Jonas Ebert', 'Ben Albrecht', 'Ida Krause',
];

/** Erzeugt die Ergebnisse der anderen Reiterinnen und Reiter. */
export function rivalResults(cls, allowed, seed) {
  const r = rng(seed);
  const names = [...RIVALS].sort(() => r() - 0.5).slice(0, 7);
  const lvl = CLASSES.indexOf(cls);
  return names.map((name) => {
    const x = r();
    let res;
    if (x < 0.06) res = { eliminated: true, penalties: Infinity };
    else {
      const knocks = x < 0.42 ? 0 : x < 0.72 ? 1 : x < 0.9 ? 2 : 3;
      const time = allowed * (0.82 + r() * 0.22 - lvl * 0.01);
      res = scoreRound({ knocks, refusals: r() < 0.08 ? 1 : 0, time, allowed });
    }
    return { name, ...res, time: res.time ?? 0 };
  });
}

/** Sortiert: weniger Fehler zuerst, dann schnellere Zeit. Ausgeschiedene ans Ende. */
export function rank(results) {
  return [...results].sort((a, b) => {
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
    if (a.penalties !== b.penalties) return a.penalties - b.penalties;
    return a.time - b.time;
  });
}

// ---------- Hofladen ----------
export const SHOP = [
  { id: 'hay', name: 'Heuballen', price: 6, qty: 1, desc: 'Füllt die Heuraufe in der Koppel.' },
  { id: 'carrot', name: 'Karotten (5 Stück)', price: 3, qty: 5, desc: 'Leckerli: gute Laune und mehr Vertrauen.' },
  { id: 'oats', name: 'Kraftfutter (5 Portionen)', price: 12, qty: 5, desc: 'Gibt Kraft. Höchstens 2 pro Tag!' },
  { id: 'pad-blue', name: 'Schabracke Königsblau', price: 25, cosmetic: 'pad', color: '#1f3f8f' },
  { id: 'pad-red', name: 'Schabracke Bordeaux', price: 25, cosmetic: 'pad', color: '#7a1f2b' },
  { id: 'pad-green', name: 'Schabracke Tannengrün', price: 25, cosmetic: 'pad', color: '#1f5a3a' },
  { id: 'pad-lilac', name: 'Schabracke Flieder', price: 25, cosmetic: 'pad', color: '#9a7fc4' },
];

export function buy(state, id) {
  const item = SHOP.find((s) => s.id === id);
  if (!item) return { ok: false, msg: 'Gibt es nicht.' };
  if (item.cosmetic && state.owned.includes(id)) {
    state.padColor = item.color;
    return { ok: true, msg: `${item.name} ist jetzt aufgelegt.` };
  }
  if (state.money < item.price) return { ok: false, msg: 'Dafür reicht dein Geld nicht.' };
  state.money -= item.price;
  if (item.cosmetic) {
    state.owned.push(id);
    state.padColor = item.color;
  } else {
    state.inv[item.id] = (state.inv[item.id] ?? 0) + item.qty;
  }
  return { ok: true, msg: `Gekauft: ${item.name}.` };
}

// ---------- Hof: Heuraufe, Trog, Tagesablauf ----------
export function newGame({ horse, rider = 'Lara' } = {}) {
  return {
    version: 1,
    rider,
    day: 1,
    minute: DAY_START + 60,
    money: 60,
    inv: { hay: 2, carrot: 5, oats: 2, water: 0, hayCarry: 0 },
    rack: 40, // Heu in der Raufe 0..100
    trough: 50, // Wasser im Trog 0..100
    mucked: false, // heute schon ausgemistet?
    owned: [],
    padColor: '#f2f0ea',
    best: {}, // beste Platzierung je Klasse
    horse: createHorse(horse),
  };
}

/** Pferd frisst/trinkt in der Koppel. Gibt zurück, was es tut. */
export function paddockFeeding(state, dt, near) {
  const h = state.horse;
  if (near.rack && state.rack > 0 && h.food < 98) {
    const amount = Math.min(state.rack, 0.9 * dt);
    state.rack -= amount;
    h.food += amount * 1.2;
    clampHorse(h);
    return 'eat';
  }
  if (near.trough && state.trough > 0 && h.water < 98) {
    const amount = Math.min(state.trough, 1.6 * dt);
    state.trough -= amount;
    h.water += amount * 2;
    clampHorse(h);
    return 'drink';
  }
  return null;
}

export function fillRack(state) {
  if (state.inv.hayCarry <= 0) return { ok: false, msg: 'Hol erst Heu aus dem Heulager.' };
  state.inv.hayCarry = 0;
  state.rack = 100;
  return { ok: true, msg: 'Die Heuraufe ist voll.' };
}

export function takeHay(state) {
  if (state.inv.hayCarry > 0) return { ok: false, msg: 'Du trägst schon Heu.' };
  if (state.inv.hay <= 0) return { ok: false, msg: 'Das Heulager ist leer. Kauf Heu im Hofladen.' };
  state.inv.hay--;
  state.inv.hayCarry = 1;
  return { ok: true, msg: 'Du trägst jetzt einen Heuballen. Bring ihn zur Heuraufe in der Koppel.' };
}

export function fillBucket(state) {
  if (state.inv.water > 0) return { ok: false, msg: 'Dein Eimer ist schon voll.' };
  state.inv.water = 1;
  return { ok: true, msg: 'Eimer gefüllt. Bring das Wasser zum Trog in der Koppel.' };
}

export function pourTrough(state) {
  if (state.inv.water <= 0) return { ok: false, msg: 'Füll erst den Eimer am Wasserhahn.' };
  state.inv.water = 0;
  state.trough = Math.min(100, state.trough + 50);
  return { ok: true, msg: 'Wasser in den Trog geschüttet.' };
}

export function muckOut(state) {
  if (state.mucked) return { ok: false, msg: 'Der Stall ist heute schon sauber.' };
  state.mucked = true;
  state.money += 15;
  return { ok: true, msg: 'Stall ausgemistet! Der Hofbesitzer gibt dir 15 €.' };
}

export const isNight = (minute) => minute % 1440 >= 21 * 60 || minute % 1440 < 5 * 60;
export const canSleep = (minute) => minute % 1440 >= 19 * 60 || minute % 1440 < 5 * 60;

/** Schlafen: die Nacht vergeht, das Pferd steht in der Koppel und bedient sich an Raufe und Trog. */
export function sleep(state) {
  const m = state.minute % 1440;
  const wake = 7 * 60;
  const minutes = m < wake ? wake - m : 1440 - m + wake;
  const h = state.horse;
  h.saddled = false;
  for (let t = 0; t < minutes; t += 10) {
    tickHorse(h, 10, { activity: 'idle', grazing: true });
    // nachts nutzt das Pferd selbstständig Raufe und Trog
    if (h.food < 85) paddockFeeding(state, 10, { rack: true });
    if (h.water < 85) paddockFeeding(state, 10, { trough: true });
  }
  h.energy = 100;
  state.minute += minutes;
  state.day++;
  h.oatsToday = 0;
  state.mucked = false;
  return minutes;
}

export function formatClock(minute) {
  const m = Math.floor(minute % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// ---------- Speichern ----------
export const SAVE_KEY = 'lindenhof-save-v1';

export function serialize(state) {
  return JSON.stringify(state);
}

export function deserialize(json) {
  try {
    const s = JSON.parse(json);
    if (!s || s.version !== 1 || !s.horse || typeof s.money !== 'number') return null;
    const base = newGame({ horse: { name: s.horse.name, coat: s.horse.coat, marking: s.horse.marking } });
    const merged = { ...base, ...s, inv: { ...base.inv, ...s.inv }, horse: { ...base.horse, ...s.horse } };
    clampHorse(merged.horse);
    return merged;
  } catch {
    return null;
  }
}
