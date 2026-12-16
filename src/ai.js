// Bot-KI: sucht Ziele, läuft zur Zone, weicht seitlich aus und zieht sich bei wenig Leben zurück.
import { dist, normalize, rand } from './math.js';
import { TILE } from './config.js';

export class BotBrain {
  constructor(f) {
    this.f = f;
    this.target = null;
    this.think = 0;
    this.path = null;
    this.pathKey = '';
    this.repath = 0;
    this.strafe = Math.random() < 0.5 ? 1 : -1;
    this.strafeTimer = rand(0.5, 1.5);
    this.zoneOff = { x: 0, y: 0 };
    this.zoneOffTimer = 0;
    this.seen = 0;
    this.reaction = rand(0.18, 0.4);  // Reaktionszeit, bevor geschossen wird
    this.aimError = rand(0.04, 0.12); // Zielungenauigkeit in Radiant
    this.hold = 0;
    this.stuckCheck = 0.8;
    this.lastX = f.x; this.lastY = f.y;
    this.wantMove = false;
    this.unstick = 0;
    this.unstickDir = { x: 0, y: 0 };
  }

  update(dt, game) {
    const f = this.f, map = game.map, def = f.def, atk = def.attack;
    const intent = { mx: 0, my: 0, aim: null, fire: null, superFire: null };

    this.think -= dt;
    this.repath -= dt;
    this.hold -= dt;
    if (this.think <= 0) {
      this.think = rand(0.15, 0.3);
      this.target = this.pickTarget(game);
    }
    let t = this.target;
    if (t && (!t.alive || !game.isVisibleTo(t, f.team))) t = this.target = null;

    let goal = null, dir = null;
    if (t) {
      const d = dist(f.x, f.y, t.x, t.y);
      const los = map.hasLineOfSight(f.x, f.y, t.x, t.y);
      const ideal = def.ai?.ideal ?? atk.range * 0.7;
      const hpFrac = f.hp / f.maxHp;

      if (hpFrac < 0.3 && t.hp / t.maxHp > hpFrac + 0.1) {
        goal = this.home(game); // Rückzug
      } else if (d > ideal || (!los && atk.kind !== 'lob')) {
        goal = { x: t.x, y: t.y };
      } else {
        const away = normalize(f.x - t.x, f.y - t.y);
        const back = d < ideal * 0.6 ? 0.8 : 0;
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) { this.strafe *= -1; this.strafeTimer = rand(0.6, 1.6); }
        dir = normalize(-away.y * this.strafe + away.x * back, away.x * this.strafe + away.y * back);
        if (!map.circleFree(f.x + dir.x * f.r * 1.5, f.y + dir.y * f.r * 1.5, f.r * 0.9)) this.strafe *= -1;
      }

      intent.aim = Math.atan2(t.y - f.y, t.x - f.x);
      this.seen += dt;
      if (this.seen > this.reaction) {
        const canHit = atk.kind === 'lob' || los;
        if (canHit && d <= atk.range * 0.95 && f.ammo >= 1 && this.hold <= 0) {
          intent.fire = this.aimAt(t, atk);
          this.hold = rand(0.05, 0.45) * (f.ammo < 1.5 ? 1.8 : 1);
        }
        const sp = def.super;
        if (f.superCharge >= 1 && d <= sp.aiRange && (!sp.aiNeedsLos || los)) intent.superFire = this.aimAt(t, sp);
      }
    } else {
      this.seen = 0;
      const z = map.zone;
      this.zoneOffTimer -= dt;
      goal = { x: z.x + this.zoneOff.x, y: z.y + this.zoneOff.y };
      if (this.zoneOffTimer <= 0 || dist(f.x, f.y, goal.x, goal.y) < 24) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * z.r * 0.6;
        this.zoneOff = { x: Math.cos(a) * r, y: Math.sin(a) * r };
        this.zoneOffTimer = rand(1.5, 3.5);
      }
    }

    if (goal) dir = this.steer(goal, map);

    // Festgefahren? Dann kurz in eine zufällige Richtung laufen.
    if (dir && Math.hypot(dir.x, dir.y) > 0.1) this.wantMove = true;
    this.stuckCheck -= dt;
    if (this.stuckCheck <= 0) {
      if (this.wantMove && dist(f.x, f.y, this.lastX, this.lastY) < 10) {
        const a = Math.random() * Math.PI * 2;
        this.unstickDir = { x: Math.cos(a), y: Math.sin(a) };
        this.unstick = 0.45;
        this.path = null;
      }
      this.lastX = f.x; this.lastY = f.y;
      this.stuckCheck = 0.8;
      this.wantMove = false;
    }
    if (this.unstick > 0) { this.unstick -= dt; dir = this.unstickDir; }

    if (dir) { intent.mx = dir.x; intent.my = dir.y; }
    return intent;
  }

  pickTarget(game) {
    const f = this.f;
    const maxD = Math.max(f.def.attack.range + 260, 560);
    let best = null, bestScore = Infinity;
    for (const e of game.fighters) {
      if (!e.alive || e.team === f.team || !game.isVisibleTo(e, f.team)) continue;
      const d = dist(f.x, f.y, e.x, e.y);
      if (d > maxD) continue;
      const score = d - (1 - e.hp / e.maxHp) * 160 - (e === this.target ? 60 : 0);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  // Zielt mit Vorhalt auf die vorhergesagte Position des Ziels
  aimAt(t, spec) {
    const f = this.f;
    const d = dist(f.x, f.y, t.x, t.y);
    let tt = 0;
    if (spec.kind === 'lob') tt = spec.flight * (0.55 + 0.45 * Math.min(1, d / spec.range));
    else if (spec.speed) tt = d / spec.speed;
    const lead = rand(0.4, 1);
    const px = t.x + t.vx * tt * lead, py = t.y + t.vy * tt * lead;
    return {
      angle: Math.atan2(py - f.y, px - f.x) + rand(-this.aimError, this.aimError),
      dist: dist(f.x, f.y, px, py),
    };
  }

  home(game) {
    const list = game.map.spawns[this.f.team];
    return list[this.f.slot % list.length];
  }

  steer(goal, map) {
    const f = this.f;
    if (dist(f.x, f.y, goal.x, goal.y) < 6) return null;
    if (map.walkLineFree(f.x, f.y, goal.x, goal.y, f.r)) {
      this.path = null;
      return normalize(goal.x - f.x, goal.y - f.y);
    }
    const key = `${Math.floor(goal.x / TILE)},${Math.floor(goal.y / TILE)}`;
    if (!this.path || this.repath <= 0 || key !== this.pathKey) {
      this.path = map.findPath(f.x, f.y, goal.x, goal.y);
      this.pathKey = key;
      this.repath = 0.6;
    }
    const path = this.path;
    if (!path || !path.length) return normalize(goal.x - f.x, goal.y - f.y);
    while (path.length > 1 && dist(f.x, f.y, path[0].x, path[0].y) < 16) path.shift();
    // Abkürzen, wenn ein späterer Wegpunkt direkt erreichbar ist
    for (let i = Math.min(3, path.length - 1); i > 0; i--) {
      if (map.walkLineFree(f.x, f.y, path[i].x, path[i].y, f.r)) { path.splice(0, i); break; }
    }
    return normalize(path[0].x - f.x, path[0].y - f.y);
  }
}
