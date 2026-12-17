// CodeKiste: zeigt alle Repos eines GitHub-Kontos und den Code jeder Datei.
// Seiten (über den Teil nach # in der Adresse, damit es auch auf GitHub Pages ohne Server läuft):
//   #/                       Startseite
//   #/u/<name>               alle Repos eines Kontos
//   #/me                     alle Repos des Token-Besitzers (auch privat)
//   #/r/<name>/<repo>?ref=<branch>&path=<datei>&L=<zeile>

import { GitHub, GitHubError, liveUrl, parseTarget, encPath } from './github.js';
import { highlight, languageFor, languageLabel, escapeHtml as esc } from './highlight.js';

const TOKEN_KEY = 'codekiste.token';
const RECENT_KEY = 'codekiste.recent';
const WRAP_KEY = 'codekiste.wrap';
const FALLBACK_OWNER = 'Andrejvrljic';

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');
const enc = encodeURIComponent;

let gh;
let current = null; // geöffnetes Repo: { owner, repo, ref, info, files, tree, branches, path, text }
let routeSeq = 0;

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'avif']);
const BINARY_EXT = new Set([
  'zip', 'gz', 'tgz', 'tar', '7z', 'rar', 'pdf', 'mp3', 'wav', 'ogg', 'flac', 'm4a', 'mp4', 'webm', 'mov', 'avi',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'exe', 'dll', 'so', 'dylib', 'bin', 'psd', 'jar', 'class', 'wasm', 'db', 'sqlite',
]);
const MAX_TEXT = 3 * 1024 * 1024; // größere Dateien nur zum Herunterladen
const MAX_HIGHLIGHT = 400 * 1024; // darüber ohne Farben (sonst wird es langsam)

const LANG_COLORS = {
  JavaScript: '#f1e05a', TypeScript: '#3178c6', HTML: '#e34c26', CSS: '#663399', Python: '#3572A5', Java: '#b07219',
  'C#': '#178600', 'C++': '#f34b7d', C: '#555555', PHP: '#4F5D95', Ruby: '#701516', Go: '#00ADD8', Rust: '#dea584',
  Shell: '#89e051', Vue: '#41b883', Svelte: '#ff3e00', Kotlin: '#A97BFF', Swift: '#F05138', Dart: '#00B4AB',
  Lua: '#000080', GDScript: '#355570', SCSS: '#c6538c', Astro: '#ff5a03', 'Jupyter Notebook': '#DA5B0B',
};

// ---------- kleine Helfer ----------

const ext = (path) => {
  const name = path.split('/').pop().toLowerCase();
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1) : '';
};

function formatSize(bytes) {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
}

const rtf = new Intl.RelativeTimeFormat('de', { numeric: 'auto' });
function ago(iso) {
  const sec = (new Date(iso).getTime() - Date.now()) / 1000;
  const steps = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, s] of steps) if (Math.abs(sec) >= s) return rtf.format(Math.round(sec / s), unit);
  return 'gerade eben';
}

function hrefOwner(owner) {
  return owner === null ? '#/me' : `#/u/${enc(owner)}`;
}

function hrefRepo(owner, repo, { ref, path, line } = {}) {
  const q = new URLSearchParams();
  if (ref) q.set('ref', ref);
  if (path) q.set('path', path);
  if (line) q.set('L', line);
  const s = q.toString().replace(/%2F/g, '/');
  return `#/r/${enc(owner)}/${enc(repo)}${s ? `?${s}` : ''}`;
}

const ghWeb = (owner, repo, ...rest) => `https://github.com/${enc(owner)}/${enc(repo)}${rest.length ? `/${rest.join('/')}` : ''}`;

function fileIcon(path) {
  const e = ext(path);
  if (IMAGE_EXT.has(e) || e === 'svg') return '🖼️';
  if (['html', 'htm'].includes(e)) return '🌐';
  if (['css', 'scss', 'sass', 'less'].includes(e)) return '🎨';
  if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'].includes(e)) return '📜';
  if (['json', 'yml', 'yaml', 'toml'].includes(e)) return '⚙️';
  if (['md', 'markdown', 'txt'].includes(e)) return '📝';
  if (['mp3', 'wav', 'ogg'].includes(e)) return '🔊';
  if (BINARY_EXT.has(e)) return '📦';
  return '📄';
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

async function copy(text, what = 'Kopiert!') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(what);
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function getRecent() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY)) || [];
  } catch {
    return [];
  }
}

function addRecent(owner) {
  const list = [owner, ...getRecent().filter((n) => n.toLowerCase() !== owner.toLowerCase())].slice(0, 6);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

function defaultOwner() {
  const host = location.hostname.match(/^([\w-]+)\.github\.io$/i);
  return getRecent()[0] || (host ? host[1] : FALLBACK_OWNER);
}

function showRate(rate) {
  const el = $('#rate');
  if (!rate) return (el.textContent = '');
  el.textContent = `GitHub: noch ${rate.remaining} von ${rate.limit} Anfragen${gh.token ? ' (mit Token)' : ''}`;
  el.classList.toggle('low', rate.remaining < 10);
}

function setNav(html) {
  $('#top-nav').innerHTML = html;
}

function renderLoading(msg) {
  app.innerHTML = `<div class="state"><div class="spinner"></div><p>${esc(msg)}</p></div>`;
}

function errorHtml(err) {
  const msg = err instanceof GitHubError ? err.message : `Da ist etwas schiefgelaufen: ${err?.message || err}`;
  const needsToken = err?.status === 404 || err?.status === 401 || /Limit|Token/.test(msg);
  return `<div class="state error">
    <div class="big-emoji">😕</div>
    <p>${esc(msg)}</p>
    <div class="row">
      <button class="btn" type="button" data-act="retry">Nochmal versuchen</button>
      ${needsToken ? '<button class="btn ghost" type="button" data-act="settings">Token eintragen</button>' : ''}
      <a class="btn ghost" href="#/">Zur Startseite</a>
    </div>
  </div>`;
}

function renderError(err) {
  app.innerHTML = errorHtml(err);
}

// ---------- Router ----------

function parseHash() {
  const raw = location.hash.slice(1) || '/';
  const qi = raw.indexOf('?');
  const path = qi === -1 ? raw : raw.slice(0, qi);
  const params = new URLSearchParams(qi === -1 ? '' : raw.slice(qi + 1));
  const parts = path.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  return { parts, params };
}

async function route() {
  const seq = ++routeSeq;
  const { parts, params } = parseHash();
  try {
    if (parts[0] === 'u' && parts[1]) return await showOwner(parts[1], seq);
    if (parts[0] === 'me') return await showOwner(null, seq);
    if (parts[0] === 'r' && parts[1] && parts[2]) return await showRepo(parts[1], parts[2], params, seq);
    showHome();
  } catch (err) {
    if (seq === routeSeq) {
      current = null;
      renderError(err);
    }
  }
}

// ---------- Startseite ----------

function showHome() {
  current = null;
  document.title = 'CodeKiste';
  setNav('');
  const recent = getRecent();
  app.innerHTML = `
  <section class="home">
    <div class="hero">
      <h1 class="logo">Code<span>Kiste</span></h1>
      <p class="lead">Alle deine Webseiten und ihr Code an einem Ort – direkt von GitHub, im Browser, ohne Installation.</p>
      <form class="owner-form" id="owner-form">
        <label for="owner-input">GitHub-Name oder Link zu einem Repo</label>
        <div class="row">
          <input id="owner-input" name="owner" autocomplete="off" autocapitalize="off" spellcheck="false"
                 value="${esc(defaultOwner())}" placeholder="z. B. ${esc(FALLBACK_OWNER)}">
          <button class="btn" type="submit">Projekte zeigen</button>
        </div>
      </form>
      <div class="quick">
        ${gh.token ? `<a class="chip strong" href="#/me">🔑 Alle meine Repos (auch private)</a>` : ''}
        ${recent.map((n) => `<a class="chip" href="${hrefOwner(n)}">${esc(n)}</a>`).join('')}
      </div>
    </div>
    <div class="features">
      <div class="feature"><b>📂 Alle Projekte</b><span>Jede Webseite in deinem GitHub-Konto, sortiert nach der letzten Änderung, mit Link zur Live-Seite.</span></div>
      <div class="feature"><b>🔍 Code lesen</b><span>Dateibaum, Dateisuche, farbiger Code mit Zeilennummern – auch auf dem Handy.</span></div>
      <div class="feature"><b>📋 Mitnehmen</b><span>Code kopieren, einzelne Dateien oder das ganze Projekt als ZIP herunterladen, Zeilen-Links teilen.</span></div>
    </div>
  </section>`;
  $('#owner-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = parseTarget($('#owner-input').value);
    if (!t) return toast('Bitte einen GitHub-Namen eingeben');
    location.hash = t.repo ? hrefRepo(t.owner, t.repo, { ref: t.ref, path: t.path }) : hrefOwner(t.owner);
  });
}

// ---------- Repo-Liste ----------

async function showOwner(owner, seq) {
  current = null;
  const title = owner ?? 'Meine Repos';
  document.title = `${title} · CodeKiste`;
  setNav(`<a href="${hrefOwner(owner)}">${esc(title)}</a>`);
  renderLoading(owner ? `Lade Projekte von ${owner} …` : 'Lade deine Repos …');
  const repos = await gh.listRepos(owner);
  if (seq !== routeSeq) return;
  if (owner) addRecent(owner);

  const first = repos[0]?.owner;
  const avatar = first && owner ? `<img class="avatar" src="${esc(first.avatar_url)}&s=96" alt="" width="48" height="48">` : '';
  const profile = owner ? `https://github.com/${enc(owner)}` : 'https://github.com/settings/repositories';
  const hasForks = repos.some((r) => r.fork);

  app.innerHTML = `
  <section class="owner">
    <header class="owner-head">
      ${avatar}
      <div>
        <h1>${esc(first && owner ? first.login : title)}</h1>
        <p class="muted">${repos.length} ${repos.length === 1 ? 'Repo' : 'Repos'}${
          !gh.token && owner ? ' · nur öffentliche (für private: Token in den ⚙️ Einstellungen)' : ''
        }</p>
      </div>
      <a class="btn ghost small push" href="${profile}" target="_blank" rel="noopener">Auf GitHub ↗</a>
    </header>
    <div class="toolbar">
      <input id="repo-filter" type="search" placeholder="Repo suchen …  (Taste /)" autocomplete="off">
      <select id="repo-sort" aria-label="Sortieren">
        <option value="pushed">Zuletzt geändert</option>
        <option value="name">Name A–Z</option>
        <option value="stars">Sterne</option>
      </select>
      ${hasForks ? '<label class="check"><input type="checkbox" id="hide-forks"> Forks ausblenden</label>' : ''}
      <label class="check"><input type="checkbox" id="only-live"> Nur mit Live-Seite</label>
    </div>
    <div id="repo-grid" class="grid"></div>
  </section>`;

  const grid = $('#repo-grid');
  const draw = () => {
    const q = $('#repo-filter').value.trim().toLowerCase();
    const sort = $('#repo-sort').value;
    const hideForks = $('#hide-forks')?.checked;
    const onlyLive = $('#only-live').checked;
    let list = repos.filter((r) => {
      if (hideForks && r.fork) return false;
      if (onlyLive && !liveUrl(r)) return false;
      if (!q) return true;
      const hay = `${r.full_name} ${r.description || ''} ${r.language || ''} ${(r.topics || []).join(' ')}`.toLowerCase();
      return q.split(/\s+/).every((w) => hay.includes(w));
    });
    list = list.sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'de', { sensitivity: 'base' })
        : sort === 'stars'
          ? b.stargazers_count - a.stargazers_count
          : new Date(b.pushed_at) - new Date(a.pushed_at),
    );
    grid.innerHTML = list.length
      ? list.map((r) => repoCard(r, owner === null)).join('')
      : `<p class="empty">${repos.length ? 'Kein Repo passt zu deiner Suche.' : 'Hier gibt es noch keine (öffentlichen) Repos.'}</p>`;
  };
  for (const id of ['repo-filter', 'repo-sort', 'hide-forks', 'only-live']) $(`#${id}`)?.addEventListener('input', draw);
  draw();
}

function repoCard(r, showOwner) {
  const live = liveUrl(r);
  const o = r.owner.login;
  const langColor = LANG_COLORS[r.language] || '#8b84b8';
  return `
  <article class="card">
    <a class="card-main" href="${hrefRepo(o, r.name)}">
      <h3>${showOwner ? `<span class="muted">${esc(o)} /</span> ` : ''}${esc(r.name)}</h3>
      <div class="badges">
        ${r.private ? '<span class="badge lock">🔒 privat</span>' : ''}
        ${r.fork ? '<span class="badge">Fork</span>' : ''}
        ${r.archived ? '<span class="badge">archiviert</span>' : ''}
        ${live ? '<span class="badge live">● online</span>' : ''}
      </div>
      <p>${r.description ? esc(r.description) : '<i class="muted">Keine Beschreibung</i>'}</p>
    </a>
    <div class="card-meta">
      ${r.language ? `<span><i class="dot" style="background:${langColor}"></i>${esc(r.language)}</span>` : ''}
      <span title="${esc(new Date(r.pushed_at).toLocaleString('de-DE'))}">geändert ${esc(ago(r.pushed_at))}</span>
      ${r.stargazers_count ? `<span>★ ${r.stargazers_count}</span>` : ''}
    </div>
    <div class="card-actions">
      <a class="btn small" href="${hrefRepo(o, r.name)}">Code ansehen</a>
      ${live ? `<a class="btn small ghost" href="${esc(live)}" target="_blank" rel="noopener">Live-Seite ↗</a>` : ''}
    </div>
  </article>`;
}

// ---------- Repo mit Dateibaum ----------

async function showRepo(owner, repo, params, seq) {
  let ref = params.get('ref');
  let path = params.get('path') || '';
  const line = Number(params.get('L')) || 0;
  const same = current && current.owner.toLowerCase() === owner.toLowerCase() && current.repo.toLowerCase() === repo.toLowerCase();

  if (!same || (ref && ref !== current.ref)) {
    document.title = `${repo} · CodeKiste`;
    setNav(`<a href="${hrefOwner(owner)}">${esc(owner)}</a><span class="sep">/</span><span>${esc(repo)}</span>`);
    renderLoading(`Lade ${owner}/${repo} …`);
    const info = same ? current.info : await gh.repo(owner, repo);
    if (seq !== routeSeq) return;
    ref = ref || info.default_branch;
    const [tree, branches] = await Promise.all([gh.tree(owner, repo, ref), gh.branches(owner, repo).catch(() => [])]);
    if (seq !== routeSeq) return;
    const files = new Map();
    for (const e of tree.tree) if (e.type === 'blob') files.set(e.path, e);
    current = { owner: info.owner.login, repo: info.name, ref, info, tree, files, branches, path: null, text: null };
    renderRepoShell();
  }
  ref = current.ref;

  if (!path) {
    path = pickStartFile(current.files);
    if (path) history.replaceState(null, '', hrefRepo(current.owner, current.repo, { ref: params.get('ref'), path }));
  }
  if (path && path === current.path && current.text !== null) {
    markLine(line);
    return;
  }
  await openFile(path, line, seq);
}

function pickStartFile(files) {
  const names = [...files.keys()];
  const root = names.filter((n) => !n.includes('/'));
  return (
    root.find((n) => /^readme(\.md|\.markdown|\.txt)?$/i.test(n)) ||
    root.find((n) => /^index\.html?$/i.test(n)) ||
    names.find((n) => /(^|\/)index\.html?$/i.test(n)) ||
    root[0] ||
    names[0] ||
    ''
  );
}

function buildTree(files) {
  const root = { name: '', path: '', dirs: new Map(), files: [] };
  for (const path of files.keys()) {
    const parts = path.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node.dirs.has(parts[i])) {
        node.dirs.set(parts[i], { name: parts[i], path: parts.slice(0, i + 1).join('/'), dirs: new Map(), files: [] });
      }
      node = node.dirs.get(parts[i]);
    }
    node.files.push(path);
  }
  return root;
}

function treeHtml(node) {
  const c = current;
  const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }));
  const files = [...node.files].sort((a, b) => a.localeCompare(b, 'de', { sensitivity: 'base' }));
  return (
    dirs
      .map((d) => `<details data-dir="${esc(d.path)}"><summary>📁 ${esc(d.name)}</summary><div class="kids">${treeHtml(d)}</div></details>`)
      .join('') +
    files
      .map(
        (p) =>
          `<a class="file" data-path="${esc(p)}" href="${hrefRepo(c.owner, c.repo, { ref: c.ref, path: p })}">${fileIcon(p)} ${esc(
            p.split('/').pop(),
          )}</a>`,
      )
      .join('')
  );
}

function renderRepoShell() {
  const c = current;
  const { info } = c;
  const live = liveUrl(info);
  const branchNames = c.branches.map((b) => b.name);
  if (!branchNames.includes(c.ref)) branchNames.unshift(c.ref);
  const cloneUrl = info.clone_url;
  document.title = `${info.name} · CodeKiste`;
  setNav(
    `<a href="${hrefOwner(c.owner)}">${esc(c.owner)}</a><span class="sep">/</span><a href="${hrefRepo(c.owner, c.repo, {
      ref: c.ref === info.default_branch ? undefined : c.ref,
    })}">${esc(c.repo)}</a>`,
  );

  app.innerHTML = `
  <section class="repo">
    <header class="repo-head">
      <div class="repo-title">
        <h1>${esc(info.name)}</h1>
        ${info.private ? '<span class="badge lock">🔒 privat</span>' : ''}
        ${info.fork ? '<span class="badge">Fork</span>' : ''}
        ${live ? '<span class="badge live">● online</span>' : ''}
      </div>
      ${info.description ? `<p class="muted">${esc(info.description)}</p>` : ''}
      <div class="repo-actions">
        <label class="branch">Branch
          <select id="branch">${branchNames.map((b) => `<option ${b === c.ref ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
        </label>
        ${live ? `<a class="btn small" href="${esc(live)}" target="_blank" rel="noopener">🌐 Live-Seite ↗</a>` : ''}
        <a class="btn small ghost" href="${ghWeb(c.owner, c.repo, 'archive/refs/heads', encPath(c.ref))}.zip">⬇️ Alles als ZIP</a>
        <button class="btn small ghost" type="button" data-act="clone" data-text="git clone ${esc(cloneUrl)}">📋 git clone</button>
        <a class="btn small ghost" href="${ghWeb(c.owner, c.repo, 'tree', encPath(c.ref))}" target="_blank" rel="noopener">GitHub ↗</a>
      </div>
    </header>
    <div class="repo-body">
      <aside class="side" id="side">
        <input id="file-filter" type="search" placeholder="Datei suchen …  (Taste /)" autocomplete="off">
        <div class="side-count muted">${c.files.size} Dateien</div>
        <nav id="tree" class="tree">${c.files.size ? treeHtml(buildTree(c.files)) : '<p class="empty">Keine Dateien.</p>'}</nav>
        <nav id="found" class="tree hidden"></nav>
        ${c.tree.truncated ? '<p class="hint warn">Das Repo ist sehr groß, nicht alle Dateien werden angezeigt.</p>' : ''}
      </aside>
      <main class="viewer" id="viewer"></main>
    </div>
    <button class="side-toggle btn" id="side-toggle" type="button">📁 Dateien</button>
  </section>`;

  $('#branch').addEventListener('change', (e) => {
    location.hash = hrefRepo(c.owner, c.repo, { ref: e.target.value });
  });
  $('#side-toggle').addEventListener('click', () => $('#side').classList.toggle('open'));
  $('#file-filter').addEventListener('input', (e) => filterFiles(e.target.value));
}

function filterFiles(query) {
  const c = current;
  const q = query.trim().toLowerCase();
  const tree = $('#tree');
  const found = $('#found');
  if (!q) {
    tree.classList.remove('hidden');
    found.classList.add('hidden');
    return;
  }
  const terms = q.split(/\s+/);
  const hits = [...c.files.keys()].filter((p) => terms.every((t) => p.toLowerCase().includes(t))).slice(0, 300);
  found.innerHTML = hits.length
    ? hits
        .map((p) => {
          const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
          return `<a class="file${p === c.path ? ' active' : ''}" data-path="${esc(p)}" href="${hrefRepo(c.owner, c.repo, {
            ref: c.ref,
            path: p,
          })}">${fileIcon(p)} <span class="muted">${esc(dir)}</span>${esc(p.split('/').pop())}</a>`;
        })
        .join('')
    : '<p class="empty">Keine Datei gefunden.</p>';
  tree.classList.add('hidden');
  found.classList.remove('hidden');
}

function markActive(path) {
  for (const a of document.querySelectorAll('.tree a.file.active')) a.classList.remove('active');
  for (const a of document.querySelectorAll('.tree a.file')) {
    if (a.dataset.path === path) a.classList.add('active');
  }
  // Ordner bis zur Datei aufklappen
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) {
    const dir = parts.slice(0, i).join('/');
    const d = [...document.querySelectorAll('#tree details')].find((el) => el.dataset.dir === dir);
    if (d) d.open = true;
  }
  const active = $('#tree a.file.active');
  if (active && !isInView(active, $('#side'))) active.scrollIntoView({ block: 'nearest' });
}

function isInView(el, container) {
  if (!container) return true;
  const a = el.getBoundingClientRect();
  const b = container.getBoundingClientRect();
  return a.top >= b.top && a.bottom <= b.bottom;
}

function fileHeadHtml(path, entry, extra = '') {
  const c = current;
  const parts = path.split('/');
  const crumbs = parts
    .map((p, i) => (i === parts.length - 1 ? `<b>${esc(p)}</b>` : `<span>${esc(p)}</span>`))
    .join('<span class="sep">/</span>');
  const blobUrl = ghWeb(c.owner, c.repo, 'blob', encPath(c.ref), encPath(path));
  const editUrl = ghWeb(c.owner, c.repo, 'edit', encPath(c.ref), encPath(path));
  return `
  <div class="file-head">
    <div class="crumbs">${crumbs}</div>
    <div class="file-meta muted">${extra}${entry?.size != null ? `<span>${formatSize(entry.size)}</span>` : ''}</div>
    <div class="file-actions">
      <button class="btn small" type="button" data-act="copy-code" disabled>📋 Kopieren</button>
      <button class="btn small ghost" type="button" data-act="download">⬇️ Herunterladen</button>
      <button class="btn small ghost" type="button" data-act="wrap" title="Lange Zeilen umbrechen">↩︎ Umbruch</button>
      <button class="btn small ghost" type="button" data-act="copy-link" title="Link zu dieser Datei kopieren">🔗 Link</button>
      <a class="btn small ghost" href="${blobUrl}" target="_blank" rel="noopener">GitHub ↗</a>
      <a class="btn small ghost" href="${editUrl}" target="_blank" rel="noopener" title="Auf GitHub bearbeiten">✏️ Bearbeiten</a>
    </div>
  </div>`;
}

async function openFile(path, line, seq) {
  const c = current;
  const viewer = $('#viewer');
  $('#side')?.classList.remove('open');
  c.path = path;
  c.text = null;
  if (!path) {
    viewer.innerHTML = '<div class="state"><p>Dieses Repo hat keine Dateien.</p></div>';
    return;
  }
  document.title = `${path.split('/').pop()} · ${c.repo} · CodeKiste`;
  markActive(path);
  const entry = c.files.get(path);
  if (!entry) {
    viewer.innerHTML = `<div class="state error"><p>Die Datei <b>${esc(path)}</b> gibt es im Branch <b>${esc(c.ref)}</b> nicht.</p></div>`;
    return;
  }
  const e = ext(path);

  if (IMAGE_EXT.has(e)) {
    viewer.innerHTML = `${fileHeadHtml(path, entry, '<span>Bild</span>')}<div class="image-view"><div class="spinner"></div></div>`;
    disableCodeButtons();
    try {
      const src = gh.token ? URL.createObjectURL(await gh.fileBlob(c.owner, c.repo, c.ref, path)) : gh.rawUrl(c.owner, c.repo, c.ref, path);
      if (seq !== routeSeq) return;
      $('.image-view', viewer).innerHTML = `<img src="${esc(src)}" alt="${esc(path)}">`;
    } catch (err) {
      if (seq === routeSeq) $('.image-view', viewer).innerHTML = errorHtml(err);
    }
    return;
  }

  if (BINARY_EXT.has(e) || entry.size > MAX_TEXT) {
    viewer.innerHTML = `${fileHeadHtml(path, entry)}
      <div class="state"><div class="big-emoji">📦</div>
      <p>${entry.size > MAX_TEXT ? 'Diese Datei ist zu groß für die Anzeige.' : 'Das ist keine Textdatei, man kann sie nicht als Code anzeigen.'}</p>
      <p class="muted">Mit „Herunterladen“ bekommst du sie trotzdem.</p></div>`;
    disableCodeButtons();
    return;
  }

  viewer.innerHTML = `${fileHeadHtml(path, entry, `<span>${esc(languageLabel(path))}</span>`)}<div class="state"><div class="spinner"></div></div>`;
  let text;
  try {
    text = c.texts?.get(`${c.ref}:${path}`) ?? (await gh.fileText(c.owner, c.repo, c.ref, path));
  } catch (err) {
    if (seq === routeSeq) viewer.lastElementChild.outerHTML = errorHtml(err);
    return;
  }
  if (seq !== routeSeq || current !== c || c.path !== path) return;
  (c.texts ??= new Map()).set(`${c.ref}:${path}`, text);

  if (text.includes('\u0000')) {
    viewer.lastElementChild.outerHTML = '<div class="state"><div class="big-emoji">📦</div><p>Das ist keine Textdatei.</p></div>';
    disableCodeButtons();
    return;
  }
  c.text = text;
  const lines = text.length > MAX_HIGHLIGHT ? highlight(text, 'text') : highlight(text, languageFor(path));
  const meta = $('.file-meta', viewer);
  meta.insertAdjacentHTML('beforeend', `<span>${lines.length.toLocaleString('de-DE')} Zeilen</span>`);
  const rows = lines
    .map(
      (html, i) =>
        `<div class="line" id="L${i + 1}"><a class="ln" href="${hrefRepo(c.owner, c.repo, { ref: c.ref, path, line: i + 1 })}" data-n="${
          i + 1
        }" aria-label="Zeile ${i + 1}"></a><span class="lc">${html || ' '}</span></div>`,
    )
    .join('');
  viewer.lastElementChild.outerHTML = `<div class="code${localStorage.getItem(WRAP_KEY) === '1' ? ' wrap' : ''}" id="code">${rows}</div>`;
  $('[data-act="copy-code"]', viewer).disabled = false;
  markLine(line);
}

function disableCodeButtons() {
  for (const sel of ['copy-code', 'wrap']) {
    const b = $(`#viewer [data-act="${sel}"]`);
    if (b) b.disabled = true;
  }
}

function markLine(line) {
  for (const el of document.querySelectorAll('#code .line.hl')) el.classList.remove('hl');
  if (!line) {
    $('#viewer')?.scrollTo?.(0, 0);
    return;
  }
  const el = document.getElementById(`L${line}`);
  if (el) {
    el.classList.add('hl');
    el.scrollIntoView({ block: 'center' });
  }
}

// ---------- Klicks überall ----------

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const c = current;
  if (act === 'retry') {
    gh.clearCache();
    current = null;
    route();
  } else if (act === 'settings') {
    openSettings();
  } else if (act === 'clone') {
    copy(btn.dataset.text, 'Befehl kopiert – im Terminal einfügen');
  } else if (act === 'copy-code' && c?.text != null) {
    copy(c.text, 'Code kopiert!');
  } else if (act === 'copy-link' && c?.path) {
    copy(location.href, 'Link kopiert!');
  } else if (act === 'wrap') {
    const on = localStorage.getItem(WRAP_KEY) !== '1';
    localStorage.setItem(WRAP_KEY, on ? '1' : '0');
    $('#code')?.classList.toggle('wrap', on);
  } else if (act === 'download' && c?.path) {
    const name = c.path.split('/').pop();
    try {
      btn.disabled = true;
      const blob = c.text != null ? new Blob([c.text], { type: 'text/plain;charset=utf-8' }) : await gh.fileBlob(c.owner, c.repo, c.ref, c.path);
      saveBlob(blob, name);
    } catch (err) {
      toast(err.message || 'Download fehlgeschlagen');
    } finally {
      btn.disabled = false;
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  const input = $('#file-filter') || $('#repo-filter') || $('#owner-input');
  if (input) {
    e.preventDefault();
    input.focus();
    input.select?.();
  }
});

// ---------- Einstellungen ----------

const dialog = $('#settings');

async function openSettings() {
  $('#token-input').value = gh.token;
  updateTokenStatus();
  if (dialog.showModal) dialog.showModal();
  else dialog.setAttribute('open', '');
}

async function updateTokenStatus() {
  const el = $('#token-status');
  if (!gh.token) {
    el.textContent = 'Kein Token gespeichert.';
    return;
  }
  el.textContent = 'Prüfe Token …';
  try {
    const me = await gh.me();
    el.textContent = `✅ Angemeldet als ${me.login}.`;
  } catch (err) {
    el.textContent = `⚠️ ${err.message}`;
  }
}

function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  makeClient();
  updateTokenStatus();
  route();
}

$('#open-settings').addEventListener('click', openSettings);
$('#token-save').addEventListener('click', () => {
  setToken($('#token-input').value.trim());
  toast('Gespeichert');
});
$('#settings-form').addEventListener('submit', (e) => {
  if (e.submitter?.value === 'cancel') return; // „Schließen“
  e.preventDefault(); // Enter im Token-Feld = Speichern
  setToken($('#token-input').value.trim());
  toast('Gespeichert');
});
$('#token-clear').addEventListener('click', () => {
  $('#token-input').value = '';
  setToken('');
  toast('Token gelöscht');
});
$('#cache-clear').addEventListener('click', () => {
  gh.clearCache();
  current = null;
  dialog.close?.();
  route();
  toast('Neu geladen');
});

function makeClient() {
  gh = new GitHub(localStorage.getItem(TOKEN_KEY) || '');
  gh.onRate = showRate;
  current = null;
  showRate(null);
}

makeClient();
window.addEventListener('hashchange', route);
route();
