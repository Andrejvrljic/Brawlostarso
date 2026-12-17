// Tests für die CodeKiste (code/): Syntax-Färbung und GitHub-Hilfsfunktionen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { highlight, tokenize, languageFor, escapeHtml } from '../code/highlight.js';
import { GitHub, liveUrl, parseTarget } from '../code/github.js';

const strip = (html) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

test('Färbung verändert den Text nicht (alle Dateien des Spiels)', async () => {
  const files = ['src/game.js', 'src/render.js', 'style.css', 'index.html', 'README.md', 'package.json', '.github/workflows/tests.yml', 'code/app.js'];
  for (const f of files) {
    const text = await readFile(new URL(`../${f}`, import.meta.url), 'utf8');
    const lines = highlight(text, languageFor(f));
    const expected = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    assert.equal(lines.length, expected.length, `${f}: Zeilenzahl`);
    lines.forEach((l, i) => assert.equal(strip(l), expected[i], `${f}: Zeile ${i + 1}`));
  }
});

test('HTML im Code wird entschärft', () => {
  const [line] = highlight('const x = "<script>alert(1)</script>";', 'js');
  assert.ok(!line.includes('<script>'));
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('JavaScript: Schlüsselwörter, Strings, Kommentare, Funktionen', () => {
  const t = tokenize('// hi\nconst a = foo("x", 42); /* b */', 'js');
  const types = Object.fromEntries(t.filter((x) => x.type !== 'plain').map((x) => [x.text.trim(), x.type]));
  assert.equal(types['// hi'], 'com');
  assert.equal(types.const, 'kw');
  assert.equal(types.foo, 'fn');
  assert.equal(types['"x"'], 'str');
  assert.equal(types['42'], 'num');
  assert.equal(types['/* b */'], 'com');
});

test('Mehrzeiliger Kommentar wird auf jeder Zeile gefärbt', () => {
  const lines = highlight('/* a\nb */ x', 'js');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /class="t-com">\/\* a</);
  assert.match(lines[1], /class="t-com">b \*\//);
});

test('HTML färbt Tags, Attribute und eingebettetes JS/CSS', () => {
  const t = tokenize('<div class="a"><script>let x = 1;</script><style>a { color: red; }</style></div>', 'html');
  const has = (type, text) => t.some((x) => x.type === type && x.text.includes(text));
  assert.ok(has('tag', '<div'));
  assert.ok(has('attr', 'class'));
  assert.ok(has('str', '"a"'));
  assert.ok(has('kw', 'let'));
  assert.ok(has('attr', 'color'));
});

test('CSS: Eigenschaft vs. Selektor mit Doppelpunkt', () => {
  const t = tokenize('a:hover { color: #fff; margin: 2px; }', 'css');
  assert.ok(!t.some((x) => x.type === 'attr' && x.text === 'a'));
  assert.ok(t.some((x) => x.type === 'attr' && x.text === 'color'));
  assert.ok(t.some((x) => x.type === 'num' && x.text === '#fff'));
  assert.ok(t.some((x) => x.type === 'num' && x.text === '2px'));
});

test('Sprache wird an der Dateiendung erkannt', () => {
  assert.equal(languageFor('src/main.js'), 'js');
  assert.equal(languageFor('a/b/Seite.HTML'), 'html');
  assert.equal(languageFor('style.scss'), 'css');
  assert.equal(languageFor('README.md'), 'md');
  assert.equal(languageFor('Dockerfile'), 'sh');
  assert.equal(languageFor('LICENSE'), 'text');
});

test('Eingaben auf der Startseite werden verstanden', () => {
  assert.deepEqual(parseTarget('Andrejvrljic'), { owner: 'Andrejvrljic' });
  assert.deepEqual(parseTarget('https://github.com/Andrejvrljic/Brawlostarso'), { owner: 'Andrejvrljic', repo: 'Brawlostarso' });
  assert.deepEqual(parseTarget('github.com/a/b/blob/main/src/x.js'), { owner: 'a', repo: 'b', ref: 'main', path: 'src/x.js' });
  assert.deepEqual(parseTarget('https://andrej.github.io/spiel/'), { owner: 'andrej', repo: 'spiel' });
  assert.equal(parseTarget('   '), null);
});

test('Live-Link für GitHub Pages', () => {
  const owner = { login: 'Max' };
  assert.equal(liveUrl({ name: 'seite', has_pages: true, owner }), 'https://max.github.io/seite/');
  assert.equal(liveUrl({ name: 'max.github.io', has_pages: true, owner }), 'https://max.github.io/');
  assert.equal(liveUrl({ name: 'x', has_pages: false, homepage: 'https://x.de', owner }), 'https://x.de');
  assert.equal(liveUrl({ name: 'x', has_pages: false, homepage: '', owner }), null);
});

test('GitHub-Client: Token-Header, Zwischenspeicher und verständliche Fehler', async () => {
  const calls = [];
  const fakeFetch = async (url, opts = {}) => {
    calls.push({ url, opts });
    const headers = new Headers({ 'x-ratelimit-remaining': url.includes('limit') ? '0' : '59', 'x-ratelimit-limit': '60', 'x-ratelimit-reset': '0' });
    if (url.includes('/users/nobody/')) return new Response('{"message":"Not Found"}', { status: 404, headers });
    if (url.includes('limit')) return new Response('{"message":"API rate limit exceeded"}', { status: 403, headers });
    return new Response(JSON.stringify([{ name: 'a' }]), { status: 200, headers });
  };
  const gh = new GitHub('', { fetchImpl: fakeFetch, storage: null });
  assert.deepEqual(await gh.listRepos('max'), [{ name: 'a' }]);
  await gh.listRepos('max');
  assert.equal(calls.length, 1, 'zweiter Aufruf kommt aus dem Zwischenspeicher');
  assert.equal(calls[0].opts.headers.Authorization, undefined);
  assert.equal(gh.rate.remaining, 59);
  await assert.rejects(gh.listRepos('nobody'), /Nicht gefunden/);
  await assert.rejects(gh.listRepos('limit'), /Limit erreicht/);

  const withToken = new GitHub('abc', { fetchImpl: fakeFetch, storage: null });
  await withToken.repo('x', 'y');
  assert.equal(calls.at(-1).opts.headers.Authorization, 'Bearer abc');
});
