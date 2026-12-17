// Eingabe: Tastatur, Maus (Kamera drehen) und Touch (Joystick + Kamera-Wischen).

export class Controls {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set(); // in diesem Frame neu gedrückt
    this.yaw = Math.PI; // Kamera schaut anfangs nach Norden (-z)
    this.pitch = 0.32;
    this.zoom = 1;
    this.lastLook = -10;
    this.time = 0;
    this.move = { x: 0, y: 0 }; // Touch-Joystick
    this.touchMode = false;
    this.enabled = true;

    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // Maus: ziehen = Kamera drehen
    let drag = null;
    canvas.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY }; });
    addEventListener('mouseup', () => { drag = null; });
    addEventListener('mousemove', (e) => {
      if (!drag || !this.enabled) return;
      this.look(e.clientX - drag.x, e.clientY - drag.y);
      drag = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      this.zoom = Math.min(2.2, Math.max(0.45, this.zoom * (1 + Math.sign(e.deltaY) * 0.1)));
    }, { passive: true });

    // Touch: linke Hälfte Joystick, rechte Hälfte Kamera
    this.stick = document.getElementById('stick');
    this.knob = document.getElementById('knob');
    const touches = new Map();
    canvas.addEventListener('touchstart', (e) => {
      this.setTouchMode(true);
      for (const t of e.changedTouches) {
        const left = t.clientX < innerWidth * 0.45;
        touches.set(t.identifier, { left, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY });
        if (left) this.showStick(t.clientX, t.clientY);
      }
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        const s = touches.get(t.identifier);
        if (!s) continue;
        if (s.left) {
          const dx = t.clientX - s.x0, dy = t.clientY - s.y0;
          const len = Math.hypot(dx, dy), max = 55;
          const k = len > max ? max / len : 1;
          this.move.x = (dx * k) / max;
          this.move.y = (dy * k) / max;
          this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
        } else {
          this.look((t.clientX - s.x) * 1.3, (t.clientY - s.y) * 1.3);
        }
        s.x = t.clientX;
        s.y = t.clientY;
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        const s = touches.get(t.identifier);
        if (s?.left) {
          this.move.x = this.move.y = 0;
          this.stick.classList.add('hidden');
        }
        touches.delete(t.identifier);
      }
    };
    canvas.addEventListener('touchend', end);
    canvas.addEventListener('touchcancel', end);
  }

  setTouchMode(on) {
    if (this.touchMode === on) return;
    this.touchMode = on;
    document.body.classList.toggle('touch', on);
  }

  showStick(x, y) {
    this.stick.classList.remove('hidden');
    this.stick.style.left = `${x - 60}px`;
    this.stick.style.top = `${y - 60}px`;
    this.knob.style.transform = 'translate(0, 0)';
  }

  look(dx, dy) {
    this.yaw -= dx * 0.005;
    this.pitch = Math.min(1.25, Math.max(-0.15, this.pitch + dy * 0.004));
    this.lastLook = this.time;
  }

  /** Virtuelle Taste (Touch-Buttons). */
  tap(code) { this.pressed.add(code); }
  hold(code, on) { if (on) { if (!this.keys.has(code)) this.pressed.add(code); this.keys.add(code); } else this.keys.delete(code); }

  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes) { return codes.some((c) => this.pressed.has(c)); }

  /** Bewegungsrichtung (x = rechts, y = vorwärts), -1..1 */
  axis() {
    let x = 0, y = 0;
    if (this.down('KeyW', 'ArrowUp')) y += 1;
    if (this.down('KeyS', 'ArrowDown')) y -= 1;
    if (this.down('KeyA', 'ArrowLeft')) x -= 1;
    if (this.down('KeyD', 'ArrowRight')) x += 1;
    if (this.move.x || this.move.y) {
      x = this.move.x;
      y = -this.move.y;
    }
    return { x, y };
  }

  endFrame(dt) {
    this.time += dt;
    this.pressed.clear();
  }
}
