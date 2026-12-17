// Kleiner Webserver ohne Abhängigkeiten: `npm start` und dann http://localhost:8080 öffnen.
// (ES-Module funktionieren im Browser nicht per Doppelklick auf index.html, daher der Server.)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT) || 8080;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

http.createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root) || file.split(sep).includes('.git')) {
      res.writeHead(403);
      return res.end('Verboten');
    }
    if ((await stat(file)).isDirectory()) {
      // /code → /code/ (sonst stimmen relative Pfade wie code.css nicht)
      res.writeHead(301, { Location: encodeURI(`${path.replace(/^\/+/, "/")}/`) });
      return res.end();
    }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Nicht gefunden');
  }
}).listen(port, () => {
  console.log(`Kraterkrawall läuft auf http://localhost:${port}`);
  console.log(`CodeKiste (dein Code) auf  http://localhost:${port}/code/`);
});
