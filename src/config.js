// Zentrale Spiel-Einstellungen. Hier kann man das Balancing schnell anpassen.

export const TILE = 48;               // Größe einer Kachel in Pixeln
export const MATCH_TIME = 150;        // Matchdauer in Sekunden
export const CAPTURE_TARGET = 100;    // Punkte, die ein Team zum Sieg braucht
export const CAPTURE_RATE = 5;        // Punkte pro Sekunde, wenn nur ein Team in der Zone steht
export const RESPAWN_TIME = 3;        // Sekunden bis zum Wiedereinstieg
export const SPAWN_SHIELD = 1.5;      // Sekunden Schutzschild nach dem Spawn
export const REGEN_DELAY = 3;         // Sekunden ohne Kampf, bevor Leben regeneriert
export const REGEN_RATE = 0.13;       // Anteil der max. Lebenspunkte pro Sekunde
export const BUSH_REVEAL_DIST = 1.9 * TILE; // So nah muss man an einen Busch, um Gegner darin zu sehen
export const TEAM_SIZE = 3;

export const TEAM_NAMES = ['Blau', 'Rot'];
export const COLORS = {
  me: '#5dff7a',
  ally: '#3fa7ff',
  enemy: '#ff4d5e',
  gold: '#ffd23f',
};
