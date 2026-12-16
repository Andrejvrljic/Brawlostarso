// Zeichnet Spielfeld, Kämpfer, Effekte und das HUD auf das Canvas.
import { TILE, CAPTURE_TARGET, COLORS } from './config.js';
import { T } from './map.js';
import { clamp, hash } from './math.js';
import { circle, roundRectPath, outlinedText, FONT } from './draw.js';
import { touchLayout } from './input.js';

const TEAM_TINT = ['rgba(63,167,255,0.28)', 'rgba(255,77,94,0.28)'];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, zoom: 1 };
    this.layers = null;
    this.layerMap = null;
    this.layerVersion = -1;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    // so viel Spielfeld soll mindestens sichtbar sein
    this.cam.zoom = clamp(Math.min(this.w / 1150, this.h / 660), 0.4, 2.2);
  }

  follow(x, y, map, dt, snap = false) {
    const z = this.cam.zoom;
    const hw = this.w / 2 / z, hh = this.h / 2 / z;
    const tx = map.width <= hw * 2 ? map.width / 2 : clamp(x, hw, map.width - hw);
    const ty = map.height <= hh * 2 ? map.height / 2 : clamp(y, hh, map.height - hh);
    if (snap) { this.cam.x = tx; this.cam.y = ty; return; }
    const k = 1 - Math.exp(-dt * 8);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
  }

  toWorld(sx, sy) {
    return { x: (sx - this.w / 2) / this.cam.zoom + this.cam.x, y: (sy - this.h / 2) / this.cam.zoom + this.cam.y };
  }

  toScreen(x, y) {
    return { x: (x - this.cam.x) * this.cam.zoom + this.w / 2, y: (y - this.cam.y) * this.cam.zoom + this.h / 2 };
  }

  // ------------------------------------------------------------ statische Ebenen

  buildLayers(map) {
    const make = () => {
      const c = document.createElement('canvas');
      c.width = map.width; c.height = map.height;
      return c;
    };
    const ground = make(), bushes = make();
    const g = ground.getContext('2d'), b = bushes.getContext('2d');

    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        const x = tx * TILE, y = ty * TILE;
        g.fillStyle = (tx + ty) % 2 ? '#e7c690' : '#e1bd84';
        g.fillRect(x, y, TILE, TILE);
        for (let i = 0; i < 3; i++) {
          g.fillStyle = 'rgba(150,100,50,0.12)';
          circle(g, x + hash(tx, ty, i) * TILE, y + hash(ty, tx, i + 7) * TILE, 1.5 + hash(tx, ty, i + 3) * 2);
        }
      }
    }
    // Krater-Schatten zum Rand hin
    const grad = g.createRadialGradient(map.width / 2, map.height / 2, map.height * 0.2, map.width / 2, map.height / 2, map.width * 0.62);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(90,40,10,0.28)');
    g.fillStyle = grad;
    g.fillRect(0, 0, map.width, map.height);

    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        const t = map.get(tx, ty), x = tx * TILE, y = ty * TILE;
        if (t === T.WATER) this.drawWater(g, map, tx, ty, x, y);
        else if (t === T.WALL) this.drawWall(g, map, tx, ty, x, y);
        else if (t === T.CRATE) this.drawCrate(g, x, y);
        else if (t === T.BUSH) this.drawBush(b, tx, ty, x, y);
      }
    }
    this.layers = { ground, bushes };
    this.layerMap = map;
    this.layerVersion = map.version;
  }

  drawWater(g, map, tx, ty, x, y) {
    g.fillStyle = '#2f9fd8';
    g.fillRect(x, y, TILE, TILE);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    for (let i = 0; i < 2; i++) {
      const wy = y + 12 + i * 22 + hash(tx, ty, i) * 6;
      g.fillRect(x + 8 + hash(ty, tx, i) * 10, wy, 16, 3);
    }
    g.fillStyle = 'rgba(255,255,255,0.35)';
    if (map.get(tx, ty - 1) !== T.WATER) g.fillRect(x, y, TILE, 4);
    if (map.get(tx - 1, ty) !== T.WATER) g.fillRect(x, y, 4, TILE);
    g.fillStyle = 'rgba(0,40,90,0.3)';
    if (map.get(tx, ty + 1) !== T.WATER) g.fillRect(x, y + TILE - 4, TILE, 4);
    if (map.get(tx + 1, ty) !== T.WATER) g.fillRect(x + TILE - 4, y, 4, TILE);
  }

  drawWall(g, map, tx, ty, x, y) {
    const below = map.get(tx, ty + 1) === T.WALL;
    g.fillStyle = '#6b4433';
    g.fillRect(x, y, TILE, TILE);
    g.fillStyle = '#b5794f';
    g.fillRect(x, y, TILE, below ? TILE : TILE - 12);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(x + 6 + hash(tx, ty) * 14, y + 8 + hash(ty, tx) * 10, 14, 6);
    if (map.get(tx, ty - 1) !== T.WALL) {
      g.fillStyle = '#d6956a';
      g.fillRect(x, y, TILE, 4);
    }
    if (!below) {
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(x, y + TILE, TILE, 8);
    }
  }

  drawCrate(g, x, y) {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(x + 4, y + 8, TILE - 6, TILE - 6);
    g.fillStyle = '#8a5a2b';
    roundRectPath(g, x + 3, y + 3, TILE - 6, TILE - 6, 6);
    g.fill();
    g.fillStyle = '#c98b4b';
    roundRectPath(g, x + 7, y + 7, TILE - 14, TILE - 14, 4);
    g.fill();
    g.strokeStyle = '#8a5a2b';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x + 9, y + 9); g.lineTo(x + TILE - 9, y + TILE - 9);
    g.moveTo(x + TILE - 9, y + 9); g.lineTo(x + 9, y + TILE - 9);
    g.stroke();
  }

  drawBush(b, tx, ty, x, y) {
    const blobs = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.5, 0.5]];
    b.fillStyle = '#23803a';
    for (const [bx, by] of blobs) circle(b, x + bx * TILE, y + by * TILE, 15 + hash(tx, ty, bx * 10 + by) * 4);
    b.fillStyle = '#39a94f';
    for (const [bx, by] of blobs) circle(b, x + bx * TILE - 2, y + by * TILE - 3, 10 + hash(ty, tx, bx * 10 + by) * 3);
    b.fillStyle = '#6fd67a';
    for (let i = 0; i < 3; i++) circle(b, x + hash(tx, ty, i + 20) * TILE, y + hash(ty, tx, i + 30) * TILE, 3);
  }

  // ------------------------------------------------------------ Frame

  render(game, view) {
    const ctx = this.ctx;
    const map = game.map;
    if (this.layerMap !== map || this.layerVersion !== map.version) this.buildLayers(map);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#4a2a1c';
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.save();
    const z = this.cam.zoom;
    const sh = game.shake;
    ctx.translate(this.w / 2 + (Math.random() - 0.5) * sh, this.h / 2 + (Math.random() - 0.5) * sh);
    ctx.scale(z, z);
    ctx.translate(-this.cam.x, -this.cam.y);

    ctx.drawImage(this.layers.ground, 0, 0);
    this.drawZone(ctx, game, view.time);

    // Landepunkte von Wurfgeschossen
    for (const l of game.lobs) {
      const k = l.t / l.dur;
      ctx.strokeStyle = l.team === view.viewerTeam ? 'rgba(63,167,255,0.7)' : 'rgba(255,77,94,0.8)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(l.tx, l.ty, l.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(0,0,0,${0.1 + 0.2 * k})`;
      circle(ctx, l.tx, l.ty, l.radius * k);
    }

    const me = view.me;
    if (me && me.alive && view.aim) this.drawAim(ctx, me, view.aim, game);

    const visible = game.fighters.filter((f) => f.alive && game.isVisibleTo(f, view.viewerTeam));
    visible.sort((a, b) => a.y - b.y);
    for (const f of visible) if (!f.inBush) this.drawFighter(ctx, f, view, 1);

    for (const p of game.projectiles) this.drawProjectile(ctx, p);

    ctx.drawImage(this.layers.bushes, 0, 0);
    // Wer im Busch steckt und trotzdem sichtbar ist, wird halbtransparent darüber gezeichnet
    for (const f of visible) if (f.inBush) this.drawFighter(ctx, f, view, f.team === view.viewerTeam ? 0.6 : 0.85);

    for (const l of game.lobs) this.drawLob(ctx, l);
    this.drawEffects(ctx, game);
    for (const f of visible) this.drawBars(ctx, f, view);

    ctx.restore();

    if (view.hud !== false) this.drawHud(ctx, game, view);
  }

  drawZone(ctx, game, time) {
    const z = game.map.zone;
    const o = game.zoneOwner;
    let fill = 'rgba(255,255,255,0.14)';
    if (o === 0 || o === 1) fill = TEAM_TINT[o];
    if (o === 'contested') fill = `rgba(255,210,63,${0.22 + 0.12 * Math.sin(time * 10)})`;
    ctx.fillStyle = fill;
    circle(ctx, z.x, z.y, z.r);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 12]);
    ctx.lineDashOffset = -time * 25;
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // Symbol in der Mitte
    ctx.save();
    ctx.translate(z.x, z.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(-14, -14, 28, 28);
    ctx.fillStyle = o === 0 ? COLORS.ally : o === 1 ? COLORS.enemy : 'rgba(255,255,255,0.6)';
    ctx.fillRect(-8, -8, 16, 16);
    ctx.restore();
  }

  drawAim(ctx, f, aim, game) {
    const spec = aim.kind === 'super' ? f.def.super : f.def.attack;
    const color = aim.kind === 'super' ? 'rgba(255,210,63,0.38)' : 'rgba(255,255,255,0.22)';
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    switch (spec.kind) {
      case 'shot':
      case 'burst': {
        ctx.rotate(aim.angle);
        const w = spec.size * 2 + 10;
        roundRectPath(ctx, f.r, -w / 2, spec.range - f.r, w, w / 2);
        ctx.fill();
        break;
      }
      case 'spread': {
        ctx.rotate(aim.angle);
        const half = spec.angle / 2 + 0.06;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, spec.range, -half, half);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'lob': {
        const d = clamp(aim.dist ?? spec.range, 50, spec.range);
        const tx = Math.cos(aim.angle) * d, ty = Math.sin(aim.angle) * d;
        ctx.lineWidth = 4;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(tx / 2, ty / 2 - 60, tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);
        circle(ctx, tx, ty, spec.radius);
        break;
      }
      case 'ring':
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, spec.range, 0, Math.PI * 2);
        ctx.stroke();
        circle(ctx, 0, 0, spec.range);
        break;
      case 'charge':
        ctx.rotate(aim.angle);
        roundRectPath(ctx, 0, -f.r, spec.distance + f.r, f.r * 2, f.r);
        ctx.fill();
        break;
      case 'beam': {
        const len = game.map.rayLength(f.x, f.y, Math.cos(aim.angle), Math.sin(aim.angle), spec.range);
        ctx.rotate(aim.angle);
        ctx.fillRect(f.r, -spec.width / 2, len - f.r, spec.width);
        break;
      }
    }
    ctx.restore();
  }

  drawFighter(ctx, f, view, alpha) {
    const t = view.time;
    const ally = f.team === view.viewerTeam;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(f.x, f.y);
    // Schatten und Teamring
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(0, f.r * 0.75, f.r * 1.05, f.r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = f === view.me ? COLORS.me : ally ? COLORS.ally : COLORS.enemy;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, f.r * 0.6, f.r * 1.15, f.r * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (f.superCharge >= 1) {
      ctx.strokeStyle = `rgba(255,210,63,${0.55 + 0.35 * Math.sin(t * 8)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, f.r + 9, t * 3, t * 3 + Math.PI * 1.4);
      ctx.stroke();
    }

    const bob = Math.abs(Math.sin(f.walk * 12)) * 3;
    ctx.translate(0, -bob);
    f.def.draw(ctx, f.r, f.aim, t + f.id);
    if (f.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${f.flash * 5})`;
      circle(ctx, 0, 0, f.r * 1.05);
    }
    if (f.shield > 0) {
      ctx.strokeStyle = 'rgba(140,240,255,0.8)';
      ctx.fillStyle = 'rgba(140,240,255,0.15)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, f.r + 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawBars(ctx, f, view) {
    const ally = f.team === view.viewerTeam;
    const color = f === view.me ? COLORS.me : ally ? COLORS.ally : COLORS.enemy;
    const w = 60, h = 9;
    const x = f.x - w / 2, y = f.y - f.r - 26;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    roundRectPath(ctx, x - 2, y - 2, w + 4, h + 4, 5);
    ctx.fill();
    ctx.fillStyle = color;
    roundRectPath(ctx, x, y, w * clamp(f.hp / f.maxHp, 0, 1), h, 4);
    ctx.fill();
    ctx.font = `800 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    outlinedText(ctx, f.name, f.x, y - 3, '#fff', 'rgba(0,0,0,0.8)', 3);
    ctx.font = `800 9px ${FONT}`;
    ctx.textBaseline = 'middle';
    outlinedText(ctx, String(Math.ceil(f.hp)), f.x, y + h / 2 + 0.5, '#fff', 'rgba(0,0,0,0.6)', 2);

    if (f === view.me) {
      // Munition
      const n = f.def.ammo, sw = 18, gap = 3;
      const ax = f.x - (n * sw + (n - 1) * gap) / 2, ay = f.y + f.r + 10;
      for (let i = 0; i < n; i++) {
        const fill = clamp(f.ammo - i, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(ax + i * (sw + gap) - 1, ay - 1, sw + 2, 7);
        ctx.fillStyle = fill >= 1 ? '#ffb02e' : '#a0682a';
        ctx.fillRect(ax + i * (sw + gap), ay, sw * fill, 5);
      }
    }
  }

  drawProjectile(ctx, p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    if (p.look === 'rock') {
      ctx.fillStyle = '#6b513f';
      circle(ctx, 0, 0, p.size);
      ctx.fillStyle = '#a3836a';
      circle(ctx, -1.5, -1.5, p.size * 0.55);
    } else if (p.look === 'laser') {
      ctx.fillStyle = 'rgba(95,242,255,0.35)';
      roundRectPath(ctx, -26, -p.size, 36, p.size * 2, p.size);
      ctx.fill();
      ctx.fillStyle = '#e8fdff';
      roundRectPath(ctx, -18, -p.size * 0.45, 26, p.size * 0.9, p.size * 0.45);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,170,0,0.4)';
      circle(ctx, 0, 0, p.size * 1.8);
      ctx.fillStyle = p.color;
      circle(ctx, 0, 0, p.size);
      ctx.fillStyle = '#fff';
      circle(ctx, 0, 0, p.size * 0.45);
    }
    ctx.restore();
  }

  drawLob(ctx, l) {
    const k = clamp(l.t / l.dur, 0, 1);
    const x = l.sx + (l.tx - l.sx) * k;
    const gy = l.sy + (l.ty - l.sy) * k;
    const y = gy - Math.sin(Math.PI * k) * l.arc;
    const r = l.big ? 16 : 10;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(x, gy, r, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2f3d44';
    circle(ctx, x, y, r + 2);
    ctx.fillStyle = l.color;
    circle(ctx, x, y, r);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    circle(ctx, x - r * 0.3, y - r * 0.3, r * 0.3);
  }

  drawEffects(ctx, game) {
    for (const r of game.rings) {
      const k = 1 - r.life / r.max;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 1 - k;
      ctx.lineWidth = 6 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r * (0.4 + 0.6 * k), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = r.color;
      ctx.globalAlpha = 0.25 * (1 - k);
      circle(ctx, r.x, r.y, r.r * (0.4 + 0.6 * k));
    }
    for (const b of game.beams) {
      const k = b.life / b.max;
      ctx.globalAlpha = k;
      ctx.strokeStyle = b.color;
      ctx.lineCap = 'round';
      ctx.lineWidth = b.width * (0.6 + 0.6 * k);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = b.width * 0.35 * k;
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    for (const p of game.particles) {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.font = `900 18px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of game.texts) {
      ctx.globalAlpha = clamp(t.life / t.max * 1.5, 0, 1);
      outlinedText(ctx, t.text, t.x, t.y, t.color, 'rgba(0,0,0,0.85)', 4);
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ HUD (Bildschirmkoordinaten)

  drawHud(ctx, game, view) {
    const w = this.w, h = this.h;
    const s = clamp(Math.min(w, h) / 640, 0.7, 1.3);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Zeit und Punkte
    const cx = w / 2, top = 10 * s;
    const bw = 150 * s, bh = 20 * s, gap = 46 * s;
    const secs = Math.ceil(game.time);
    ctx.font = `900 ${26 * s}px ${FONT}`;
    outlinedText(ctx, `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, cx, top + bh / 2 + 2 * s, secs <= 15 ? '#ff6b6b' : '#fff', 'rgba(0,0,0,0.8)', 6 * s);
    const bars = [
      { x: cx - gap - bw, score: game.score[0], color: COLORS.ally, align: 'left' },
      { x: cx + gap, score: game.score[1], color: COLORS.enemy, align: 'right' },
    ];
    for (const b of bars) {
      const frac = clamp(b.score / CAPTURE_TARGET, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      roundRectPath(ctx, b.x - 3, top - 3, bw + 6, bh + 6, 8 * s);
      ctx.fill();
      ctx.fillStyle = b.color;
      const fw = bw * frac;
      roundRectPath(ctx, b.align === 'left' ? b.x : b.x + bw - fw, top, fw, bh, 6 * s);
      ctx.fill();
      ctx.font = `900 ${13 * s}px ${FONT}`;
      outlinedText(ctx, `${Math.floor(b.score)}%`, b.x + bw / 2, top + bh / 2 + 1, '#fff', 'rgba(0,0,0,0.7)', 3);
    }
    let status = 'Erobert die Zone!';
    let statusColor = '#fff';
    if (game.zoneOwner === 'contested') { status = 'Zone umkämpft!'; statusColor = COLORS.gold; }
    else if (game.zoneOwner === view.viewerTeam) { status = 'Dein Team erobert die Zone'; statusColor = COLORS.ally; }
    else if (game.zoneOwner !== null) { status = 'Gegner erobern die Zone!'; statusColor = COLORS.enemy; }
    ctx.font = `800 ${13 * s}px ${FONT}`;
    outlinedText(ctx, status, cx, top + bh + 16 * s, statusColor, 'rgba(0,0,0,0.75)', 4);

    // Abschuss-Liste
    ctx.textAlign = 'right';
    ctx.font = `800 ${12 * s}px ${FONT}`;
    game.feed.forEach((e, i) => {
      const y = top + 74 * s + i * 20 * s;
      ctx.globalAlpha = clamp(e.life, 0, 1);
      const vic = e.victimTeam === view.viewerTeam ? COLORS.ally : COLORS.enemy;
      const kil = e.killerTeam === view.viewerTeam ? COLORS.ally : COLORS.enemy;
      outlinedText(ctx, e.victim, w - 12 * s, y, vic, 'rgba(0,0,0,0.8)', 3);
      const vw = ctx.measureText(e.victim).width;
      outlinedText(ctx, ' 💥 ', w - 12 * s - vw, y, '#fff', 'rgba(0,0,0,0.8)', 3);
      const iw = ctx.measureText(' 💥 ').width;
      outlinedText(ctx, e.killer, w - 12 * s - vw - iw, y, kil, 'rgba(0,0,0,0.8)', 3);
    });
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';

    this.drawZoneArrow(ctx, game, s);

    const me = view.me;
    if (view.touch) this.drawTouch(ctx, view, me, s);
    else if (me) this.drawSuperMeter(ctx, me, w / 2, h - 44 * s, 26 * s, 'Rechtsklick / E');

    // Countdown / Respawn
    if (game.state === 'countdown') {
      ctx.font = `900 ${96 * s}px ${FONT}`;
      outlinedText(ctx, String(Math.ceil(game.countdown)), w / 2, h / 2, COLORS.gold, 'rgba(0,0,0,0.8)', 10 * s);
      ctx.font = `800 ${20 * s}px ${FONT}`;
      outlinedText(ctx, 'Haltet die Zone in der Mitte, um Punkte zu sammeln!', w / 2, h / 2 + 70 * s, '#fff', 'rgba(0,0,0,0.8)', 5);
    } else if (game.state === 'play' && game.elapsed < 0.9) {
      ctx.globalAlpha = 1 - game.elapsed / 0.9;
      ctx.font = `900 ${90 * s}px ${FONT}`;
      outlinedText(ctx, 'LOS!', w / 2, h / 2, COLORS.gold, 'rgba(0,0,0,0.8)', 10 * s);
      ctx.globalAlpha = 1;
    }
    if (me && !me.alive && game.state === 'play') {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, h / 2 - 50 * s, w, 100 * s);
      ctx.font = `900 ${32 * s}px ${FONT}`;
      outlinedText(ctx, 'K.O.!', w / 2, h / 2 - 14 * s, COLORS.enemy, 'rgba(0,0,0,0.8)', 6);
      ctx.font = `800 ${18 * s}px ${FONT}`;
      outlinedText(ctx, `Zurück in ${Math.ceil(me.respawn)} …`, w / 2, h / 2 + 22 * s, '#fff', 'rgba(0,0,0,0.8)', 4);
    }
  }

  drawZoneArrow(ctx, game, s) {
    const z = game.map.zone;
    const p = this.toScreen(z.x, z.y);
    const m = 46 * s;
    if (p.x > m && p.x < this.w - m && p.y > m + 50 * s && p.y < this.h - m) return;
    const cx = this.w / 2, cy = this.h / 2;
    const ang = Math.atan2(p.y - cy, p.x - cx);
    const ax = clamp(p.x, m, this.w - m), ay = clamp(p.y, m + 50 * s, this.h - m);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(16 * s, 0);
    ctx.lineTo(-10 * s, -12 * s);
    ctx.lineTo(-10 * s, 12 * s);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  drawSuperMeter(ctx, me, x, y, r, label) {
    const ready = me.superCharge >= 1;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    circle(ctx, x, y, r + 5);
    ctx.fillStyle = ready ? COLORS.gold : '#6b5a2a';
    circle(ctx, x, y, r);
    if (!ready) {
      ctx.fillStyle = COLORS.gold;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * me.superCharge);
      ctx.closePath();
      ctx.fill();
    }
    ctx.font = `900 ${r * 0.5}px ${FONT}`;
    outlinedText(ctx, 'SUPER', x, y, '#fff', 'rgba(0,0,0,0.7)', 3);
    if (label) {
      ctx.font = `700 ${r * 0.42}px ${FONT}`;
      outlinedText(ctx, ready ? `Bereit! (${label})` : label, x, y + r + 14, ready ? COLORS.gold : '#fff', 'rgba(0,0,0,0.7)', 3);
    }
  }

  drawTouch(ctx, view, me, s) {
    const { layout: L, sticks } = view.touch;
    const active = Object.fromEntries(sticks.map((st) => [st.kind, st]));
    const drawStick = (home, st, color, label) => {
      const ox = st ? st.ox : home.x, oy = st ? st.oy : home.y;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      circle(ctx, ox, oy, L.stickMax + 6 * s);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ox, oy, L.stickMax + 6 * s, 0, Math.PI * 2);
      ctx.stroke();
      let kx = ox, ky = oy;
      if (st) {
        const dx = st.x - st.ox, dy = st.y - st.oy, len = Math.hypot(dx, dy);
        const k = len > L.stickMax ? L.stickMax / len : 1;
        kx = ox + dx * k; ky = oy + dy * k;
      }
      ctx.fillStyle = color;
      circle(ctx, kx, ky, 26 * s);
      if (label && !st) {
        ctx.font = `800 ${11 * s}px ${FONT}`;
        outlinedText(ctx, label, ox, oy, '#fff', 'rgba(0,0,0,0.6)', 3);
      }
    };
    drawStick(L.move, active.move, 'rgba(255,255,255,0.55)', 'Laufen');
    drawStick(L.attack, active.attack, 'rgba(255,120,60,0.85)', 'Angriff');
    if (me) {
      const b = L.super;
      if (active.super) {
        const st = active.super;
        const dx = st.x - st.ox, dy = st.y - st.oy, len = Math.hypot(dx, dy);
        const k = len > L.stickMax ? L.stickMax / len : 1;
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        circle(ctx, b.x, b.y, L.stickMax + 6 * s);
        this.drawSuperMeter(ctx, me, b.x + dx * k, b.y + dy * k, b.r, null);
      } else {
        this.drawSuperMeter(ctx, me, b.x, b.y, b.r, null);
      }
    }
  }
}

// Vorschau eines Kämpfers für das Menü
export function drawFighterPreview(canvas, def, t, selected) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const r = w * 0.24;
  ctx.translate(w / 2, h / 2 + (selected ? Math.sin(t * 6) * 3 : 0));
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.8, r * 1.05, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  def.draw(ctx, r, selected ? Math.sin(t * 1.5) * 0.9 + 0.6 : 0.6, t);
}

export { touchLayout };
