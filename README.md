# Kraterkrawall 💥

Ein **3-gegen-3-Arena-Brawler** fürs Browserfenster – mit eigenen Kämpfern, eigener Grafik und eigenem Spielmodus.
Läuft am PC (Tastatur + Maus) und auf Handy/Tablet (Touch-Joysticks, quer halten).

**Spielmodus „Kraterzone“:** In der Mitte des Kraters liegt eine Zone. Steht nur dein Team darin, füllt sich eure Leiste.
Wer zuerst 100 % hat, gewinnt. Ist die Zeit (2:30) um, gewinnt das Team mit mehr Prozent.

## Kämpfer

| Kämpfer | Rolle | Angriff | Super |
|---|---|---|---|
| **Funke** | Flitzer | Salve aus 3 Blitzen | Blitzring in alle Richtungen |
| **Brocken** | Panzer | Fächer aus 5 Steinen (kurz) | Ansturm, schubst Gegner weg, zertrümmert Kisten |
| **Lyra** | Scharfschützin | Weiter, harter Laserschuss | Laserstrahl, trifft alle in einer Linie |
| **Kessel** | Werfer | Trank-Wurf über Wände | Riesenblase, sprengt Kisten |

Außerdem: Büsche zum Verstecken, Wasser (blockiert Laufen, nicht Schüsse), zerstörbare Kisten,
Munition, die nachlädt, Lebensregeneration außerhalb des Kampfes und Bots mit eigener KI.

## Online spielen

Das Spiel wird automatisch auf **Cloudflare Pages** veröffentlicht (`.github/workflows/deploy.yml`):

- Jeder Merge in `main` aktualisiert die Live-Version, normalerweise **https://kraterkrawall.pages.dev**.
  Die genaue Adresse steht nach jedem Lauf unter **Actions → Veröffentlichen** in der Zusammenfassung.
- Jeder Pull Request bekommt einen eigenen **Vorschau-Link** als Kommentar. So kann man Änderungen
  (auch am iPad) ausprobieren, bevor man mergt.

Einmalig nötig: Die Repository-Secrets `CLOUDFLARE_API_TOKEN` (Berechtigung „Cloudflare Pages: Edit“)
und `CLOUDFLARE_ACCOUNT_ID` unter **Settings → Secrets and variables → Actions** anlegen.

## Starten

Du brauchst nur [Node.js](https://nodejs.org) (Version 18 oder neuer). Es müssen keine Pakete installiert werden.

```bash
npm start
```

Dann im Browser **http://localhost:8080** öffnen.

> Warum ein Server? Das Spiel benutzt JavaScript-Module. Die laden Browser nicht, wenn man
> `index.html` einfach doppelklickt. Alternativ geht auch `python3 -m http.server 8080`.

**Auf dem Handy testen:** Handy und PC ins gleiche WLAN, `npm start` auf dem PC, dann auf dem Handy
`http://<IP-deines-PCs>:8080` öffnen.

## Steuerung

| | PC | Handy |
|---|---|---|
| Laufen | WASD / Pfeiltasten | linke Bildschirmhälfte ziehen |
| Zielen + Angriff | Maus + Linksklick (oder Leertaste) | rechts ziehen und loslassen |
| Auto-Ziel | – | rechts kurz tippen |
| Super | Rechtsklick oder E | gelben Knopf tippen oder ziehen |
| Pause | Esc oder P | ❚❚ oben links |

## Tests

```bash
npm test
```

Die Tests prüfen unter anderem, ob die Karte fair (punktsymmetrisch) ist, ob jeder Spawn die Zone erreichen kann
und ob ein komplettes Bot-Match ohne Fehler durchläuft. Bei jedem Pull Request laufen sie automatisch auf GitHub.

## Projektaufbau

```
index.html        Seite mit Menü, Pause- und Endbildschirm
style.css         Aussehen der Menüs
server.js         kleiner Webserver für `npm start`
src/
  main.js         Start, Menü, Spielschleife
  game.js         Spiellogik eines Matches (Treffer, Zone, Respawn …)
  fighters.js     ALLE Kämpfer: Werte + Aussehen  ← hier neue Kämpfer bauen
  maps.js         ALLE Karten als Text            ← hier neue Karten bauen
  map.js          Kollision, Sichtlinie, Wegfindung
  ai.js           Bot-KI
  input.js        Tastatur, Maus, Touch
  render.js       Zeichnen von Spielfeld, Effekten und HUD
  audio.js        Soundeffekte (werden live erzeugt, keine Dateien)
  config.js       Balancing: Matchdauer, Respawn-Zeit, Eroberungstempo …
tests/            automatische Tests
```

## Mitmachen

Wie man mitcodet (Branches, Pull Requests, neue Kämpfer/Karten), steht in **[CONTRIBUTING.md](CONTRIBUTING.md)**.
