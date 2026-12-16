// Laufzeit-Zustand eines Kämpfers im Match (Spieler oder Bot).
let nextId = 1;

export class Fighter {
  constructor(def, team, slot, isBot, name) {
    this.id = nextId++;
    this.def = def;
    this.team = team;
    this.slot = slot;
    this.isBot = isBot;
    this.name = name;

    this.r = def.radius;
    this.maxHp = def.hp;
    this.hp = def.hp;
    this.x = 0; this.y = 0;
    this.vx = 0; this.vy = 0;
    this.aim = 0;          // Blickrichtung in Radiant
    this.walk = 0;         // für die Lauf-Animation

    this.ammo = def.ammo;
    this.cooldown = 0;
    this.superCharge = 0;  // 0..1

    this.alive = true;
    this.respawn = 0;
    this.shield = 0;
    this.sinceCombat = 99;
    this.reveal = 0;       // > 0: im Busch trotzdem sichtbar (hat gerade angegriffen)
    this.flash = 0;        // weißes Aufblitzen bei Treffer

    this.burst = null;     // laufende Salve
    this.dash = null;      // laufender Ansturm
    this.inBush = false;
    this.inZone = false;

    this.attackCount = 0;
    this.superCount = 0;
    this.kills = 0;
    this.deaths = 0;
    this.damageDealt = 0;
    this.zonePoints = 0;

    this.brain = null;     // KI für Bots
  }
}
