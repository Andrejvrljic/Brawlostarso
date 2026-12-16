// Tests laufen mit `npm test` (Node.js eingebaut, keine Pakete nötig).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, buildLayout } from '../src/maps.js';
import { GameMap, T } from '../src/map.js';
import { Game } from '../src/game.js';
import { FIGHTERS } from '../src/fighters.js';
import { TILE, MATCH_TIME, TEAM_SIZE } from '../src/config.js';

for (const def of MAPS) {
  test(`Karte "${def.name}" ist punktsymmetrisch`, () => {
    const rows = buildLayout(def.half);
    const H = rows.length, W = rows[0].length;
    const swap = (c) => (c === '1' ? '2' : c === '2' ? '1' : c);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        assert.equal(rows[y][x], swap(rows[H - 1 - y][W - 1 - x]), `Unterschied bei ${x},${y}`);
      }
    }
  });

  test(`Karte "${def.name}" hat genug Spawns und eine Zone`, () => {
    const map = new GameMap(def);
    assert.equal(map.spawns[0].length, TEAM_SIZE);
    assert.equal(map.spawns[1].length, TEAM_SIZE);
    assert.ok(map.zone.r > 0);
  });

  test(`Karte "${def.name}": von jedem Spawn führt ein Weg zur Zone`, () => {
    const map = new GameMap(def);
    for (const sp of [...map.spawns[0], ...map.spawns[1]]) {
      const path = map.findPath(sp.x, sp.y, map.zone.x, map.zone.y);
      assert.ok(path && path.length > 0, `kein Weg von ${sp.x},${sp.y}`);
    }
  });
}

test('Kreise werden aus Wänden herausgeschoben', () => {
  const map = new GameMap(MAPS[0]);
  // linke Randwand ist Spalte 0
  const p = map.resolveCircle(TILE + 5, 5.5 * TILE, 20);
  assert.ok(p.x >= TILE + 20 - 0.01, `x=${p.x}`);
  assert.equal(map.get(0, 5), T.WALL);
});

test('Sichtlinie wird von Wänden blockiert', () => {
  const map = new GameMap(MAPS[0]);
  // In Zeile 4 stehen Wände in Spalte 3 und 4
  assert.equal(map.hasLineOfSight(2.5 * TILE, 4.5 * TILE, 5.5 * TILE, 4.5 * TILE), false);
  // Zeile 1, Spalten 3 bis 9 sind frei
  assert.equal(map.hasLineOfSight(3.5 * TILE, 1.5 * TILE, 9.5 * TILE, 1.5 * TILE), true);
});

test('Alle Kämpfer haben vollständige Werte', () => {
  const ids = new Set();
  for (const f of FIGHTERS) {
    assert.ok(!ids.has(f.id), `doppelte id ${f.id}`);
    ids.add(f.id);
    for (const key of ['name', 'role', 'desc', 'color', 'hp', 'speed', 'radius', 'ammo', 'reload', 'cooldown', 'attack', 'super', 'superCost', 'stats', 'draw']) {
      assert.ok(f[key] !== undefined, `${f.id}: ${key} fehlt`);
    }
    assert.ok(['shot', 'burst', 'spread', 'lob'].includes(f.attack.kind), `${f.id}: unbekannte Angriffsart`);
    assert.ok(['ring', 'charge', 'beam', 'lob'].includes(f.super.kind), `${f.id}: unbekannte Super-Art`);
    assert.ok(f.radius * 2 <= TILE, `${f.id}: zu groß für 1 Kachel breite Gänge`);
  }
});

test('Schaden lädt die Super auf und Schilde schützen', () => {
  const g = new Game({ mapDef: MAPS[0], playerFighterId: 'funke' });
  const a = g.fighters[0], b = g.fighters[3];
  b.shield = 0;
  g.damage(b, 500, a);
  assert.equal(b.hp, b.maxHp - 500);
  assert.ok(a.superCharge > 0);
  b.shield = 1;
  g.damage(b, 500, a);
  assert.equal(b.hp, b.maxHp - 500);
});

test('Jede Angriffs- und Super-Art lässt sich auslösen', () => {
  for (const def of FIGHTERS) {
    const g = new Game({ mapDef: MAPS[0], playerFighterId: def.id });
    g.state = 'play';
    const p = g.player;
    assert.equal(g.tryAttack(p, { angle: 0, dist: 200 }), true, `${def.id}: Angriff`);
    p.superCharge = 1;
    p.burst = null;
    assert.equal(g.trySuper(p, { angle: 0, dist: 200 }), true, `${def.id}: Super`);
    for (let i = 0; i < 120; i++) g.update(1 / 60, null);
  }
});

test('Ein komplettes Bot-Match läuft fehlerfrei bis zum Ende', () => {
  const g = new Game({ mapDef: MAPS[0] });
  const dt = 1 / 30;
  let steps = 0;
  while (g.state !== 'over' && steps < (MATCH_TIME + 10) / dt) {
    g.update(dt);
    steps++;
    if (steps % 30 === 0) {
      for (const f of g.fighters) {
        assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y), `${f.name} hat ungültige Position`);
        assert.ok(f.x > 0 && f.y > 0 && f.x < g.map.width && f.y < g.map.height, `${f.name} ist außerhalb der Karte`);
      }
    }
  }
  assert.equal(g.state, 'over');
  assert.ok([-1, 0, 1].includes(g.result.winner));
  const damage = g.fighters.reduce((s, f) => s + f.damageDealt, 0);
  assert.ok(damage > 0, 'Bots sollten sich gegenseitig treffen');
  assert.ok(g.score[0] + g.score[1] > 0, 'Bots sollten die Zone erobern');
});
