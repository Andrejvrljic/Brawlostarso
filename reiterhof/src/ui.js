// Alles, was auf dem Bildschirm über dem 3D-Bild liegt (DOM).
import { NEEDS, GAITS, formatClock } from './sim.js';

const $ = (id) => document.getElementById(id);
export { $ };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export { esc };

let lastToast = '';
let lastToastT = 0;
export function toast(msg, kind = '') {
  const now = performance.now();
  if (msg === lastToast && now - lastToastT < 1500) return;
  lastToast = msg;
  lastToastT = now;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  const box = $('toasts');
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), 3800);
}

const cache = {};
function setHTML(id, html) {
  if (cache[id] === html) return;
  cache[id] = html;
  $(id).innerHTML = html;
}
function show(id, on) { $(id).classList.toggle('hidden', !on); }
export { show };

export function updateHUD(state) {
  const night = (state.minute % 1440) >= 21 * 60 || (state.minute % 1440) < 5 * 60;
  setHTML('clock', `${night ? '🌙' : '☀️'} Tag ${state.day} · ${formatClock(state.minute)}`);
  setHTML('money', `💶 ${state.money} €`);
  const inv = state.inv;
  let carry = '';
  if (inv.hayCarry) carry = ' · trägt: Heuballen';
  if (inv.water) carry = ' · trägt: Wassereimer';
  setHTML('inv', `🌾 ${inv.hay} · 🥕 ${inv.carrot} · 🥣 ${inv.oats}${carry}`);
}

const barColor = (v) => (v > 60 ? '#7bc96f' : v > 30 ? '#f2c94c' : '#e2614b');
export function updateHorsePanel(h) {
  setHTML('horse-title', `${esc(h.name)} <span>${esc(h.breed)} · Springen ${Math.round(h.jumping)} · Kondition ${Math.round(h.fitness)}</span>`);
  setHTML('needs', NEEDS.map(({ key, name }) => {
    const v = Math.round(h[key]);
    return `<div class="need"><span>${name}</span><div class="bar"><i style="width:${v}%;background:${barColor(v)}"></i></div></div>`;
  }).join(''));
}

export function updateRidePanel(gaitId, maxId) {
  const maxIdx = GAITS.findIndex((g) => g.id === maxId);
  setHTML('gaits', GAITS.map((g, i) => `<span class="${g.id === gaitId ? 'on' : ''} ${i > maxIdx ? 'locked' : ''}">${g.name}</span>`).join(''));
}

export function setPrompt(html) {
  show('prompt', !!html);
  if (html) setHTML('prompt', html);
}

/** Liste von Aktionen als Buttons. items: [{key, label, off, hold}] */
export function setActions(items, onAction) {
  show('actions', items.length > 0);
  const html = items.map((it) => `<button type="button" data-k="${it.key}" class="${it.off ? 'off' : ''}"><kbd>${it.keyLabel}</kbd>${esc(it.label)}</button>`).join('');
  if (cache.actions === html) return;
  cache.actions = html;
  const box = $('actions');
  box.innerHTML = html;
  for (const b of box.querySelectorAll('button')) {
    const k = b.dataset.k;
    const it = items.find((i) => i.key === k);
    if (it?.hold) {
      const on = (e) => { e.preventDefault(); onAction(k, true); };
      const off = (e) => { e.preventDefault(); onAction(k, false); };
      b.addEventListener('mousedown', on);
      b.addEventListener('touchstart', on, { passive: false });
      b.addEventListener('mouseup', off);
      b.addEventListener('mouseleave', off);
      b.addEventListener('touchend', off);
    } else {
      b.addEventListener('click', () => onAction(k));
    }
  }
}

export function setProgress(v) {
  show('progress', v != null);
  if (v != null) $('progress').firstElementChild.style.width = `${Math.round(v * 100)}%`;
}

export function setTourneyHUD(html) {
  show('tourney-hud', !!html);
  if (html) setHTML('tourney-hud', html);
}

let dialogClose = null;
export function openDialog(title, html, bind, onClose) {
  $('dialog-title').textContent = title;
  $('dialog-body').innerHTML = html;
  show('dialog', true);
  dialogClose = onClose ?? null;
  if (bind) bind($('dialog-body'));
}
export function closeDialog() {
  show('dialog', false);
  const f = dialogClose;
  dialogClose = null;
  if (f) f();
}
export const dialogOpen = () => !$('dialog').classList.contains('hidden');
$('dialog-close').addEventListener('click', closeDialog);
