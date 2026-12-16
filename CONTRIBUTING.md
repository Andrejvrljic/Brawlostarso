# Mitcoden an Kraterkrawall

Schön, dass du mitmachst! Hier steht alles, was du brauchst, um loszulegen.

## 1. Einrichten

```bash
git clone https://github.com/Andrejvrljic/Brawlostarso.git
cd Brawlostarso
npm start          # Spiel läuft auf http://localhost:8080
npm test           # Tests laufen lassen
```

Es gibt **keine** Abhängigkeiten – kein `npm install` nötig. Ein Editor wie VS Code reicht.

## 2. So arbeiten wir zusammen

1. Den neuesten Stand holen: `git checkout main && git pull`
2. Einen eigenen Branch anlegen, z. B. `git checkout -b neuer-kaempfer-frost`
3. Programmieren, im Browser testen (Seite neu laden), `npm test` laufen lassen
4. Committen und pushen: `git push -u origin neuer-kaempfer-frost`
5. Auf GitHub einen **Pull Request** gegen `main` öffnen. Der andere schaut drüber, dann wird gemergt.

Tipp: Lieber viele kleine Pull Requests als einen riesigen. Dann gibt es weniger Konflikte.

## 3. Einen neuen Kämpfer bauen

Alles passiert in **`src/fighters.js`**:

1. Eine Zeichenfunktion schreiben, z. B. `function drawFrost(ctx, r, aim, t) { … }`.
   - `ctx` ist schon in die Mitte des Kämpfers verschoben, `r` ist der Radius,
     `aim` die Blickrichtung (Radiant), `t` die Zeit für Animationen.
   - Die Helfer `circle`, `roundRectPath`, `starPath` und `eyes` kannst du benutzen.
2. Ein neues Objekt in die Liste `FIGHTERS` einfügen. Am einfachsten einen bestehenden Kämpfer kopieren
   und die Werte ändern. Eine eindeutige `id` nicht vergessen.
3. Seite neu laden: Der Kämpfer taucht automatisch im Menü auf. Auch die Bots spielen ihn.
4. `npm test` prüft, ob alle nötigen Werte da sind.

Angriffsarten (`attack.kind`): `shot`, `burst`, `spread`, `lob`.
Super-Arten (`super.kind`): `ring`, `charge`, `beam`, `lob`.
Eine **ganz neue** Art (z. B. Heilung oder Teleport) baust du in `src/game.js` in `tryAttack` bzw. `trySuper` ein.
In `src/render.js` (`drawAim`) kommt dann die Zielanzeige dazu und in `src/ai.js` das Verhalten der Bots.

## 4. Eine neue Karte bauen

In **`src/maps.js`** einen neuen Eintrag zu `MAPS` hinzufügen. Man zeichnet nur die **linke Hälfte**
inklusive Mittelspalte. Die rechte Hälfte wird automatisch gespiegelt, damit es fair bleibt.

```
.  Boden     #  Wand     B  Busch     ~  Wasser     X  Kiste
1  Spawn (genau 3 Stück)              Z  Zonenmitte (in der letzten Spalte, mittlere Zeile)
```

Die Höhe muss ungerade sein und alle Zeilen müssen gleich lang sein. `npm test` prüft, ob jeder Spawn
die Zone erreichen kann. Im Moment startet das Spiel immer `MAPS[0]`. Eine Kartenauswahl im Menü wäre
ein gutes nächstes Projekt!

## 5. Ideen für die nächsten Schritte

- [ ] Kartenauswahl im Menü + zweite Karte
- [ ] Neuer Kämpfer (Heiler? Fallensteller?)
- [ ] Neuer Spielmodus, z. B. „Jeder gegen jeden“
- [ ] Power-ups, die in der Arena erscheinen
- [ ] Schwierigkeitsstufen für Bots (`aimError` und `reaction` in `src/ai.js`)
- [ ] Bestenliste / Statistiken im `localStorage`
- [ ] Online-Multiplayer (großes Projekt: braucht einen Server mit WebSockets)

## Regeln

- Code und Kommentare gerne auf Deutsch, Variablennamen auf Englisch – so wie im Rest des Projekts.
- Alles selbst ausdenken: eigene Figuren, Namen und Grafiken, keine kopierten Inhalte aus anderen Spielen.
- Vor dem Pull Request: `npm test` muss grün sein.
