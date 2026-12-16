// Spielfeld: Kacheln, Kollision, Sichtlinie und Wegfindung.
import { TILE } from './config.js';
import { clamp } from './math.js';
import { buildLayout } from './maps.js';

export const T = { FLOOR: 0, WALL: 1, BUSH: 2, WATER: 3, CRATE: 4 };

const CHAR_TO_TILE = {
  '.': T.FLOOR, '#': T.WALL, 'B': T.BUSH, '~': T.WATER, 'X': T.CRATE,
  '1': T.FLOOR, '2': T.FLOOR, 'Z': T.FLOOR,
};

const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// Kleine Prioritätswarteschlange für die Wegfindung
class MinHeap {
  constructor() { this.items = []; this.prios = []; }
  get size() { return this.items.length; }
  push(item, prio) {
    const it = this.items, pr = this.prios;
    let i = it.length;
    it.push(item); pr.push(prio);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (pr[p] <= prio) break;
      it[i] = it[p]; pr[i] = pr[p];
      i = p;
    }
    it[i] = item; pr[i] = prio;
  }
  pop() {
    const it = this.items, pr = this.prios;
    const top = it[0];
    const lastItem = it.pop(), lastPrio = pr.pop();
    if (it.length) {
      let i = 0;
      const len = it.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= len) break;
        if (c + 1 < len && pr[c + 1] < pr[c]) c++;
        if (pr[c] >= lastPrio) break;
        it[i] = it[c]; pr[i] = pr[c];
        i = c;
      }
      it[i] = lastItem; pr[i] = lastPrio;
    }
    return top;
  }
}

export const blocksMove =(t) => t === T.WALL || t === T.WATER || t === T.CRATE;
export const blocksShot = (t) => t === T.WALL || t === T.CRATE;

export class GameMap {
  constructor(def) {
    const rows = buildLayout(def.half);
    this.name = def.name;
    this.h = rows.length;
    this.w = rows[0].length;
    this.width = this.w * TILE;
    this.height = this.h * TILE;
    this.tiles = new Uint8Array(this.w * this.h);
    this.spawns = [[], []];
    this.zone = null;
    this.version = 0; // wird erhöht, wenn sich Kacheln ändern (z. B. Kiste zerstört)

    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const ch = rows[y][x];
        const t = CHAR_TO_TILE[ch];
        if (t === undefined) throw new Error(`Unbekanntes Kartenzeichen '${ch}' bei ${x},${y}`);
        this.tiles[y * this.w + x] = t;
        const c = this.tileCenter(x, y);
        if (ch === '1') this.spawns[0].push(c);
        if (ch === '2') this.spawns[1].push(c);
        if (ch === 'Z') this.zone = { x: c.x, y: c.y, r: def.zoneRadius * TILE };
      }
    }
    if (!this.zone) throw new Error('Karte hat keine Zone (Z)');
    // Spawns von oben nach unten sortieren, damit Slot 0/1/2 vorhersehbar sind
    for (const list of this.spawns) list.sort((a, b) => a.y - b.y);
  }

  tileCenter(tx, ty) {
    return { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
  }

  get(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return T.WALL;
    return this.tiles[ty * this.w + tx];
  }

  set(tx, ty, t) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return;
    this.tiles[ty * this.w + tx] = t;
    this.version++;
  }

  tileAt(x, y) {
    return this.get(Math.floor(x / TILE), Math.floor(y / TILE));
  }

  isBush(x, y) { return this.tileAt(x, y) === T.BUSH; }
  shotBlockedAt(x, y) { return blocksShot(this.tileAt(x, y)); }
  walkable(tx, ty) { return !blocksMove(this.get(tx, ty)); }

  // Ruft fn(tx, ty, tile) für alle Kacheln auf, die ein Kreis berühren könnte
  forTilesNear(x, y, r, fn) {
    const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE);
    const y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (fn(tx, ty, this.get(tx, ty)) === false) return;
      }
    }
  }

  // Ist an dieser Stelle Platz für einen Kreis mit Radius r?
  circleFree(x, y, r) {
    let free = true;
    this.forTilesNear(x, y, r, (tx, ty, t) => {
      if (!blocksMove(t)) return;
      const cx = clamp(x, tx * TILE, tx * TILE + TILE);
      const cy = clamp(y, ty * TILE, ty * TILE + TILE);
      if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) { free = false; return false; }
    });
    return free;
  }

  // Schiebt einen Kreis aus allen blockierenden Kacheln heraus
  resolveCircle(x, y, r) {
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      this.forTilesNear(x, y, r, (tx, ty, t) => {
        if (!blocksMove(t)) return;
        const rx = tx * TILE, ry = ty * TILE;
        const cx = clamp(x, rx, rx + TILE), cy = clamp(y, ry, ry + TILE);
        const dx = x - cx, dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) return;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          x += (dx / d) * (r - d);
          y += (dy / d) * (r - d);
        } else {
          // Mittelpunkt steckt in der Kachel: auf kürzestem Weg hinaus
          const left = x - rx, right = rx + TILE - x, top = y - ry, bottom = ry + TILE - y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) x = rx - r;
          else if (m === right) x = rx + TILE + r;
          else if (m === top) y = ry - r;
          else y = ry + TILE + r;
        }
        moved = true;
      });
      if (!moved) break;
    }
    return { x, y };
  }

  // Bewegt einen Kreis in kleinen Schritten, damit er nicht durch Wände tunnelt
  moveCircle(x, y, r, dx, dy) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (r * 0.5)));
    let p = { x, y };
    for (let i = 0; i < steps; i++) p = this.resolveCircle(p.x + dx / steps, p.y + dy / steps, r);
    return p;
  }

  // Können Schüsse von A nach B fliegen?
  hasLineOfSight(x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.ceil(d / (TILE / 4));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.shotBlockedAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
    }
    return true;
  }

  // Kann ein Kreis mit Radius r von A nach B laufen?
  walkLineFree(x0, y0, x1, y1, r) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(d / 10));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (!this.circleFree(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r * 0.95)) return false;
    }
    return true;
  }

  // Wie weit kommt ein Strahl, bevor er eine Wand trifft?
  rayLength(x0, y0, dx, dy, max) {
    const step = TILE / 6;
    for (let d = step; d <= max; d += step) {
      if (this.shotBlockedAt(x0 + dx * d, y0 + dy * d)) return d;
    }
    return max;
  }

  // Zerstört Kisten im Radius. Gibt die Mittelpunkte der zerstörten Kisten zurück.
  destroyCrates(x, y, r) {
    const broken = [];
    this.forTilesNear(x, y, r, (tx, ty, t) => {
      if (t !== T.CRATE) return;
      const cx = clamp(x, tx * TILE, tx * TILE + TILE);
      const cy = clamp(y, ty * TILE, ty * TILE + TILE);
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        this.set(tx, ty, T.FLOOR);
        broken.push(this.tileCenter(tx, ty));
      }
    });
    return broken;
  }

  nearestWalkable(tx, ty) {
    if (this.walkable(tx, ty)) return { tx, ty };
    for (let rad = 1; rad < 6; rad++) {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          if (this.walkable(tx + dx, ty + dy)) return { tx: tx + dx, ty: ty + dy };
        }
      }
    }
    return null;
  }

  // A*-Suche über das Kachelgitter (diagonal kostet √2, damit die Wege für beide
  // Teams gleich gut sind). Gibt eine Liste von Wegpunkten (Weltkoordinaten) zurück.
  findPath(sx, sy, gx, gy) {
    const W = this.w;
    const s = this.nearestWalkable(Math.floor(sx / TILE), Math.floor(sy / TILE));
    const g = this.nearestWalkable(Math.floor(gx / TILE), Math.floor(gy / TILE));
    if (!s || !g) return null;
    const si = s.ty * W + s.tx, gi = g.ty * W + g.tx;
    if (si === gi) return [this.tileCenter(g.tx, g.ty)];

    const n = W * this.h;
    const prev = new Int32Array(n).fill(-1);
    const cost = new Float64Array(n).fill(Infinity);
    const closed = new Uint8Array(n);
    const heuristic = (i) => {
      const dx = Math.abs((i % W) - g.tx), dy = Math.abs(((i / W) | 0) - g.ty);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    };
    const open = new MinHeap();
    cost[si] = 0;
    prev[si] = si;
    open.push(si, heuristic(si));
    while (open.size) {
      const c = open.pop();
      if (c === gi) break;
      if (closed[c]) continue;
      closed[c] = 1;
      const cx = c % W, cy = (c / W) | 0;
      for (const [dx, dy] of DIRS8) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.walkable(nx, ny)) continue;
        // keine Ecken abschneiden
        if (dx && dy && (!this.walkable(cx + dx, cy) || !this.walkable(cx, cy + dy))) continue;
        const ni = ny * W + nx;
        const nc = cost[c] + (dx && dy ? Math.SQRT2 : 1);
        if (nc >= cost[ni] - 1e-9) continue;
        cost[ni] = nc;
        prev[ni] = c;
        open.push(ni, nc + heuristic(ni));
      }
    }
    if (prev[gi] === -1) return null;
    const path = [];
    for (let c = gi; c !== si; c = prev[c]) path.push(this.tileCenter(c % W, (c / W) | 0));
    return path.reverse();
  }
}
