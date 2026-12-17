// Lindenhof – Start, Spielschleife, Steuerung von Reiterin und Pferd, Turniere.
import * as THREE from '../vendor/three.bundle.js';
import { World, createRenderer, QUALITY, sampleSplat } from './world.js';
import { Buildings } from './buildings.js';
import { Vegetation } from './vegetation.js';
import { HorseModel } from './horse.js';
import { RiderModel } from './rider.js';
import { Controls } from './controls.js';
import { Audio } from './audio.js';
import * as S from './sim.js';
import * as LAY from './layout.js';
import * as UI from './ui.js';
import { clamp, lerp, approach, approachAngle, wrapAngle, closestOnSegment } from './math.js';

const { $ } = UI;
const QUALITY_KEY = 'lindenhof-quality';

let renderer, world, buildings, veg, horseM, riderM, controls, audio, colliders;
let state = null; // Spielstand (wird gespeichert)
let running = false, paused = false;
let saveT = 0, uiT = 0, coatT = 0, snortT = 8;
const clock = new THREE.Clock();

// Laufzeitzustand (Positionen etc.)
const player = { x: 0, z: 0, heading: 0, speed: 0, mode: 'walk', stepT: 0, act: null, holdT: 0 };
const horse = {
  x: 0, z: 0, heading: 0, speed: 0, gait: 'halt', y: 0, jump: null, ai: 'free', home: { x: 0, z: 0 },
  target: null, timer: 0, activity: null, refuseT: 0, turn: 0, lastPos: null,
};
let tour = null; // laufendes Turnier
let trainingHeight = 0.7;

// ---------------------------------------------------------------- Start
async function boot() {
  const save = S.deserialize(localStorage.getItem(S.SAVE_KEY));
  buildMenu(save);
  UI.show('loading', false);
  UI.show('menu', true);
}

function buildMenu(save) {
  const q = localStorage.getItem(QUALITY_KEY) || (matchMedia('(pointer: coarse)').matches ? 'low' : 'medium');
  $('quality').value = q;
  let coat = 'fuchs';
  const coats = $('coats');
  coats.innerHTML = S.COATS.map((c) => `<button type="button" class="swatch ${c.id === coat ? 'sel' : ''}" data-id="${c.id}"><i style="background:${c.body}"></i>${c.name}</button>`).join('');
  coats.addEventListener('click', (e) => {
    const b = e.target.closest('.swatch');
    if (!b) return;
    coat = b.dataset.id;
    for (const s of coats.children) s.classList.toggle('sel', s === b);
  });
  $('marking').innerHTML = S.MARKINGS.map((m) => `<option value="${m.id}" ${m.id === 'blesse' ? 'selected' : ''}>${m.name}</option>`).join('');
  $('breed').innerHTML = S.BREEDS.map((b) => `<option>${b}</option>`).join('');
  if (save) {
    UI.show('continue-box', true);
    $('continue-info').textContent = `${save.rider} mit ${save.horse.name} · Tag ${save.day} · ${save.money} €`;
    $('continue').onclick = () => startGame(save);
  }
  $('new-game').onsubmit = (e) => {
    e.preventDefault();
    if (save && !confirm('Neues Spiel starten? Der alte Spielstand wird überschrieben.')) return;
    const s = S.newGame({
      rider: $('rider-name').value.trim() || 'Lara',
      horse: { name: $('horse-name').value.trim() || 'Luna', coat, marking: $('marking').value, breed: $('breed').value },
    });
    startGame(s);
  };
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

async function startGame(s) {
  state = s;
  const qName = $('quality').value;
  localStorage.setItem(QUALITY_KEY, qName);
  UI.show('menu', false);
  UI.show('loading', true);
  if (!audio) audio = new Audio();
  audio.start();
  if (!world) {
    const say = async (t) => { $('loading-text').textContent = t; await nextFrame(); };
    const q = QUALITY[qName];
    await say('Texturen werden gemalt …');
    renderer = createRenderer($('game'), q);
    world = new World(renderer, q);
    await say('Ställe und Zäune werden gebaut …');
    colliders = LAY.buildColliders();
    buildings = new Buildings(world);
    await say('Gras wächst, Bäume werden gepflanzt …');
    veg = new Vegetation(world, q, colliders);
    await say('Dein Pferd wird geputzt …');
    horseM = new HorseModel(world.tex);
    world.scene.add(horseM.group);
    horseM.addReinsTo(world.scene);
    riderM = new RiderModel(world.tex);
    world.scene.add(riderM.group);
    controls = new Controls($('game'));
    horseM.onFootfall = onFootfall;
    bindUI();
    addEventListener('resize', () => world.resize());
    world.setTime(state.minute, new THREE.Vector3());
    // einmal rendern, damit Shader kompiliert sind
    renderer.compile(world.scene, world.camera);
  }
  placeEntities();
  horseM.setCoat(state.horse.coat, state.horse.marking, dirtLevel());
  horseM.setSaddled(state.horse.saddled, state.padColor);
  UI.show('loading', false);
  for (const id of ['hud', 'horse-panel', 'menu-btn', 'mute-btn']) UI.show(id, true);
  running = true;
  paused = false;
  clock.getDelta();
  if (!loopStarted) { loopStarted = true; requestAnimationFrame(loop); }
  UI.toast(`Willkommen auf dem Lindenhof, ${state.rider}! ${state.horse.name} wartet in der Koppel.`, 'good');
  setTimeout(() => {
    const w = S.horseWish(state.horse);
    if (w) UI.toast(w);
  }, 4000);
}
let loopStarted = false;

function placeEntities() {
  const w = state.pos;
  if (w) {
    Object.assign(player, { x: w.px, z: w.pz, heading: w.ph });
    Object.assign(horse, { x: w.hx, z: w.hz, heading: w.hh, ai: w.hai === 'led' ? 'stand' : w.hai, home: { x: w.hx, z: w.hz } });
  } else {
    Object.assign(player, { x: LAY.PLAYER_SPAWN.x, z: LAY.PLAYER_SPAWN.z, heading: LAY.PLAYER_SPAWN.heading });
    Object.assign(horse, { x: LAY.HORSE_SPAWN.x, z: LAY.HORSE_SPAWN.z, heading: 0.5, ai: 'free', home: { ...LAY.HORSE_SPAWN } });
  }
  if (horse.ai === 'ridden') horse.ai = 'stand';
  player.mode = 'walk';
  horse.gait = 'halt';
  horse.speed = 0;
  horse.jump = null;
  tour = null;
  controls.yaw = player.heading + Math.PI;
  riderM.setCarry(state.inv.hayCarry ? 'hay' : state.inv.water ? 'water' : null);
}

function saveGame() {
  if (!state) return;
  state.pos = { px: player.x, pz: player.z, ph: player.heading, hx: horse.x, hz: horse.z, hh: horse.heading, hai: horse.ai };
  try { localStorage.setItem(S.SAVE_KEY, S.serialize(state)); } catch { /* voll oder gesperrt */ }
}

function bindUI() {
  $('menu-btn').onclick = () => setPaused(true);
  $('resume').onclick = () => setPaused(false);
  $('save-quit').onclick = () => { saveGame(); location.reload(); };
  $('mute-btn').onclick = () => {
    audio.setMuted(!audio.muted);
    $('mute-btn').textContent = audio.muted ? '🔇' : '🔊';
  };
  for (const b of document.querySelectorAll('#touch-buttons button')) {
    if (b.dataset.key) {
      b.addEventListener('touchstart', (e) => { e.preventDefault(); controls.hold(b.dataset.key, true); }, { passive: false });
      b.addEventListener('touchend', (e) => { e.preventDefault(); controls.hold(b.dataset.key, false); }, { passive: false });
    }
    if (b.dataset.hold) {
      b.addEventListener('touchstart', (e) => { e.preventDefault(); controls.hold(b.dataset.hold, !controls.down(b.dataset.hold)); }, { passive: false });
    }
  }
  addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });
  addEventListener('beforeunload', saveGame);
}

function setPaused(p) {
  paused = p;
  UI.show('pause', p);
  if (p) saveGame();
}

// ---------------------------------------------------------------- Hilfen
const dirtLevel = () => Math.round(clamp((58 - state.horse.clean) / 58, 0, 1) * 20) / 20;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const riding = () => player.mode === 'ride';

function surfaceAt(x, z) {
  const sp = sampleSplat(world.splat, x, z);
  if (sp.sand > 0.5) return 'sand';
  if (sp.dirt > 0.5) return 'dirt';
  return 'grass';
}

function onFootfall(leg, gait) {
  const d = Math.hypot(world.camera.position.x - horse.x, world.camera.position.z - horse.z);
  audio.hoof(surfaceAt(horse.x, horse.z), gait, d);
}

// ---------------------------------------------------------------- Spielschleife
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, clock.getDelta());
  if (!running) return;
  const frozen = paused || UI.dialogOpen();
  if (controls.hit('Escape', 'KeyP') && !UI.dialogOpen()) setPaused(!paused);
  else if (controls.hit('Escape') && UI.dialogOpen()) UI.closeDialog();
  if (!frozen) update(dt);
  else {
    controls.endFrame(dt);
  }
  updateCamera(frozen ? 0 : dt);
  world.setTime(state.minute, focusPoint());
  veg.update(frozen ? 0 : dt, world.camera.position);
  renderer.render(world.scene, world.camera);
}

function focusPoint() {
  return new THREE.Vector3(riding() ? horse.x : player.x, 0, riding() ? horse.z : player.z);
}

function update(dt) {
  state.minute += dt * S.GAME_MINUTES_PER_SECOND;
  if (riding()) updateRiding(dt);
  else updateWalking(dt);
  updateHorseAI(dt);
  // Bedürfnisse
  const grazing = horse.activity === 'graze' && surfaceAt(horse.x, horse.z) === 'grass';
  S.tickHorse(state.horse, dt * S.GAME_MINUTES_PER_SECOND, { activity: riding() ? 'ridden' : 'idle', gait: horse.gait, grazing });
  if (!riding()) {
    S.paddockFeeding(state, dt * S.GAME_MINUTES_PER_SECOND, { rack: horse.activity === 'eat', trough: horse.activity === 'drink' });
  }
  // Pferd zu müde für die Gangart?
  if (riding()) {
    const max = S.gaitIndex(S.maxGaitFor(state.horse));
    if (S.gaitIndex(horse.gait) > max) {
      horse.gait = S.GAITS[max].id;
      UI.toast(`${state.horse.name} ist erschöpft und fällt in den ${S.GAITS[max].name}.`, 'bad');
    }
  }
  // Modelle
  const lookAt = !riding() && dist(player, horse) < 8 ? clamp(wrapAngle(Math.atan2(player.x - horse.x, player.z - horse.z) - horse.heading), -1, 1) : 0;
  horseM.group.position.set(horse.x, LAY.terrainHeight(horse.x, horse.z) + horse.y, horse.z);
  horseM.group.rotation.y = horse.heading;
  horseM.update(dt, {
    gait: horse.gait === 'halt' && horse.speed > 0.2 ? 'walk' : horse.gait,
    speed: horse.speed, turn: horse.turn,
    mode: horse.activity ?? 'move', jump: horse.jump ? { t: horse.jump.t } : null,
    ridden: riding(), lookAt, mood: state.horse.mood,
  });
  horseM.group.updateMatrixWorld(true);
  updateRiderModel(dt);
  buildings.setLevels(state.rack, state.trough);
  buildings.update(dt);
  // Fell schmutzig/sauber
  coatT -= dt;
  if (coatT < 0) {
    coatT = 0.5;
    const key = `${state.horse.coat}|${state.horse.marking}|${dirtLevel().toFixed(2)}`;
    if (key !== horseM.coatKey) horseM.setCoat(state.horse.coat, state.horse.marking, dirtLevel());
  }
  // Geräusche
  audio.ambience(dt, S.isNight(state.minute));
  snortT -= dt;
  if (snortT < 0) {
    snortT = 10 + Math.random() * 20;
    if (dist(player, horse) < 15) {
      if (state.horse.mood > 75 && Math.random() < 0.25) audio.neigh();
      else audio.snort();
    }
  }
  // UI
  uiT -= dt;
  if (uiT < 0) {
    uiT = 0.15;
    UI.updateHUD(state);
    UI.updateHorsePanel(state.horse);
    if (riding()) UI.updateRidePanel(horse.gait, S.maxGaitFor(state.horse));
  }
  UI.show('ride-panel', riding());
  document.body.classList.toggle('riding', riding());
  saveT += dt;
  if (saveT > 20) { saveT = 0; saveGame(); }
  controls.endFrame(dt);
}

// ---------------------------------------------------------------- Zu Fuß
function updateWalking(dt) {
  const ax = controls.axis();
  const mag = Math.min(1, Math.hypot(ax.x, ax.y));
  const busy = player.act === 'brush' || player.act === 'muck';
  let target = 0;
  if (mag > 0.1 && !busy) {
    const yaw = controls.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const mx = fx * ax.y + rx * ax.x, mz = fz * ax.y + rz * ax.x;
    const run = controls.down('ShiftLeft', 'ShiftRight') && !state.inv.hayCarry && !state.inv.water;
    target = (run ? 3.8 : 1.55) * mag;
    player.heading = approachAngle(player.heading, Math.atan2(mx, mz), 10 * dt);
  }
  player.speed = approach(player.speed, target, (target > player.speed ? 8 : 12) * dt);
  player.x += Math.sin(player.heading) * player.speed * dt;
  player.z += Math.cos(player.heading) * player.speed * dt;
  let p = LAY.resolveCircle(player.x, player.z, 0.3, colliders);
  // nicht durchs Pferd laufen
  for (const k of [-0.65, 0, 0.65]) {
    const cx = horse.x + Math.sin(horse.heading) * k, cz = horse.z + Math.cos(horse.heading) * k;
    const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
    if (d < 0.68 && d > 1e-4) { p.x = cx + (dx / d) * 0.68; p.z = cz + (dz / d) * 0.68; }
  }
  player.x = p.x;
  player.z = p.z;
  // Schritte
  player.stepT -= player.speed * dt;
  if (player.stepT < 0) {
    player.stepT = 0.75;
    audio.step(surfaceAt(player.x, player.z));
  }
  interactions(dt);
}

function updateRiderModel(dt) {
  if (riding()) {
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    horseM.seat.getWorldPosition(p);
    horseM.seat.getWorldQuaternion(q);
    riderM.group.position.copy(p);
    riderM.group.quaternion.copy(q);
    riderM.group.translateY(-0.8);
    riderM.group.translateZ(-0.04);
    riderM.update(dt, { mode: 'ride', gait: horse.gait, horsePhase: horseM.phase, jumpT: horse.jump ? horse.jump.t : null, turn: horse.turn });
    riderM.group.updateMatrixWorld(true);
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    riderM.handL.getWorldPosition(a);
    riderM.handR.getWorldPosition(b);
    horseM.updateReins(a, b);
  } else {
    riderM.group.position.set(player.x, LAY.terrainHeight(player.x, player.z), player.z);
    riderM.group.rotation.set(0, player.heading, 0);
    const mode = player.act === 'brush' ? 'brush' : player.act === 'pet' ? 'pet' : 'walk';
    riderM.update(dt, { mode, speed: player.speed });
    horseM.updateReins(null, null);
  }
}

// ---------------------------------------------------------------- Interaktionen
function spotsList() {
  const s = state;
  const L = [];
  const add = (pos, r, label, fn, opts = {}) => L.push({ pos, r, label, fn, ...opts });
  add(LAY.SPOTS.hayStore, 2.6, 'Heuballen holen', () => S.takeHay(s), { carry: true });
  add(LAY.SPOTS.tap, 2.2, 'Eimer füllen', () => S.fillBucket(s), { carry: true });
  if (s.inv.hayCarry) add({ x: LAY.HAYRACK.x, z: LAY.HAYRACK.z + 0.8 }, 2.6, 'Heu in die Raufe', () => S.fillRack(s), { carry: true });
  if (s.inv.water) add({ x: LAY.TROUGH.x, z: LAY.TROUGH.z + 0.6 }, 2.4, 'Wasser in den Trog', () => S.pourTrough(s), { carry: true });
  add(LAY.SPOTS.shop, 2.2, 'Hofladen öffnen', openShop);
  add(LAY.SPOTS.bed, 2.0, S.canSleep(s.minute) ? 'Schlafen gehen' : 'Haustür (Schlafen ab 19 Uhr)', goSleep);
  add(LAY.SPOTS.board, 2.6, 'Turnierbrett ansehen', openBoard);
  add(LAY.SPOTS.tack, 2.0, s.mucked ? 'Stall ist heute sauber' : 'Stall ausmisten (halten)', null, { hold: 'muck' });
  return L;
}

function horseActions() {
  const h = state.horse;
  const led = horse.ai === 'led';
  return [
    { key: 'Digit1', keyLabel: '1', label: 'Streicheln', run: () => { player.act = 'pet'; player.actT = 1.5; return S.pet(state); } },
    { key: 'Digit2', keyLabel: '2', label: `Karotte (${state.inv.carrot})`, off: state.inv.carrot <= 0, run: () => S.giveCarrot(state) },
    { key: 'Digit3', keyLabel: '3', label: `Kraftfutter (${state.inv.oats})`, off: state.inv.oats <= 0, run: () => S.giveOats(state) },
    { key: 'Digit4', keyLabel: '4', label: `Putzen (halten) ${Math.round(h.clean)}%`, hold: true },
    { key: 'Digit5', keyLabel: '5', label: h.saddled ? 'Absatteln' : 'Satteln', run: toggleSaddle },
    { key: 'Digit6', keyLabel: '6', label: led ? 'Loslassen' : 'Führen', run: toggleLead },
    { key: 'KeyE', keyLabel: 'E', label: 'Aufsteigen', off: !h.saddled, run: mount },
  ];
}

let holdUI = {}; // Touch/Maus: gehaltene Aktions-Buttons
function onActionButton(key, down) {
  if (down === undefined) { controls.tap(key); return; }
  holdUI[key] = down;
  if (down) controls.tap(key);
}

function interactions(dt) {
  const nearHorse = dist(player, horse) < 2.7 && !horse.jump;
  const spots = spotsList();
  let best = null, bestD = Infinity;
  for (const s of spots) {
    const d = dist(player, s.pos);
    if (d < s.r && d < bestD) { best = s; bestD = d; }
  }
  // Aktionen am Pferd
  if (nearHorse && !best) {
    const acts = horseActions();
    UI.setActions(acts, onActionButton);
    UI.setPrompt(null);
    for (const a of acts) {
      if (a.hold) continue;
      if (controls.hit(a.key)) {
        if (a.off && a.key === 'KeyE') { UI.toast('Erst satteln (Taste 5).'); continue; }
        const r = a.run();
        if (r?.msg) UI.toast(r.msg, r.ok ? '' : 'bad');
        if (r?.ok && a.key === 'Digit2') audio.snort();
      }
    }
    // Putzen (halten)
    const brushing = controls.down('Digit4') || holdUI.Digit4;
    if (brushing) {
      player.act = 'brush';
      player.heading = approachAngle(player.heading, Math.atan2(horse.x - player.x, horse.z - player.z), 6 * dt);
      const done = S.brushTick(state, dt);
      UI.setProgress(state.horse.clean / 100);
      player.holdT -= dt;
      if (player.holdT < 0) { player.holdT = 0.35; audio.brush(); }
      if (done && !player.brushDone) { UI.toast(`${state.horse.name} glänzt wieder!`, 'good'); player.brushDone = true; }
    } else {
      if (player.act === 'brush') player.act = null;
      player.brushDone = false;
      UI.setProgress(null);
    }
  } else {
    UI.setActions([], onActionButton);
    if (player.act === 'brush') player.act = null;
    if (best) {
      UI.setPrompt(`<kbd>E</kbd>${UI.esc(best.label)}`);
      if (best.hold === 'muck') {
        const holding = controls.down('KeyE') && !state.mucked;
        if (holding) {
          player.act = 'muck';
          player.muckT = (player.muckT ?? 0) + dt;
          UI.setProgress(player.muckT / 4);
          if (player.muckT >= 4) {
            const r = S.muckOut(state);
            UI.toast(r.msg, r.ok ? 'good' : 'bad');
            if (r.ok) audio.coin();
            player.muckT = 0;
            player.act = null;
          }
        } else {
          if (player.act === 'muck') player.act = null;
          player.muckT = 0;
          UI.setProgress(null);
          if (controls.hit('KeyE') && state.mucked) UI.toast('Der Stall ist heute schon sauber.');
        }
      } else {
        UI.setProgress(null);
        if (controls.hit('KeyE') && best.fn) {
          const r = best.fn();
          if (r?.msg) UI.toast(r.msg, r.ok ? 'good' : 'bad');
          if (best.carry) riderM.setCarry(state.inv.hayCarry ? 'hay' : state.inv.water ? 'water' : null);
        }
      }
    } else {
      UI.setPrompt(dist(player, horse) < 6 && !riding() ? `Geh näher zu ${UI.esc(state.horse.name)}` : null);
      UI.setProgress(null);
    }
  }
  if (player.act === 'pet') {
    player.actT -= dt;
    if (player.actT < 0) player.act = null;
  }
}

function toggleSaddle() {
  const h = state.horse;
  if (h.saddled) {
    h.saddled = false;
    horseM.setSaddled(false);
    return { ok: true, msg: 'Sattel und Trense abgenommen.' };
  }
  const r = S.canSaddle(h);
  if (r.ok) {
    h.saddled = true;
    horseM.setSaddled(true, state.padColor);
  }
  return r;
}

function toggleLead() {
  if (horse.ai === 'led') {
    horse.ai = LAY.inRect(horse.x, horse.z, LAY.PADDOCK) ? 'free' : 'stand';
    horse.home = { x: horse.x, z: horse.z };
    return { ok: true, msg: horse.ai === 'free' ? `${state.horse.name} darf frei in der Koppel laufen.` : `${state.horse.name} bleibt hier stehen.` };
  }
  horse.ai = 'led';
  horse.activity = null;
  return { ok: true, msg: `Du führst ${state.horse.name} am Halfter.` };
}

function mount() {
  const r = S.canMount(state.horse);
  if (!r.ok) return r;
  player.mode = 'ride';
  player.act = null;
  horse.ai = 'ridden';
  horse.activity = null;
  horse.gait = 'halt';
  riderM.setCarry(null);
  if (state.inv.hayCarry || state.inv.water) {
    state.inv.hayCarry = 0;
    state.inv.water = 0;
    UI.toast('Du hast Heu/Eimer abgestellt.');
  }
  controls.yaw = horse.heading + Math.PI;
  UI.setActions([], onActionButton);
  UI.setProgress(null);
  return r;
}

function dismount() {
  if (horse.speed > 2 || horse.jump) {
    UI.toast('Erst durchparieren (S), dann absteigen.', 'bad');
    return;
  }
  if (tour) endTournament('aufgegeben');
  player.mode = 'walk';
  horse.ai = 'stand';
  horse.home = { x: horse.x, z: horse.z };
  horse.gait = 'halt';
  horse.speed = 0;
  // links neben dem Pferd absteigen
  const lx = Math.cos(horse.heading), lz = -Math.sin(horse.heading);
  const p = LAY.resolveCircle(horse.x + lx * 1.0, horse.z + lz * 1.0, 0.3, colliders);
  player.x = p.x;
  player.z = p.z;
  player.heading = horse.heading;
  player.speed = 0;
  UI.toast('Abgestiegen.');
}

// ---------------------------------------------------------------- Reiten
const TURN = { halt: 1.3, walk: 1.5, trot: 1.4, canter: 1.2, gallop: 0.8 };

function updateRiding(dt) {
  const h = state.horse;
  const ax = controls.axis();
  // Gangart wechseln
  const touchUp = controls.move.y < -0.7, touchDown = controls.move.y > 0.7;
  const up = controls.hit('KeyW', 'ArrowUp') || (touchUp && !horse.touchLatch);
  const down = controls.hit('KeyS', 'ArrowDown') || (touchDown && !horse.touchLatch);
  horse.touchLatch = touchUp || touchDown;
  if (!horse.jump && horse.refuseT <= 0) {
    let gi = S.gaitIndex(horse.gait);
    if (up) {
      const max = S.gaitIndex(S.maxGaitFor(h));
      if (gi < max) gi++;
      else if (gi < S.GAITS.length - 1) UI.toast(`${h.name} hat nicht mehr genug Kraft für schneller.`, 'bad');
    }
    if (down && gi > 0) gi--;
    horse.gait = S.GAITS[gi].id;
  }
  if (controls.hit('KeyE')) { dismount(); return; }
  // Lenken
  const steer = controls.move.x ? clamp(controls.move.x * 1.4, -1, 1) : ax.x;
  const turnRate = TURN[horse.gait] ?? 1;
  horse.turn = lerp(horse.turn, -steer * turnRate, 1 - Math.exp(-dt * 8));
  if (!horse.jump) horse.heading += horse.turn * dt;
  // Tempo
  const gait = S.gaitById(horse.gait);
  let targetSpeed = gait.speed;
  if (horse.refuseT > 0) {
    horse.refuseT -= dt;
    targetSpeed = 0;
  }
  if (!horse.jump) horse.speed = approach(horse.speed, targetSpeed, (targetSpeed > horse.speed ? 2.6 : 5.5) * dt);
  const ox = horse.x, oz = horse.z;
  horse.x += Math.sin(horse.heading) * horse.speed * dt;
  horse.z += Math.cos(horse.heading) * horse.speed * dt;
  // Sprung im Gange
  if (horse.jump) {
    const j = horse.jump;
    j.t = Math.min(1, j.t + dt / j.dur);
    horse.y = Math.sin(Math.PI * j.t) * j.peak;
    if (j.result === 'knock' && !j.knocked && j.t > 0.5) {
      j.knocked = true;
      buildings.knock(j.n);
      audio.knock();
    }
    if (j.t >= 1) {
      horse.y = 0;
      audio.hoof(surfaceAt(horse.x, horse.z), 'gallop', 0);
      S.learnJump(h, j.result, j.height);
      if (j.result === 'clear') UI.toast(tour ? `Sprung ${j.n}: fehlerfrei!` : 'Fehlerfrei gesprungen!', 'good');
      else UI.toast(`Sprung ${j.n}: Stange gefallen (4 Fehler).`, 'bad');
      if (tour) {
        if (j.result === 'knock') tour.knocks++;
        tour.next = j.n + 1;
      }
      horse.jump = null;
      setTimeout(() => buildings.jumps.get(j.n) && !tour && resetPolesLater(), 0);
    }
  }
  // Kollisionen (Mitte + Kopf)
  const ignore = horse.jump ? horse.jump.n : null;
  const c = LAY.resolveCircle(horse.x, horse.z, 0.6, colliders, { ignoreJump: ignore });
  const fx = Math.sin(horse.heading) * 0.85, fz = Math.cos(horse.heading) * 0.85;
  const f = LAY.resolveCircle(c.x + fx, c.z + fz, 0.42, colliders, { ignoreJump: ignore });
  horse.x = f.x - fx;
  horse.z = f.z - fz;
  const pushed = Math.hypot(horse.x - (ox + Math.sin(horse.heading) * horse.speed * dt), horse.z - (oz + Math.cos(horse.heading) * horse.speed * dt));
  if (pushed > 0.01 && horse.speed > 2.5 && !horse.jump) {
    horse.speed *= 0.6;
  }
  const hitJump = c.hitJump ?? f.hitJump;
  if (hitJump && !horse.jump && horse.speed > 0.8 && horse.refuseT <= 0) refusal(hitJump, 'Dein Pferd bleibt vor dem Sprung stehen!');
  // Absprungzone
  checkTakeoff();
  if (tour) updateTournament(dt, ox, oz);
}

function resetPolesLater() {
  // im Training liegen gefallene Stangen nach ein paar Sekunden wieder oben
  clearTimeout(resetPolesLater.t);
  resetPolesLater.t = setTimeout(() => { if (!tour) buildings.setJumpHeight(trainingHeight); }, 4000);
}

function jumpFrame(j) {
  const dx = Math.sin(j.angle), dz = Math.cos(j.angle);
  const along = (horse.x - j.x) * dx + (horse.z - j.z) * dz;
  const lat = (horse.x - j.x) * dz - (horse.z - j.z) * dx;
  const align = Math.sin(horse.heading) * dx + Math.cos(horse.heading) * dz;
  return { along, lat, align };
}

function checkTakeoff() {
  let candidate = null;
  if (!horse.jump && horse.refuseT <= 0) {
    for (const j of LAY.COURSE) {
      const fr = jumpFrame(j);
      const front = j.type === 'oxer' ? 0.45 : 0;
      const d = -fr.along - front; // Abstand zur ersten Stange (vor dem Kopf: Mittelpunkt + 0.85)
      const toPole = d - 0.85;
      if (toPole > -0.3 && toPole < 4 && Math.abs(fr.lat) < LAY.JUMP_WIDTH / 2 - 0.25 && fr.align > 0.6) {
        candidate = { j, toPole };
        break;
      }
    }
  }
  UI.show('jump-hint', !!candidate && horse.speed > 1);
  if (!candidate || !controls.hit('Space')) return;
  const { j, toPole } = candidate;
  if (tour && j.n !== tour.next) {
    endTournament(`Falscher Sprung (${j.n} statt ${tour.next}) – ausgeschieden.`);
    return;
  }
  const height = buildings.jumps.get(j.n).height;
  const takeoff = toPole + 0.85 - 0.3; // Abstand der Vorderhufe zur Stange
  const out = S.jumpOutcome({ takeoff, gait: horse.gait, height, horse: state.horse });
  if (out.result === 'refuse') {
    refusal(j.n, `${state.horse.name} verweigert den Sprung!`);
    return;
  }
  const spread = j.type === 'oxer' ? 0.9 : 0;
  const travel = toPole + 0.85 + spread + 2.2;
  const speed = Math.max(horse.speed, 3.8);
  horse.speed = speed;
  horse.jump = {
    n: j.n, t: 0, dur: clamp(travel / speed, 0.55, 1.15), peak: height + 0.25 + spread * 0.2,
    result: out.result, height,
  };
  audio.snort();
}

function refusal(n, msg) {
  horse.refuseT = 1.6;
  horse.speed = 0;
  horse.gait = 'halt';
  // etwas zurück
  horse.x -= Math.sin(horse.heading) * 0.6;
  horse.z -= Math.cos(horse.heading) * 0.6;
  audio.snort();
  if (tour && tour.started) {
    tour.refusals++;
    if (tour.refusals >= 2) { endTournament('Zweite Verweigerung – ausgeschieden.'); return; }
    UI.toast(`${msg} (1. Verweigerung: 4 Fehler)`, 'bad');
  } else {
    UI.toast(msg, 'bad');
  }
  state.horse.bond = Math.max(0, state.horse.bond - 0.5);
}

// ---------------------------------------------------------------- Pferd ohne Reiterin
const PADDOCK_EAT = { x: LAY.HAYRACK.x, z: LAY.HAYRACK.z + 1.7 };
const PADDOCK_DRINK = { x: LAY.TROUGH.x, z: LAY.TROUGH.z + 1.6 };

function updateHorseAI(dt) {
  if (riding()) return;
  horse.turn = 0;
  horse.y = 0;
  const h = state.horse;
  let goal = null, wantSpeed = 0;
  if (horse.ai === 'led') {
    horse.activity = null;
    const behind = { x: player.x - Math.sin(player.heading) * 1.7 + Math.cos(player.heading) * 0.6, z: player.z - Math.cos(player.heading) * 1.7 - Math.sin(player.heading) * 0.6 };
    const d = dist(horse, player);
    if (d > 2.3) { goal = behind; wantSpeed = player.speed > 2.5 ? 3.4 : 1.7; }
    if (d > 25) { horse.ai = 'stand'; horse.home = { x: horse.x, z: horse.z }; UI.toast(`${h.name} ist stehen geblieben.`); }
  } else {
    horse.timer -= dt;
    const inPaddock = LAY.inRect(horse.x, horse.z, LAY.PADDOCK);
    if (horse.timer < 0 || (horse.activity === 'eat' && (state.rack <= 0 || h.food >= 98)) || (horse.activity === 'drink' && (state.trough <= 0 || h.water >= 98))) {
      horse.activity = null;
      horse.target = null;
      horse.timer = 4 + Math.random() * 8;
      if (inPaddock && h.water < 65 && state.trough > 2) horse.target = { ...PADDOCK_DRINK, act: 'drink' };
      else if (inPaddock && h.food < 75 && state.rack > 2) horse.target = { ...PADDOCK_EAT, act: 'eat' };
      else if (Math.random() < 0.55) { horse.activity = 'graze'; horse.timer = 6 + Math.random() * 10; }
      else if (horse.ai === 'free' && inPaddock) {
        const P = LAY.PADDOCK;
        horse.target = { x: P.x0 + 3 + Math.random() * (P.x1 - P.x0 - 6), z: P.z0 + 6 + Math.random() * (P.z1 - P.z0 - 9) };
      } else {
        horse.target = { x: horse.home.x + (Math.random() - 0.5) * 6, z: horse.home.z + (Math.random() - 0.5) * 6 };
      }
    }
    if (horse.target) {
      goal = horse.target;
      wantSpeed = 1.5;
      if (dist(horse, goal) < 0.9) {
        if (goal.act) {
          horse.activity = goal.act;
          horse.heading = approachAngle(horse.heading, Math.PI, 2 * dt); // zur Raufe/zum Trog (nach Norden)
          horse.timer = 20;
        }
        horse.target = null;
      }
    }
  }
  if (goal) {
    const want = Math.atan2(goal.x - horse.x, goal.z - horse.z);
    const before = horse.heading;
    horse.heading = approachAngle(horse.heading, want, 1.8 * dt);
    horse.turn = wrapAngle(horse.heading - before) / Math.max(dt, 1e-4);
    const facing = Math.cos(wrapAngle(want - horse.heading));
    wantSpeed *= Math.max(0.2, facing);
    if (horse.activity === 'graze') horse.activity = null;
  }
  if (horse.activity === 'eat' || horse.activity === 'drink') {
    const target = horse.activity === 'eat' ? Math.PI : Math.PI;
    horse.heading = approachAngle(horse.heading, target, 1.5 * dt);
    wantSpeed = 0;
  }
  horse.speed = approach(horse.speed, wantSpeed, 3 * dt);
  horse.gait = horse.speed > 2.4 ? 'trot' : horse.speed > 0.15 ? 'walk' : 'halt';
  horse.x += Math.sin(horse.heading) * horse.speed * dt;
  horse.z += Math.cos(horse.heading) * horse.speed * dt;
  const c = LAY.resolveCircle(horse.x, horse.z, 0.6, colliders);
  const fx = Math.sin(horse.heading) * 0.85, fz = Math.cos(horse.heading) * 0.85;
  const f = LAY.resolveCircle(c.x + fx, c.z + fz, 0.42, colliders);
  horse.x = f.x - fx;
  horse.z = f.z - fz;
  // nicht in die Reiterin laufen
  const d = dist(horse, player);
  if (d < 1.2 && d > 1e-3) {
    horse.x = player.x + ((horse.x - player.x) / d) * 1.2;
    horse.z = player.z + ((horse.z - player.z) / d) * 1.2;
  }
}

// ---------------------------------------------------------------- Kamera
function updateCamera(dt) {
  const cam = world.camera;
  const ride = riding();
  const tx = ride ? horse.x : player.x, tz = ride ? horse.z : player.z;
  const ty = LAY.terrainHeight(tx, tz) + (ride ? 2.2 + horse.y * 0.5 : 1.35);
  if (ride && horse.speed > 0.5 && controls.time - controls.lastLook > 1.2) {
    controls.yaw = approachAngle(controls.yaw, horse.heading + Math.PI, dt * (0.6 + horse.speed * 0.18));
  }
  const d = (ride ? 6.2 : 4.2) * controls.zoom;
  const cp = Math.cos(controls.pitch);
  const want = new THREE.Vector3(
    tx + Math.sin(controls.yaw) * cp * d,
    ty + Math.sin(controls.pitch) * d,
    tz + Math.cos(controls.yaw) * cp * d,
  );
  const ground = LAY.terrainHeight(want.x, want.z) + 0.45;
  if (want.y < ground) want.y = ground;
  if (!updateCamera.init || dt === 0) {
    if (!updateCamera.init) cam.position.copy(want);
    updateCamera.init = true;
  }
  cam.position.lerp(want, 1 - Math.exp(-dt * 10));
  const look = new THREE.Vector3(tx, ty, tz);
  cam.lookAt(look);
}

// ---------------------------------------------------------------- Hofladen, Schlafen
function openShop() {
  const render = (body) => {
    body.innerHTML = `<p class="small">Du hast <b>${state.money} €</b>.</p>` + S.SHOP.map((it) => {
      const owned = it.cosmetic && state.owned.includes(it.id);
      const using = it.cosmetic && state.padColor === it.color;
      const btn = owned ? (using ? 'Aufgelegt' : 'Auflegen') : `${it.price} €`;
      return `<div class="shop-item"><div><b>${UI.esc(it.name)}</b>${it.cosmetic ? ` <span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${it.color}"></span>` : ''}<div class="desc">${UI.esc(it.desc ?? 'Satteldecke in deiner Lieblingsfarbe.')}</div></div>
        <button class="btn" data-id="${it.id}" ${using || (!owned && state.money < it.price) ? 'disabled' : ''}>${btn}</button></div>`;
    }).join('');
    for (const b of body.querySelectorAll('button[data-id]')) {
      b.onclick = () => {
        const r = S.buy(state, b.dataset.id);
        UI.toast(r.msg, r.ok ? 'good' : 'bad');
        if (r.ok) {
          audio.coin();
          if (state.horse.saddled) horseM.setSaddled(true, state.padColor);
          else horseM.padMat.color.set(state.padColor);
        }
        render(body);
        UI.updateHUD(state);
      };
    }
  };
  UI.openDialog('Hofladen', '', render);
  return null;
}

function goSleep() {
  if (!S.canSleep(state.minute)) return { ok: false, msg: 'Es ist noch zu früh zum Schlafen. Ab 19 Uhr kannst du ins Bett.' };
  if (horse.ai === 'led' || !LAY.inRect(horse.x, horse.z, LAY.PADDOCK)) {
    return { ok: false, msg: `Bring ${state.horse.name} erst in die Koppel und lass es los.` };
  }
  $('fade').classList.add('on');
  running = false;
  setTimeout(() => {
    S.sleep(state);
    horseM.setSaddled(false);
    horse.ai = 'free';
    horse.activity = null;
    player.x = LAY.SPOTS.bed.x;
    player.z = LAY.SPOTS.bed.z + 1.2;
    player.heading = 0;
    saveGame();
    running = true;
    clock.getDelta();
    $('fade').classList.remove('on');
    UI.toast(`Guten Morgen! Tag ${state.day} beginnt.`, 'good');
    const w = S.horseWish(state.horse);
    if (w) setTimeout(() => UI.toast(w), 1500);
    if (state.rack < 20) setTimeout(() => UI.toast('Die Heuraufe ist fast leer.'), 3000);
    if (state.trough < 20) setTimeout(() => UI.toast('Im Wassertrog ist kaum noch Wasser.'), 4500);
  }, 900);
  return { ok: true, msg: 'Gute Nacht …' };
}

// ---------------------------------------------------------------- Turniere
function openBoard() {
  const h = state.horse;
  const length = S.courseLength(LAY.COURSE);
  const allowed = S.allowedTime(length);
  const html = `<p class="small">Parcours mit ${LAY.COURSE.length} Sprüngen (${Math.round(length)} m, erlaubte Zeit ${allowed} s).
    Reihenfolge nach den Nummern, Start und Ziel zwischen den Fahnen. Fehler: Stange 4, Verweigerung 4, zweite Verweigerung oder falscher Sprung = ausgeschieden.
    Je angefangene Sekunde über der Zeit: 1 Fehler.</p>
    ${S.CLASSES.map((c) => {
      const ok = h.jumping >= c.minJumping;
      const best = state.best[c.id];
      return `<div class="class-item"><div><b>${c.name}</b> · ${Math.round(c.height * 100)} cm
        <div class="desc">Startgeld ${c.fee} € · Preise ${c.prizes.join(' / ')} €${best ? ` · deine Bestleistung: Platz ${best}` : ''}${ok ? '' : ` · braucht Springen ${c.minJumping}`}</div></div>
        <button class="btn" data-c="${c.id}" ${ok && state.money >= c.fee ? '' : 'disabled'}>Starten</button></div>`;
    }).join('')}
    <div class="class-item"><div><b>Training</b> · Sprunghöhe einstellen<div class="desc">Ohne Wertung üben. Gefallene Stangen werden wieder aufgelegt.</div></div>
      <select id="train-h" style="width:auto">${[0.5, 0.7, 0.85, 1.05, 1.25].map((v) => `<option value="${v}" ${v === trainingHeight ? 'selected' : ''}>${Math.round(v * 100)} cm</option>`).join('')}</select></div>`;
  UI.openDialog('Turnierbrett', html, (body) => {
    body.querySelector('#train-h').onchange = (e) => {
      trainingHeight = +e.target.value;
      if (!tour) buildings.setJumpHeight(trainingHeight);
      UI.toast(`Sprünge auf ${Math.round(trainingHeight * 100)} cm gestellt.`);
    };
    for (const b of body.querySelectorAll('button[data-c]')) {
      b.onclick = () => {
        UI.closeDialog();
        startTournament(S.classById(b.dataset.c), allowed);
      };
    }
  });
  return null;
}

function startTournament(cls, allowed) {
  if (!state.horse.saddled) { UI.toast('Sattle dein Pferd und sitz auf – dann kann es losgehen.', 'bad'); return; }
  state.money -= cls.fee;
  buildings.setJumpHeight(cls.height);
  tour = { cls, allowed, next: 1, knocks: 0, refusals: 0, started: false, done: false, t: 0 };
  UI.toast(`Startgeld ${cls.fee} € bezahlt. Sitz auf und reite durch die Startflaggen!`, 'good');
}

function crossed(line, ax, az, bx, bz) {
  // schneidet die Bewegung (a->b) die Linie?
  const d1 = (line.bx - line.ax) * (az - line.az) - (line.bz - line.az) * (ax - line.ax);
  const d2 = (line.bx - line.ax) * (bz - line.az) - (line.bz - line.az) * (bx - line.ax);
  if (Math.sign(d1) === Math.sign(d2)) return false;
  const c = closestOnSegment(bx, bz, line.ax, line.az, line.bx, line.bz);
  return c.d < 0.8;
}

function updateTournament(dt, ox, oz) {
  if (!tour.started) {
    UI.setTourneyHUD(`${tour.cls.name} · Reite durch die <b>Startflaggen</b>`);
    if (crossed(LAY.START_LINE, ox, oz, horse.x, horse.z)) {
      tour.started = true;
      audio.bell();
      UI.toast('Die Zeit läuft!', 'good');
    }
    return;
  }
  tour.t += dt;
  const faults = tour.knocks * 4 + tour.refusals * 4;
  const nextTxt = tour.next <= LAY.COURSE.length ? `Nächster Sprung: <b>${tour.next}</b>` : 'Jetzt durchs <b>Ziel</b>!';
  UI.setTourneyHUD(`⏱ <b>${tour.t.toFixed(1)} s</b> / ${tour.allowed} s · Fehler: <b>${faults}</b> · ${nextTxt}`);
  if (!LAY.inRect(horse.x, horse.z, LAY.ARENA, -0.5)) { endTournament('Reitplatz verlassen – ausgeschieden.'); return; }
  if (tour.next > LAY.COURSE.length && crossed(LAY.FINISH_LINE, ox, oz, horse.x, horse.z)) finishTournament();
}

function endTournament(reason) {
  if (!tour) return;
  UI.toast(reason, 'bad');
  showResults({ eliminated: true, penalties: Infinity, time: tour.t }, reason);
  tour = null;
  UI.setTourneyHUD(null);
  setTimeout(() => buildings.setJumpHeight(trainingHeight), 3000);
}

function finishTournament() {
  const res = S.scoreRound({ knocks: tour.knocks, refusals: tour.refusals, time: tour.t, allowed: tour.allowed });
  audio.applause();
  showResults(res);
  tour = null;
  UI.setTourneyHUD(null);
  setTimeout(() => buildings.setJumpHeight(trainingHeight), 3000);
}

function showResults(res, reason) {
  const cls = tour.cls;
  const rivals = S.rivalResults(cls, tour.allowed, Math.floor(Math.random() * 1e9));
  const me = { name: `${state.rider} mit ${state.horse.name}`, me: true, ...res };
  const ranked = S.rank([...rivals, me]);
  const place = ranked.indexOf(me) + 1;
  let prize = 0;
  if (!res.eliminated && place <= cls.prizes.length) prize = cls.prizes[place - 1];
  state.money += prize;
  if (!res.eliminated && (!state.best[cls.id] || place < state.best[cls.id])) state.best[cls.id] = place;
  if (!res.eliminated) state.horse.bond = Math.min(100, state.horse.bond + 2);
  saveGame();
  const rosette = res.eliminated ? '🐴' : place === 1 ? '🥇' : place === 2 ? '🥈' : place === 3 ? '🥉' : place <= 5 ? '🎀' : '🐴';
  const fmt = (r) => (r.eliminated ? 'ausgeschieden' : `${r.penalties} Fehler · ${r.time.toFixed(2)} s`);
  const html = `<div class="rosette">${rosette}</div>
    <p style="text-align:center"><b>${res.eliminated ? UI.esc(reason ?? 'Ausgeschieden') : `Platz ${place} von ${ranked.length}`}</b>
    ${prize ? `<br>Preisgeld: <b>${prize} €</b>` : ''}${!res.eliminated && place <= 5 && !prize ? '<br>Du bekommst eine Schleife!' : ''}</p>
    <table class="result-table"><tr><th>#</th><th>Reiter/in</th><th>Ergebnis</th></tr>
    ${ranked.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${r.eliminated ? '–' : i + 1}</td><td>${UI.esc(r.name)}</td><td>${fmt(r)}</td></tr>`).join('')}</table>`;
  UI.openDialog(cls.name, html);
}

// ---------------------------------------------------------------- los geht's
boot().catch((e) => {
  console.error(e);
  $('loading-text').textContent = `Fehler beim Starten: ${e.message}`;
});

// Für Tests/Screenshots
window.__lindenhof = {
  player, horse, get state() { return state; }, get horseM() { return horseM; }, get world() { return world; },
  get tour() { return tour; }, get buildings() { return buildings; },
  controls: () => controls, setTime: (m) => { state.minute = m; },
  /** Simulation ohne Rendern vorspulen (für automatische Tests). */
  step(n, dt = 1 / 30, keys = []) {
    for (const k of keys) controls.hold(k, true);
    for (let i = 0; i < n; i++) update(dt);
    for (const k of keys) controls.hold(k, false);
  },
  tap(code) { controls.tap(code); update(1 / 30); },
  startTournament: (id) => startTournament(S.classById(id), S.allowedTime(S.courseLength(LAY.COURSE))),
};
