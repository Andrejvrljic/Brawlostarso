// Die Spiellogik eines Matches. Diese Datei benutzt KEIN document/window,
// damit man ein Match auch ohne Browser testen kann (siehe tests/).
import {
  MATCH_TIME, CAPTURE_TARGET, CAPTURE_RATE, RESPAWN_TIME, SPAWN_SHIELD,
  REGEN_DELAY, REGEN_RATE, BUSH_REVEAL_DIST, TEAM_SIZE,
} from './config.js';
import { GameMap } from './map.js';
import { FIGHTERS, getFighter } from './fighters.js';
import { Fighter } from './fighter.js';
import { BotBrain } from './ai.js';
import { clamp, dist, rand, shuffle, pointSegDist } from './math.js';

const BOT_NAMES = [
  'Blitzbert', 'Krawalla', 'Zackig', 'Rumpel', 'Sprotte', 'Knallfrosch',
  'Wirbel', 'Pixelpaul', 'Donnerdora', 'Flitz', 'Schnuppe', 'Kiesel',
];

const NO_INTENT = { mx: 0, my: 0, aim: null, fire: null, superFire: null };

export class Game {
  // mapDef: Eintrag aus MAPS. playerFighterId: null = nur Bots (Demo/Tests).
  constructor({ mapDef, playerFighterId = null, playerName = 'Du', sfx = () => {} }) {
    this.map = new GameMap(mapDef);
    this.sfx = sfx;
    this.fighters = [];
    this.projectiles = [];
    this.lobs = [];
    this.particles = [];
    this.texts = [];
    this.beams = [];
    this.rings = [];
    this.feed = [];

    this.time = MATCH_TIME;
    this.elapsed = 0;
    this.score = [0, 0];
    this.zoneOwner = null; // 0, 1, 'contested' oder null
    this.state = 'countdown';
    this.countdown = 3;
    this.result = null;
    this.shake = 0;

    const names = shuffle(BOT_NAMES.slice());
    for (let team = 0; team < 2; team++) {
      const pool = shuffle(FIGHTERS.map((f) => f.id).filter((id) => !(team === 0 && id === playerFighterId)));
      let p = 0;
      for (let slot = 0; slot < TEAM_SIZE; slot++) {
        const isPlayer = playerFighterId != null && team === 0 && slot === 0;
        const def = isPlayer ? getFighter(playerFighterId) : getFighter(pool[p++ % pool.length]);
        const f = new Fighter(def, team, slot, !isPlayer, isPlayer ? playerName : names.pop());
        if (!isPlayer) f.brain = new BotBrain(f);
        this.fighters.push(f);
        this.spawn(f);
      }
    }
    this.player = playerFighterId != null ? this.fighters[0] : null;
  }

  spawn(f) {
    const list = this.map.spawns[f.team];
    const sp = list[f.slot % list.length];
    f.x = sp.x; f.y = sp.y;
    f.vx = 0; f.vy = 0;
    f.hp = f.maxHp;
    f.alive = true;
    f.shield = SPAWN_SHIELD;
    f.ammo = f.def.ammo;
    f.cooldown = 0;
    f.aim = f.team === 0 ? 0 : Math.PI;
    f.dash = null;
    f.burst = null;
    f.sinceCombat = 99;
  }

  enemiesOf(f) {
    return this.fighters.filter((e) => e.alive && e.team !== f.team);
  }

  // Ist "target" für das Team "team" sichtbar? (Büsche verstecken Gegner)
  isVisibleTo(target, team) {
    if (target.team === team || !target.inBush || target.reveal > 0) return true;
    for (const f of this.fighters) {
      if (f.alive && f.team === team && dist(f.x, f.y, target.x, target.y) < BUSH_REVEAL_DIST) return true;
    }
    return false;
  }

  // Automatisches Zielen auf den nächsten sichtbaren Gegner in Reichweite
  autoAim(f, forSuper = false) {
    const spec = forSuper ? f.def.super : f.def.attack;
    const range = spec.range ?? spec.distance ?? spec.aiRange;
    let best = null, bestD = Infinity;
    for (const e of this.enemiesOf(f)) {
      if (!this.isVisibleTo(e, f.team)) continue;
      const d = dist(f.x, f.y, e.x, e.y);
      if (d > range * 1.05 || d >= bestD) continue;
      if (spec.kind !== 'lob' && !this.map.hasLineOfSight(f.x, f.y, e.x, e.y)) continue;
      best = e; bestD = d;
    }
    if (!best) return null;
    return { angle: Math.atan2(best.y - f.y, best.x - f.x), dist: bestD };
  }

  // ---------------------------------------------------------------- Update

  update(dt, playerIntent = null) {
    dt = Math.min(dt, 0.05);
    this.updateEffects(dt);

    if (this.state === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      if (this.countdown <= 0) { this.state = 'play'; this.sfx('go'); }
      else if (Math.ceil(this.countdown) !== before) this.sfx('tick');
      return;
    }
    if (this.state === 'over') return;

    this.elapsed += dt;
    this.time = Math.max(0, this.time - dt);

    for (const f of this.fighters) f.inBush = f.alive && this.map.isBush(f.x, f.y);

    for (const f of this.fighters) {
      if (!f.alive) {
        f.respawn -= dt;
        if (f.respawn <= 0) this.spawn(f);
        continue;
      }
      const ox = f.x, oy = f.y;
      const intent = f.isBot ? f.brain.update(dt, this) : (playerIntent ?? NO_INTENT);
      this.control(f, intent, dt);
      this.tickFighter(f, dt);
      f.vx = (f.x - ox) / dt;
      f.vy = (f.y - oy) / dt;
    }

    this.separate();
    this.updateProjectiles(dt);
    this.updateLobs(dt);
    this.updateZone(dt);
    this.checkEnd();
  }

  control(f, intent, dt) {
    if (!f.dash) {
      let mx = intent.mx || 0, my = intent.my || 0;
      const m = Math.hypot(mx, my);
      if (m > 1) { mx /= m; my /= m; }
      if (m > 0.05) {
        const p = this.map.moveCircle(f.x, f.y, f.r, mx * f.def.speed * dt, my * f.def.speed * dt);
        f.x = p.x; f.y = p.y;
        f.walk += dt * Math.min(1, m);
        if (intent.aim == null && !f.burst) f.aim = Math.atan2(my, mx);
      }
    }
    if (intent.aim != null && !f.burst) f.aim = intent.aim;
    if (intent.fire) this.tryAttack(f, intent.fire);
    if (intent.superFire) this.trySuper(f, intent.superFire);
  }

  tryAttack(f, { angle, dist: d }) {
    const a = f.def.attack;
    if (!f.alive || f.cooldown > 0 || f.ammo < 1 || f.dash || f.burst) return false;
    f.ammo -= 1;
    f.cooldown = f.def.cooldown;
    f.aim = angle;
    f.sinceCombat = 0;
    f.reveal = 1;
    f.attackCount++;
    switch (a.kind) {
      case 'burst':
        f.burst = { left: a.shots, timer: 0, angle };
        break;
      case 'spread':
        for (let i = 0; i < a.count; i++) {
          const off = a.count > 1 ? (i / (a.count - 1) - 0.5) * a.angle : 0;
          this.spawnBullet(f, angle + off, a, false);
        }
        break;
      case 'shot':
        this.spawnBullet(f, angle, a, false);
        break;
      case 'lob':
        this.spawnLob(f, angle, d, a, false);
        break;
    }
    this.sfx(a.sound ?? 'shoot', f.x, f.y);
    return true;
  }

  trySuper(f, { angle, dist: d }) {
    const s = f.def.super;
    if (!f.alive || f.superCharge < 1 || f.dash) return false;
    f.superCharge = 0;
    f.aim = angle;
    f.sinceCombat = 0;
    f.reveal = 1.2;
    f.superCount++;
    switch (s.kind) {
      case 'ring':
        for (let i = 0; i < s.bullets; i++) this.spawnBullet(f, angle + (i / s.bullets) * Math.PI * 2, s, true);
        break;
      case 'charge':
        f.dash = { angle, left: s.distance, speed: s.speed, damage: s.damage, knock: s.knock, breaks: !!s.breaksCrates, hit: new Set() };
        break;
      case 'beam':
        this.fireBeam(f, angle, s);
        break;
      case 'lob':
        this.spawnLob(f, angle, d, s, true);
        break;
    }
    this.sfx('super', f.x, f.y);
    return true;
  }

  spawnBullet(f, angle, spec, fromSuper) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const muzzle = f.r + 2;
    this.projectiles.push({
      x: f.x + cos * muzzle, y: f.y + sin * muzzle,
      vx: cos * spec.speed, vy: sin * spec.speed,
      angle, owner: f, team: f.team,
      damage: spec.damage, range: spec.range - muzzle, traveled: 0,
      size: spec.size ?? 6, look: spec.look ?? 'bolt', color: f.def.color,
      pierce: !!spec.pierce, breaks: !!spec.breaksCrates, fromSuper, hit: new Set(),
    });
  }

  spawnLob(f, angle, d, spec, fromSuper) {
    const range = spec.range;
    const dd = clamp(d ?? range, 50, range);
    const tx = f.x + Math.cos(angle) * dd, ty = f.y + Math.sin(angle) * dd;
    this.lobs.push({
      sx: f.x, sy: f.y, tx, ty, t: 0,
      dur: spec.flight * (0.55 + 0.45 * dd / range),
      arc: 50 + dd * 0.3,
      owner: f, team: f.team, damage: spec.damage, radius: spec.radius,
      breaks: !!spec.breaksCrates, big: !!spec.big, fromSuper, color: f.def.color,
    });
  }

  fireBeam(f, angle, s) {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const len = this.map.rayLength(f.x, f.y, dx, dy, s.range);
    const x2 = f.x + dx * len, y2 = f.y + dy * len;
    for (const e of this.enemiesOf(f)) {
      if (pointSegDist(e.x, e.y, f.x, f.y, x2, y2) < s.width / 2 + e.r) {
        this.damage(e, s.damage, f, true);
        this.burst(e.x, e.y, '#5ff2ff', 12, 220, 4);
      }
    }
    this.beams.push({ x1: f.x, y1: f.y, x2, y2, width: s.width, life: 0.4, max: 0.4, color: '#5ff2ff' });
    this.burst(x2, y2, '#5ff2ff', 10, 200, 4);
    if (this.player && dist(f.x, f.y, this.player.x, this.player.y) < 600) this.shake = Math.max(this.shake, 6);
  }

  tickFighter(f, dt) {
    const def = f.def;
    f.cooldown = Math.max(0, f.cooldown - dt);
    f.shield = Math.max(0, f.shield - dt);
    f.reveal = Math.max(0, f.reveal - dt);
    f.flash = Math.max(0, f.flash - dt);
    f.sinceCombat += dt;
    if (f.ammo < def.ammo) f.ammo = Math.min(def.ammo, f.ammo + dt / def.reload);
    if (f.sinceCombat > REGEN_DELAY && f.hp < f.maxHp) f.hp = Math.min(f.maxHp, f.hp + f.maxHp * REGEN_RATE * dt);

    if (f.burst) {
      const b = f.burst, a = def.attack;
      b.timer -= dt;
      while (b.timer <= 0 && b.left > 0) {
        this.spawnBullet(f, b.angle + rand(-a.spread, a.spread), a, false);
        b.left--;
        b.timer += a.interval;
      }
      if (b.left <= 0) f.burst = null;
    }

    if (f.dash) {
      const d = f.dash;
      const step = Math.min(d.left, d.speed * dt);
      const cos = Math.cos(d.angle), sin = Math.sin(d.angle);
      if (d.breaks) this.crateFx(this.map.destroyCrates(f.x + cos * (f.r + 8), f.y + sin * (f.r + 8), f.r + 6));
      const p = this.map.moveCircle(f.x, f.y, f.r, cos * step, sin * step);
      const moved = Math.hypot(p.x - f.x, p.y - f.y);
      f.x = p.x; f.y = p.y;
      d.left -= step;
      for (const e of this.enemiesOf(f)) {
        if (d.hit.has(e.id) || dist(f.x, f.y, e.x, e.y) > f.r + e.r + 6) continue;
        d.hit.add(e.id);
        this.damage(e, d.damage, f, true);
        const k = this.map.moveCircle(e.x, e.y, e.r, cos * d.knock, sin * d.knock);
        e.x = k.x; e.y = k.y;
        this.burst(e.x, e.y, '#ffe08a', 10, 240, 4);
        this.shake = Math.max(this.shake, 6);
      }
      if (Math.random() < 0.7) this.particles.push({ x: f.x + rand(-8, 8), y: f.y + f.r * 0.6, vx: rand(-40, 40), vy: rand(-40, 10), life: 0.4, max: 0.4, color: '#c9a77a', size: rand(3, 6) });
      if (d.left <= 0 || moved < step * 0.25) f.dash = null;
    }
  }

  damage(target, amount, source, fromSuper = false) {
    if (!target.alive || target.shield > 0) return 0;
    amount = Math.round(amount);
    target.hp -= amount;
    target.sinceCombat = 0;
    target.flash = 0.12;
    if (source && source !== target) {
      if (!fromSuper) source.superCharge = Math.min(1, source.superCharge + amount / source.def.superCost);
      source.damageDealt += amount;
    }
    this.texts.push({
      x: target.x + rand(-10, 10), y: target.y - target.r - 14, vy: -55,
      text: String(amount), life: 0.9, max: 0.9,
      color: target === this.player ? '#ff6b6b' : '#ffffff',
    });
    this.sfx('hit', target.x, target.y);
    if (target === this.player) this.shake = Math.max(this.shake, 4);
    if (target.hp <= 0) this.kill(target, source);
    return amount;
  }

  kill(target, source) {
    target.hp = 0;
    target.alive = false;
    target.respawn = RESPAWN_TIME;
    target.deaths++;
    target.dash = null;
    target.burst = null;
    target.inBush = false;
    if (source && source !== target) source.kills++;
    this.feed.push({ killer: source?.name ?? '?', killerTeam: source?.team ?? -1, victim: target.name, victimTeam: target.team, life: 4.5 });
    if (this.feed.length > 5) this.feed.shift();
    this.burst(target.x, target.y, target.def.color, 26, 320, 6);
    this.burst(target.x, target.y, '#ffffff', 10, 200, 4);
    this.rings.push({ x: target.x, y: target.y, r: 60, life: 0.35, max: 0.35, color: target.def.color });
    this.sfx('ko', target.x, target.y);
    if (target === this.player) this.shake = Math.max(this.shake, 10);
  }

  // Kämpfer schieben sich leicht auseinander, damit sie nicht übereinander stehen
  separate() {
    const fs = this.fighters;
    for (let i = 0; i < fs.length; i++) {
      const a = fs[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < fs.length; j++) {
        const b = fs[j];
        if (!b.alive) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy), min = a.r + b.r;
        if (d >= min || d < 0.01) continue;
        const push = (min - d) * 0.25;
        const nx = dx / d, ny = dy / d;
        const pa = this.map.resolveCircle(a.x - nx * push, a.y - ny * push, a.r);
        const pb = this.map.resolveCircle(b.x + nx * push, b.y + ny * push, b.r);
        a.x = pa.x; a.y = pa.y; b.x = pb.x; b.y = pb.y;
      }
    }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const total = Math.hypot(p.vx, p.vy) * dt;
      const steps = Math.max(1, Math.ceil(total / 8));
      const sx = (p.vx * dt) / steps, sy = (p.vy * dt) / steps, sl = total / steps;
      let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        p.x += sx; p.y += sy; p.traveled += sl;
        if (p.traveled >= p.range) { dead = true; break; }
        if (this.map.shotBlockedAt(p.x, p.y)) {
          if (p.breaks) this.crateFx(this.map.destroyCrates(p.x, p.y, 10));
          this.burst(p.x - sx, p.y - sy, p.color, 4, 120, 3);
          dead = true;
          break;
        }
        for (const f of this.fighters) {
          if (!f.alive || f.team === p.team || p.hit.has(f.id)) continue;
          if ((f.x - p.x) ** 2 + (f.y - p.y) ** 2 < (f.r + p.size) ** 2) {
            this.damage(f, p.damage, p.owner, p.fromSuper);
            this.burst(p.x, p.y, p.color, 5, 150, 3);
            if (p.pierce) p.hit.add(f.id);
            else { dead = true; break; }
          }
        }
      }
      if (dead) this.projectiles.splice(i, 1);
    }
  }

  updateLobs(dt) {
    for (let i = this.lobs.length - 1; i >= 0; i--) {
      const l = this.lobs[i];
      l.t += dt;
      if (l.t < l.dur) continue;
      this.lobs.splice(i, 1);
      for (const e of this.fighters) {
        if (!e.alive || e.team === l.team) continue;
        if (dist(e.x, e.y, l.tx, l.ty) < l.radius + e.r * 0.5) this.damage(e, l.damage, l.owner, l.fromSuper);
      }
      if (l.breaks) this.crateFx(this.map.destroyCrates(l.tx, l.ty, l.radius * 0.85));
      this.rings.push({ x: l.tx, y: l.ty, r: l.radius, life: 0.4, max: 0.4, color: l.color });
      this.burst(l.tx, l.ty, l.color, l.big ? 40 : 18, l.big ? 380 : 240, l.big ? 7 : 5);
      this.burst(l.tx, l.ty, '#ffffff', 8, 160, 3);
      this.sfx('boom', l.tx, l.ty);
      if (this.player && dist(l.tx, l.ty, this.player.x, this.player.y) < 500) this.shake = Math.max(this.shake, l.big ? 12 : 5);
    }
  }

  updateZone(dt) {
    const z = this.map.zone;
    const n = [0, 0];
    for (const f of this.fighters) {
      f.inZone = f.alive && dist(f.x, f.y, z.x, z.y) < z.r;
      if (f.inZone) n[f.team]++;
    }
    if (n[0] && n[1]) { this.zoneOwner = 'contested'; return; }
    if (!n[0] && !n[1]) { this.zoneOwner = null; return; }
    const t = n[0] ? 0 : 1;
    this.zoneOwner = t;
    // mehr Teammitglieder in der Zone = etwas schneller erobern
    const gain = CAPTURE_RATE * (1 + 0.25 * (n[t] - 1)) * dt;
    this.score[t] = Math.min(CAPTURE_TARGET, this.score[t] + gain);
    for (const f of this.fighters) if (f.inZone && f.team === t) f.zonePoints += gain / n[t];
  }

  checkEnd() {
    if (this.score[0] >= CAPTURE_TARGET) return this.end(0);
    if (this.score[1] >= CAPTURE_TARGET) return this.end(1);
    if (this.time <= 0) {
      const [a, b] = this.score;
      return this.end(Math.abs(a - b) < 0.5 ? -1 : a > b ? 0 : 1);
    }
  }

  end(winner) {
    this.state = 'over';
    this.result = { winner, score: this.score.slice(), elapsed: this.elapsed };
    if (winner === -1) this.sfx('draw');
    else this.sfx(this.player && winner !== this.player.team ? 'lose' : 'win');
  }

  // ---------------------------------------------------------------- Effekte

  burst(x, y, color, n, speed, size) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(0.3, 1) * speed;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.25, 0.6), max: 0.6, color, size: rand(size * 0.5, size) });
    }
    if (this.particles.length > 700) this.particles.splice(0, this.particles.length - 700);
  }

  crateFx(list) {
    for (const c of list) {
      this.burst(c.x, c.y, '#c98b4b', 14, 260, 7);
      this.burst(c.x, c.y, '#8a5a2b', 8, 200, 5);
      this.sfx('crate', c.x, c.y);
    }
  }

  updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 1 - 4 * dt; p.vy *= 1 - 4 * dt;
    }
    for (const list of [this.texts, this.beams, this.rings, this.feed]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i];
        e.life -= dt;
        if (e.life <= 0) list.splice(i, 1);
        else if (e.vy) e.y += e.vy * dt;
      }
    }
    this.shake = Math.max(0, this.shake - dt * 30);
  }
}
