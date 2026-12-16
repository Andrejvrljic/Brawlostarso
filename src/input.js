// Eingabe: Tastatur + Maus am PC, virtuelle Joysticks auf dem Handy/Tablet.
import { clamp } from './math.js';

// Position der Touch-Bedienelemente (in CSS-Pixeln)
export function touchLayout(w, h) {
  const s = clamp(Math.min(w, h) / 420, 0.75, 1.4);
  return {
    s,
    stickMax: 60 * s,
    deadZone: 16 * s,
    move: { x: 110 * s, y: h - 115 * s, r: 60 * s },
    attack: { x: w - 110 * s, y: h - 125 * s, r: 60 * s },
    super: { x: w - 228 * s, y: h - 68 * s, r: 38 * s },
  };
}

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { x: 0, y: 0 };
    this.mouseActive = false;
    this.mouseDown = false;
    this.spaceDown = false;
    this.superQueued = false;
    this.usingTouch = false;
    this.sticks = new Map(); // pointerId -> { kind, ox, oy, x, y }
    this.fireQueue = [];
    this.superQueue = [];
    this.onPause = null;

    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.reset());
    window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && e.button === 0) this.mouseDown = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e, false));
    canvas.addEventListener('pointercancel', (e) => this.up(e, true));
  }

  reset() {
    this.keys.clear();
    this.mouseDown = false;
    this.spaceDown = false;
    this.superQueued = false;
    this.sticks.clear();
    this.fireQueue = [];
    this.superQueue = [];
  }

  key(e, down) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const c = e.code;
    if (down && !e.repeat && (c === 'Escape' || c === 'KeyP')) { this.onPause?.(); return; }
    if (c === 'Space') { this.spaceDown = down; e.preventDefault(); }
    if (down && !e.repeat && (c === 'KeyE' || c === 'KeyQ' || c === 'ShiftLeft' || c === 'ShiftRight')) this.superQueued = true;
    if (c.startsWith('Arrow')) e.preventDefault();
    if (down) this.keys.add(c); else this.keys.delete(c);
  }

  setMouse(e) {
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    this.mouseActive = true;
    this.usingTouch = false;
  }

  down(e) {
    if (e.pointerType === 'mouse') {
      this.setMouse(e);
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.superQueued = true;
      return;
    }
    e.preventDefault();
    this.usingTouch = true;
    const L = touchLayout(window.innerWidth, window.innerHeight);
    const x = e.clientX, y = e.clientY;
    let kind;
    if (Math.hypot(x - L.super.x, y - L.super.y) < L.super.r * 1.35) kind = 'super';
    else if (x > window.innerWidth / 2) kind = 'attack';
    else kind = 'move';
    for (const s of this.sticks.values()) if (s.kind === kind) return; // nur ein Stick pro Art
    const fixed = kind === 'super';
    this.sticks.set(e.pointerId, { kind, ox: fixed ? L.super.x : x, oy: fixed ? L.super.y : y, x, y });
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* egal */ }
  }

  move(e) {
    if (e.pointerType === 'mouse') { this.setMouse(e); return; }
    const s = this.sticks.get(e.pointerId);
    if (s) { s.x = e.clientX; s.y = e.clientY; }
  }

  up(e, cancel) {
    if (e.pointerType === 'mouse') {
      if (e.button === 0) this.mouseDown = false;
      return;
    }
    const s = this.sticks.get(e.pointerId);
    if (!s) return;
    this.sticks.delete(e.pointerId);
    if (cancel || s.kind === 'move') return;
    const L = touchLayout(window.innerWidth, window.innerHeight);
    const dx = s.x - s.ox, dy = s.y - s.oy, len = Math.hypot(dx, dy);
    // Kurz tippen = automatisch zielen, ziehen = selbst zielen
    const req = len < L.deadZone
      ? { auto: true }
      : { angle: Math.atan2(dy, dx), mag: clamp(len / L.stickMax, 0, 1) };
    (s.kind === 'attack' ? this.fireQueue : this.superQueue).push(req);
  }

  // Liefert den aktuellen Eingabezustand und leert die Warteschlangen
  read() {
    const L = touchLayout(window.innerWidth, window.innerHeight);
    const k = this.keys;
    let mx = 0, my = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my += 1;

    let aimPreview = null;
    for (const s of this.sticks.values()) {
      const dx = s.x - s.ox, dy = s.y - s.oy, len = Math.hypot(dx, dy);
      if (s.kind === 'move') {
        if (len > 4) {
          const m = Math.min(1, len / L.stickMax);
          mx += (dx / len) * m;
          my += (dy / len) * m;
        }
      } else if (len >= L.deadZone) {
        aimPreview = { kind: s.kind, angle: Math.atan2(dy, dx), mag: clamp(len / L.stickMax, 0, 1) };
      }
    }

    const out = {
      move: { x: mx, y: my },
      mouse: { x: this.mouse.x, y: this.mouse.y },
      mouseActive: this.mouseActive && !this.usingTouch,
      fireHeld: this.mouseDown || this.spaceDown,
      superPressed: this.superQueued,
      fire: this.fireQueue,
      super: this.superQueue,
      aimPreview,
    };
    this.superQueued = false;
    this.fireQueue = [];
    this.superQueue = [];
    return out;
  }

  touchView() {
    return { layout: touchLayout(window.innerWidth, window.innerHeight), sticks: [...this.sticks.values()] };
  }
}
