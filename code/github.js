// Zugriff auf die GitHub-API (nur lesen). Ohne Token: öffentliche Repos, 60 Anfragen pro Stunde.
// Mit Token: auch private Repos und 5000 Anfragen pro Stunde. Dateiinhalte öffentlicher Repos kommen
// über raw.githubusercontent.com und zählen nicht zum Limit.

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

export class GitHubError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

export const encPath = (p) => String(p).split('/').map(encodeURIComponent).join('/');
const enc = encodeURIComponent;

export class GitHub {
  constructor(token = '', { fetchImpl = globalThis.fetch?.bind(globalThis), storage = globalThis.sessionStorage } = {}) {
    this.token = token.trim();
    this.fetch = fetchImpl;
    this.storage = storage;
    this.memory = new Map();
    this.rate = null;
    this.onRate = null;
    this._me = undefined;
  }

  headers(accept = 'application/vnd.github+json') {
    const h = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
    if (this.token) h.Authorization = `Bearer ${this.token}`;
    return h;
  }

  async request(path, { accept, as = 'json' } = {}) {
    let res;
    try {
      res = await this.fetch(API + path, { headers: this.headers(accept) });
    } catch {
      throw new GitHubError('Keine Verbindung zu GitHub. Bist du online?');
    }
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining !== null) {
      this.rate = {
        remaining: Number(remaining),
        limit: Number(res.headers.get('x-ratelimit-limit')),
        reset: Number(res.headers.get('x-ratelimit-reset')) * 1000,
      };
      this.onRate?.(this.rate);
    }
    if (!res.ok) throw await this.toError(res);
    if (as === 'json') return res.json();
    if (as === 'text') return res.text();
    return res.blob();
  }

  async toError(res) {
    let msg = '';
    try {
      msg = (await res.json()).message || '';
    } catch {}
    if ((res.status === 403 || res.status === 429) && (this.rate?.remaining === 0 || /rate limit/i.test(msg))) {
      const at = this.rate?.reset ? new Date(this.rate.reset).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : 'bald';
      return new GitHubError(
        `GitHub-Limit erreicht (${this.rate?.limit || 60} Anfragen pro Stunde). Wieder frei um ${at} Uhr.` +
          (this.token ? '' : ' Mit einem Token in den Einstellungen sind 5000 pro Stunde möglich.'),
        res.status,
      );
    }
    if (res.status === 401) return new GitHubError('Der Token ist ungültig oder abgelaufen. Bitte in den Einstellungen ändern.', 401);
    if (res.status === 404)
      return new GitHubError(
        'Nicht gefunden.' + (this.token ? ' Stimmt der Name? Hat der Token Zugriff darauf?' : ' Stimmt der Name? Private Repos brauchen einen Token (Einstellungen).'),
        404,
      );
    if (res.status === 409) return new GitHubError('Dieses Repository ist noch leer.', 409);
    return new GitHubError(`GitHub hat mit Fehler ${res.status} geantwortet${msg ? `: ${msg}` : ''}.`, res.status);
  }

  // GET mit Zwischenspeicher (im Speicher und für diesen Tab in sessionStorage), damit das Limit geschont wird.
  async get(path) {
    const key = `gh:${this.token ? 'auth' : 'anon'}:${path}`;
    if (this.memory.has(key)) return this.memory.get(key);
    try {
      const saved = this.storage?.getItem(key);
      if (saved) {
        const { t, v } = JSON.parse(saved);
        if (Date.now() - t < 10 * 60 * 1000) {
          this.memory.set(key, v);
          return v;
        }
      }
    } catch {}
    const value = await this.request(path);
    this.memory.set(key, value);
    try {
      this.storage?.setItem(key, JSON.stringify({ t: Date.now(), v: value }));
    } catch {} // Speicher voll: egal, dann eben nur im Speicher.
    return value;
  }

  clearCache() {
    this.memory.clear();
    try {
      for (const k of Object.keys(this.storage || {})) if (k.startsWith('gh:')) this.storage.removeItem(k);
    } catch {}
  }

  async me() {
    if (!this.token) return null;
    if (this._me === undefined) this._me = await this.get('/user');
    return this._me;
  }

  async pages(path, max = 10) {
    const all = [];
    for (let page = 1; page <= max; page++) {
      const sep = path.includes('?') ? '&' : '?';
      const batch = await this.get(`${path}${sep}per_page=100&page=${page}`);
      all.push(...batch);
      if (batch.length < 100) break;
    }
    return all;
  }

  // owner === null: alle Repos des Token-Besitzers (auch privat und solche, an denen er mitarbeitet).
  async listRepos(owner) {
    if (owner === null) {
      if (!this.token) throw new GitHubError('Dafür brauchst du einen Token (Einstellungen).');
      return this.pages('/user/repos?affiliation=owner,collaborator,organization_member&sort=pushed');
    }
    const me = this.token ? await this.me().catch(() => null) : null;
    if (me && me.login.toLowerCase() === owner.toLowerCase()) return this.pages('/user/repos?affiliation=owner&sort=pushed');
    return this.pages(`/users/${enc(owner)}/repos?sort=pushed`);
  }

  repo(owner, repo) {
    return this.get(`/repos/${enc(owner)}/${enc(repo)}`);
  }

  branches(owner, repo) {
    return this.pages(`/repos/${enc(owner)}/${enc(repo)}/branches`, 3);
  }

  tree(owner, repo, ref) {
    return this.get(`/repos/${enc(owner)}/${enc(repo)}/git/trees/${enc(ref)}?recursive=1`);
  }

  rawUrl(owner, repo, ref, path) {
    return `${RAW}/${enc(owner)}/${enc(repo)}/${encPath(ref)}/${encPath(path)}`;
  }

  contentsPath(owner, repo, ref, path) {
    return `/repos/${enc(owner)}/${enc(repo)}/contents/${encPath(path)}?ref=${enc(ref)}`;
  }

  async fileText(owner, repo, ref, path) {
    if (this.token) return this.request(this.contentsPath(owner, repo, ref, path), { accept: 'application/vnd.github.raw', as: 'text' });
    let res;
    try {
      res = await this.fetch(this.rawUrl(owner, repo, ref, path));
    } catch {
      throw new GitHubError('Keine Verbindung zu GitHub. Bist du online?');
    }
    if (!res.ok) throw new GitHubError(res.status === 404 ? 'Datei nicht gefunden.' : `Datei konnte nicht geladen werden (${res.status}).`, res.status);
    return res.text();
  }

  async fileBlob(owner, repo, ref, path) {
    if (this.token) return this.request(this.contentsPath(owner, repo, ref, path), { accept: 'application/vnd.github.raw', as: 'blob' });
    const res = await this.fetch(this.rawUrl(owner, repo, ref, path));
    if (!res.ok) throw new GitHubError(`Datei konnte nicht geladen werden (${res.status}).`, res.status);
    return res.blob();
  }
}

// Link zur veröffentlichten Webseite (GitHub Pages oder eingetragene Homepage), sonst null.
export function liveUrl(repo) {
  if (repo.homepage && /^https?:\/\//.test(repo.homepage)) return repo.homepage;
  if (!repo.has_pages) return null;
  const owner = repo.owner.login.toLowerCase();
  return repo.name.toLowerCase() === `${owner}.github.io` ? `https://${owner}.github.io/` : `https://${owner}.github.io/${repo.name}/`;
}

// Versteht "name", "name/repo" und GitHub-Links wie https://github.com/name/repo/blob/main/datei.js
export function parseTarget(input) {
  let s = String(input).trim();
  if (!s) return null;
  s = s.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\.git$/, '').replace(/\/+$/, '');
  const pages = s.match(/^([\w-]+)\.github\.io(?:\/([\w.-]+))?/i);
  if (pages) return pages[2] ? { owner: pages[1], repo: pages[2] } : { owner: pages[1] };
  s = s.replace(/^github\.com\//i, '');
  const [owner, repo, kind, ref, ...rest] = s.split('/');
  if (!/^[\w-]+$/.test(owner)) return null;
  if (!repo) return { owner };
  const out = { owner, repo };
  if ((kind === 'blob' || kind === 'tree') && ref) {
    out.ref = ref;
    if (rest.length) out.path = rest.join('/');
  }
  return out;
}
