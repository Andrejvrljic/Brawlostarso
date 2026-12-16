// Karten-Definitionen.
//
// Legende:
//   .  Boden          #  Wand (blockiert Laufen und Schüsse)
//   B  Busch (man ist darin für Gegner unsichtbar)
//   ~  Wasser (blockiert Laufen, aber nicht Schüsse)
//   X  Kiste (wie eine Wand, kann aber durch manche Supers zerstört werden)
//   1  Spawnpunkt Team Blau (Team Rot bekommt automatisch die gespiegelten Punkte)
//   Z  Mittelpunkt der Zone
//
// Man zeichnet nur die LINKE Hälfte inklusive Mittelspalte. Die rechte Hälfte wird
// punktsymmetrisch (um 180° gedreht) ergänzt. So sind beide Teams immer fair gestellt.

export const MAPS = [
  {
    id: 'kraterkessel',
    name: 'Kraterkessel',
    zoneRadius: 2.3, // in Kacheln
    half: [
      '#################',
      '#BB.......##.....',
      '#BB..XX...##..BB.',
      '#.........##..BB.',
      '#..##..........X.',
      '#..##...BBB....X.',
      '#.......BBB......',
      '#1....~~~....##..',
      '#.....~~~....##..',
      '#1.....XX....BB.Z',
      '#.....~~~........',
      '#1....~~~...BBB..',
      '#.......##..BBB..',
      '#..BB...##.......',
      '#..BB.........XX.',
      '#.......###......',
      '#..XX.....BB.....',
      '#.........BB.....',
      '#################',
    ],
  },
];

// Baut aus der linken Hälfte die komplette Karte (Array von Strings).
export function buildLayout(half) {
  const H = half.length;
  const HW = half[0].length;
  if (H % 2 === 0) throw new Error('Kartenhöhe muss ungerade sein');
  for (const row of half) {
    if (row.length !== HW) throw new Error('Alle Kartenzeilen müssen gleich lang sein');
  }
  const W = HW * 2 - 1;
  const mid = HW - 1;
  const midY = (H - 1) / 2;
  const swap = (c) => (c === '1' ? '2' : c === '2' ? '1' : c);
  const rows = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) {
      if (x < mid || (x === mid && y <= midY)) row += half[y][x];
      else row += swap(half[H - 1 - y][W - 1 - x]);
    }
    rows.push(row);
  }
  return rows;
}
