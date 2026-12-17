# Lindenhof – Mein Reiterhof 🐴

Ein **3D-Reiterhof-Spiel** fürs Browserfenster mit möglichst realistischer Grafik.
Du kümmerst dich um dein eigenes Pferd: füttern, tränken, putzen, satteln, ausreiten
und schließlich auf Springturnieren Schleifen und Preisgeld gewinnen.

Alles im Spiel ist selbst gemacht: Gelände, Gebäude, Bäume, Gras, das Pferd, die Reiterin,
alle Texturen (werden beim Start per Code gemalt) und alle Geräusche (werden mit der
WebAudio-Schnittstelle erzeugt). Als einzige fremde Bibliothek ist [three.js](https://threejs.org)
in `vendor/` eingebunden (MIT-Lizenz, siehe `vendor/THREE-LICENSE.txt`).

## Starten

Wie beim Hauptspiel: im Hauptordner des Repos

```bash
npm start
```

und dann im Browser **http://localhost:8080/reiterhof/** öffnen.

Am Anfang wählst du den Namen deiner Reiterin, den Namen deines Pferdes, Fellfarbe
(Fuchs, Brauner, Rappe, Apfelschimmel, Falbe, Palomino), Abzeichen (Stern, Blesse,
Socken, Stiefel), Rasse und die Grafikqualität. Der Spielstand wird automatisch im
Browser gespeichert („Weiterspielen“ im Startmenü).

## Steuerung

| | PC | Handy/Tablet |
|---|---|---|
| Laufen | W A S D / Pfeiltasten, Shift = rennen | linker Stick |
| Kamera | Maus ziehen, Mausrad = Zoom | rechts wischen |
| Aktion am Ort (Heu, Wasser, Laden, Bett, Turnierbrett, Misten) | E | E-Knopf |
| Pferd streicheln / Karotte / Kraftfutter | 1 / 2 / 3 | Knöpfe am Rand |
| Putzen | 4 gedrückt halten | Knopf halten |
| Satteln / Absatteln | 5 | Knopf |
| Führen / Loslassen | 6 | Knopf |
| Auf- und Absteigen | E | E-Knopf |
| **Beim Reiten:** schneller / langsamer | W / S (Halt → Schritt → Trab → Galopp → Renngalopp) | + / − |
| Lenken | A / D | Stick |
| Springen | Leertaste kurz vor dem Hindernis | ⤒ |
| Pause | Esc / P | ☰ |

## So läuft ein Tag auf dem Hof

1. **Morgens** steht dein Pferd auf der Koppel. Hol in der Scheune Heu und füll die Raufe,
   hol am Wasserhahn beim Stall Wasser für die Tränke.
2. **Pflege:** Streicheln stärkt das Vertrauen, putzen macht das Fell sauber. Nur ein
   sauberes Pferd (Pflege ab 40 %) darf gesattelt werden.
3. **Reiten:** Satteln, aufsteigen und los – auf dem Reitweg um den Hof oder im Springplatz.
   Je schneller die Gangart, desto mehr Kraft kostet sie. Training verbessert Springen und Kondition.
4. **Geld verdienen:** Stall misten (E gedrückt halten vor der Sattelkammer am Stall, einmal am Tag) und Turniere.
   Im Hofladen gibt es Heu, Karotten, Kraftfutter und Schabracken in verschiedenen Farben.
5. **Abends** (ab 19 Uhr) gehst du ins Bett im Wohnhaus. Über Nacht frisst und trinkt das Pferd
   von Raufe und Tränke – also vorher auffüllen!

## Turniere

Am Turnierbrett neben dem Springplatz meldest du dich für eine Klasse an:
**E** (60 cm), **A** (85 cm), **L** (1,05 m) und **M** (1,25 m). Höhere Klassen brauchen
ein besser ausgebildetes Pferd, kosten mehr Startgeld und bringen mehr Preisgeld.

Reite durch die Startlinie, dann die 7 Hindernisse in der Reihenfolge der Nummern und durch
das Ziel. Abwurf = 4 Strafpunkte, Verweigerung = 4 Strafpunkte, zu langsam = 1 Strafpunkt pro
angefangene Sekunde über der erlaubten Zeit. Zwei Verweigerungen, ein falsches Hindernis oder das Verlassen des
Platzes bedeuten das Aus. Am Ende siehst du die Platzierung gegen die anderen Reiterinnen.

Tipp: Im Galopp und mit dem richtigen Absprungpunkt (etwa eine Pferdelänge vor dem Sprung)
klappt es am besten. Der blinkende Hinweis in der Bildmitte zeigt dir, wann du springen solltest.

## Technik (für Neugierige)

- `src/layout.js` – Lage aller Gebäude, Zäune, Wege und Hindernisse, Kollisionen (ohne Grafik, testbar)
- `src/sim.js` – Spiellogik: Bedürfnisse, Füttern, Gangarten, Turnierwertung, Speichern (ohne Grafik, testbar)
- `src/world.js` – Renderer, Himmel, Sonne/Mond, Tag-und-Nacht-Wechsel, Gelände
- `src/horsebody.js` – der Pferdekörper wird wie aus Ton aus weichen Grundformen
  „verschmolzen“ (Signed Distance Field) und dann in ein Dreiecksnetz umgewandelt
- `src/horse.js`, `src/rider.js`, `src/skin.js` – Skelette, Mähne/Haare, Bewegungen für alle Gangarten
- `src/buildings.js`, `src/vegetation.js`, `src/textures.js` – Hof, Bäume, Gras und Texturen
- `src/audio.js` – Hufschläge, Schnauben, Wiehern, Vögel, Grillen
- `src/main.js` – verbindet alles: Steuerung, Kamera, Aufgaben, Turnier

Tests für die Spiellogik liegen in `tests/reiterhof.test.js` und laufen mit `npm test`.
