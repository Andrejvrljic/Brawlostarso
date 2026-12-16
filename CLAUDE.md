# Kraterkrawall – Hinweise für Claude

Ein 3-gegen-3-Arena-Brawler im Browser (HTML5 Canvas, Vanilla-JavaScript-Module, keine Abhängigkeiten).
Aufbau und Anleitungen: `README.md` und `CONTRIBUTING.md`.

## Befehle

- `npm start` – Spiel auf http://localhost:8080
- `npm test` – Tests (Node.js eingebaut). Müssen vor jedem Pull Request grün sein.

## Arbeitsablauf (feste Regel der Projektbesitzer)

- **Pull Requests erstellt immer Claude.** Die Nutzer erstellen nie selbst welche.
  Am Ende jeder Aufgabe mit Code-Änderungen: `npm test` laufen lassen, committen, den Branch pushen
  und ohne Nachfrage einen Pull Request gegen `main` erstellen. Danach den Link zum Pull Request nennen.
- Nie direkt auf `main` pushen.
- Titel und Beschreibung des Pull Requests auf Deutsch, in einfachen Worten: was ist neu, wie wurde getestet.
- Veröffentlicht wird automatisch über GitHub Actions auf Cloudflare Pages (`.github/workflows/deploy.yml`).
  Jeder Pull Request bekommt einen Vorschau-Link als Kommentar. Neue Spieldateien außerhalb von
  `index.html`, `style.css` und `src/` müssen dort im Schritt „Spieldateien zusammenstellen“ ergänzt werden.
- Zwei Leute arbeiten parallel (Andrejvrljic und dranoelgaming). Vor dem Start den neuesten Stand von `main` holen.

## Stil

- Kommentare und Texte im Spiel auf Deutsch, Variablennamen auf Englisch.
- `src/game.js` darf kein `document`/`window` benutzen (sonst laufen die Tests nicht).
- Nur eigene Inhalte: eigene Kämpfer, Namen, Grafiken und Sounds, nichts aus anderen Spielen kopieren.
