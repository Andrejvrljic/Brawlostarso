// Einstiegspunkt im Browser: Menü, Spielschleife und Verbindung von Eingabe, Spiel und Grafik.
import { Game } from './game.js';
import { MAPS } from './maps.js';
import { FIGHTERS, getFighter } from './fighters.js';
import { Renderer, drawFighterPreview } from './render.js';
import { Input } from './input.js';
import { initAudio, playSfx, setMuted, isMuted } from './audio.js';
import { clamp, pick } from './math.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const renderer = new Renderer(canvas);
const input = new Input(canvas);

const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* privat-Modus */ } },
};

let selected = store.get('kk.fighter', FIGHTERS[0].id);
if (!FIGHTERS.some((f) => f.id === selected)) selected = FIGHTERS[0].id;
setMuted(store.get('kk.muted', '0') === '1');

let mode = 'menu';      // 'menu' oder 'play'
let game = null;
let demo = null;        // Bot-Match im Hintergrund des Menüs
let demoFocus = null;
let demoSwitch = 0;
let paused = false;
let endTimer = 0;
let endShown = false;
let pendingFire = null;
let pendingSuper = null;
let currentAim = null;
let last = performance.now();

// ------------------------------------------------------------------ Menü

function statPips(v) {
  return Array.from({ length: 5 }, (_, i) => `<b class="${i < v ? 'on' : ''}"></b>`).join('');
}

function buildMenu() {
  const wrap = $('fighters');
  wrap.innerHTML = '';
  for (const def of FIGHTERS) {
    const card = document.createElement('button');
    card.className = 'card';
    card.type = 'button';
    card.dataset.id = def.id;
    card.innerHTML = `
      <canvas width="160" height="160"></canvas>
      <div class="card-name">${def.name}</div>
      <div class="card-role" style="color:${def.color}">${def.role}</div>
      <div class="stats-mini">
        <div class="stat"><span>Leben</span><i>${statPips(def.stats.hp)}</i></div>
        <div class="stat"><span>Tempo</span><i>${statPips(def.stats.speed)}</i></div>
        <div class="stat"><span>Schaden</span><i>${statPips(def.stats.damage)}</i></div>
        <div class="stat"><span>Reichweite</span><i>${statPips(def.stats.range)}</i></div>
      </div>
      <p class="card-desc">${def.desc}</p>`;
    card.addEventListener('click', () => select(def.id));
    card.addEventListener('dblclick', () => { select(def.id); startGame(); });
    wrap.append(card);
  }
  select(selected);
}

function select(id) {
  selected = id;
  store.set('kk.fighter', id);
  for (const c of document.querySelectorAll('.card')) c.classList.toggle('selected', c.dataset.id === id);
  $('play').textContent = `Spielen mit ${getFighter(id).name}`;
}

function drawPreviews(t) {
  for (const c of document.querySelectorAll('.card')) {
    drawFighterPreview(c.querySelector('canvas'), getFighter(c.dataset.id), t, c.dataset.id === selected);
  }
}

function show(id, on) { $(id).classList.toggle('hidden', !on); }

function updateMuteButton() { $('mute-btn').textContent = isMuted() ? '🔇' : '🔊'; }

// ------------------------------------------------------------------ Spielablauf

function sfxFor(g) {
  return (name, x, y) => {
    if (g !== game || mode !== 'play') return;
    let vol = 1;
    if (x != null) {
      const d = Math.hypot(x - renderer.cam.x, y - renderer.cam.y);
      vol = clamp(1.15 - d / 900, 0, 1);
    }
    playSfx(name, vol);
  };
}

function startGame() {
  initAudio();
  mode = 'play';
  paused = false;
  endShown = false;
  endTimer = 0;
  pendingFire = pendingSuper = null;
  input.reset();
  game = new Game({ mapDef: MAPS[0], playerFighterId: selected });
  game.sfx = sfxFor(game);
  renderer.follow(game.player.x, game.player.y, game.map, 0, true);
  show('menu', false);
  show('end', false);
  show('pause', false);
  show('pause-btn', true);
}

function toMenu() {
  mode = 'menu';
  game = null;
  paused = false;
  show('end', false);
  show('pause', false);
  show('pause-btn', false);
  show('menu', true);
}

function setPaused(p) {
  if (mode !== 'play' || !game || game.state === 'over') return;
  paused = p;
  input.reset();
  show('pause', p);
}

function showEnd() {
  endShown = true;
  const r = game.result, p = game.player;
  const won = r.winner === p.team, draw = r.winner === -1;
  const title = $('end-title');
  title.textContent = draw ? 'Unentschieden' : won ? 'Sieg!' : 'Niederlage';
  title.className = draw ? 'draw' : won ? 'win' : 'lose';
  $('end-sub').textContent = `Blau ${Math.floor(game.score[0])}% : ${Math.floor(game.score[1])}% Rot`;
  const rows = [
    ['K.O.s', p.kills],
    ['Ausgeknockt', p.deaths],
    ['Schaden', p.damageDealt.toLocaleString('de-DE')],
    ['Zonenpunkte', Math.round(p.zonePoints)],
  ];
  $('end-stats').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  show('end', true);
  show('pause-btn', false);
}

// Wandelt einen Touch-Wunsch (Tippen oder Ziehen) in Winkel + Entfernung um
function resolveTouch(req, forSuper) {
  const p = game.player;
  const spec = forSuper ? p.def.super : p.def.attack;
  const range = spec.range ?? spec.distance ?? 400;
  if (req.auto) return game.autoAim(p, forSuper) ?? { angle: p.aim, dist: range };
  return { angle: req.angle, dist: Math.max(0.15, req.mag) * range };
}

function playerIntent(dt) {
  const st = input.read();
  const p = game.player;
  const intent = { mx: st.move.x, my: st.move.y, aim: null, fire: null, superFire: null };
  currentAim = null;
  if (!p.alive || game.state !== 'play') { pendingFire = pendingSuper = null; return intent; }

  if (st.mouseActive) {
    const w = renderer.toWorld(st.mouse.x, st.mouse.y);
    const angle = Math.atan2(w.y - p.y, w.x - p.x);
    const d = Math.hypot(w.x - p.x, w.y - p.y);
    intent.aim = angle;
    currentAim = { kind: 'attack', angle, dist: d };
    if (st.fireHeld) intent.fire = { angle, dist: d };
    if (st.superPressed) intent.superFire = { angle, dist: d };
  } else {
    if (st.fireHeld) intent.fire = game.autoAim(p) ?? { angle: p.aim, dist: p.def.attack.range };
    if (st.superPressed) intent.superFire = game.autoAim(p, true) ?? { angle: p.aim, dist: p.def.super.range ?? 400 };
  }

  // Touch: Wünsche kurz puffern, falls gerade noch Abklingzeit läuft
  if (st.fire.length) pendingFire = { req: st.fire[st.fire.length - 1], ttl: 0.3, count: p.attackCount };
  if (st.super.length) pendingSuper = { req: st.super[st.super.length - 1], ttl: 0.3, count: p.superCount };
  if (pendingFire) intent.fire = resolveTouch(pendingFire.req, false);
  if (pendingSuper) intent.superFire = resolveTouch(pendingSuper.req, true);

  if (st.aimPreview) {
    const spec = st.aimPreview.kind === 'super' ? p.def.super : p.def.attack;
    const range = spec.range ?? spec.distance ?? 400;
    currentAim = { kind: st.aimPreview.kind, angle: st.aimPreview.angle, dist: Math.max(0.15, st.aimPreview.mag) * range };
    intent.aim = st.aimPreview.angle;
  }
  return intent;
}

function afterUpdate(dt) {
  const p = game.player;
  if (pendingFire && (p.attackCount !== pendingFire.count || (pendingFire.ttl -= dt) <= 0)) pendingFire = null;
  if (pendingSuper && (p.superCount !== pendingSuper.count || (pendingSuper.ttl -= dt) <= 0)) pendingSuper = null;
}

function updateDemo(dt) {
  if (!demo || demo.state === 'over') {
    demo = new Game({ mapDef: MAPS[0] });
    demo.countdown = 0.01;
    demoFocus = null;
  }
  demo.update(dt);
  demoSwitch -= dt;
  if (!demoFocus || !demoFocus.alive || demoSwitch <= 0) {
    const alive = demo.fighters.filter((f) => f.alive);
    if (alive.length) demoFocus = pick(alive);
    demoSwitch = 7;
  }
  if (demoFocus) renderer.follow(demoFocus.x, demoFocus.y, demo.map, dt * 0.5);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (mode === 'play' && game) {
    if (!paused) {
      const intent = playerIntent(dt);
      game.update(dt, intent);
      afterUpdate(dt);
    }
    const p = game.player;
    renderer.follow(p.x, p.y, game.map, dt);
    renderer.render(game, {
      viewerTeam: p.team, me: p, aim: paused ? null : currentAim, time: t,
      touch: input.usingTouch ? input.touchView() : null,
    });
    if (game.state === 'over') {
      endTimer += dt;
      if (endTimer > 1.6 && !endShown) showEnd();
    }
  } else {
    updateDemo(dt);
    renderer.render(demo, { viewerTeam: demoFocus?.team ?? 0, me: null, aim: null, time: t, hud: false });
    drawPreviews(t);
  }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ Buttons

$('play').addEventListener('click', startGame);
$('again').addEventListener('click', startGame);
$('to-menu').addEventListener('click', toMenu);
$('resume').addEventListener('click', () => setPaused(false));
$('quit').addEventListener('click', toMenu);
$('pause-btn').addEventListener('click', () => setPaused(!paused));
$('mute-btn').addEventListener('click', () => {
  setMuted(!isMuted());
  store.set('kk.muted', isMuted() ? '1' : '0');
  updateMuteButton();
  initAudio();
});
input.onPause = () => {
  if (mode === 'play') setPaused(!paused);
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'play' && !paused) setPaused(true);
});

buildMenu();
updateMuteButton();
requestAnimationFrame(frame);
