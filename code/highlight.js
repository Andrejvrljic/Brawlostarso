// Kleiner Syntax-Highlighter ohne Abhängigkeiten.
// highlight(code, sprache) gibt ein Array mit fertigem HTML pro Zeile zurück.
// Er ist absichtlich einfach (Regeln statt echter Parser): Er soll Code gut lesbar machen, nicht prüfen.

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const words = (s) => new Set(s.trim().split(/\s+/));

const JS_KW = words(`break case catch class const continue debugger default delete do else export extends finally for
  from function if import in instanceof let new of return static switch throw try typeof var void while with yield
  async await interface enum implements private public protected readonly`);
const JS_LIT = words('true false null undefined NaN Infinity this super');
const PY_KW = words(`and as assert async await break class continue def del elif else except finally for from global if
  import in is lambda nonlocal not or pass raise return try while with yield match case`);
const PY_LIT = words('None True False self cls');
const SH_KW = words('if then else elif fi for while until do done case esac in function return export local readonly exit set unset source');

const FOLLOWED_BY_PAREN = /\s*\(/y;
const isCall = (code, end) => {
  FOLLOWED_BY_PAREN.lastIndex = end;
  return FOLLOWED_BY_PAREN.test(code);
};

const STR_DQ = /"(?:\\.|[^\\"\n])*"?/y;
const STR_SQ = /'(?:\\.|[^\\'\n])*'?/y;
const NUMBER = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)n?/y;

const RULES = {
  js: [
    { re: /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|(?![\s\S]))/y, type: 'com' },
    { re: /`(?:\\[\s\S]|[^\\`])*`?/y, type: 'str' },
    { re: STR_DQ, type: 'str' },
    { re: STR_SQ, type: 'str' },
    { re: NUMBER, type: 'num' },
    {
      re: /[A-Za-z_$][\w$]*/y,
      type: (w, code, end) =>
        JS_KW.has(w) ? 'kw' : JS_LIT.has(w) ? 'lit' : isCall(code, end) ? 'fn' : /^[A-Z]/.test(w) ? 'type' : 'plain',
    },
  ],
  py: [
    { re: /#[^\n]*/y, type: 'com' },
    { re: /[rRbBfFuU]{0,2}("""|''')[\s\S]*?(?:\1|(?![\s\S]))/y, type: 'str' },
    { re: /[rRbBfFuU]{0,2}(?:"(?:\\.|[^\\"\n])*"?|'(?:\\.|[^\\'\n])*'?)/y, type: 'str' },
    { re: /@[\w.]+/y, type: 'fn' },
    { re: NUMBER, type: 'num' },
    {
      re: /[A-Za-z_]\w*/y,
      type: (w, code, end) =>
        PY_KW.has(w) ? 'kw' : PY_LIT.has(w) ? 'lit' : isCall(code, end) ? 'fn' : /^[A-Z]/.test(w) ? 'type' : 'plain',
    },
  ],
  css: [
    { re: /\/\*[\s\S]*?(?:\*\/|(?![\s\S]))/y, type: 'com' },
    { re: STR_DQ, type: 'str' },
    { re: STR_SQ, type: 'str' },
    { re: /@[\w-]+/y, type: 'kw' },
    { re: /!important/y, type: 'kw' },
    { re: /#(?:[\da-fA-F]{8}|[\da-fA-F]{6}|[\da-fA-F]{3,4})(?![\w-])/y, type: 'num' },
    // Eigenschaft = Name vor einem Doppelpunkt, nach dem bis zum ; kein { kommt (sonst ist es ein Selektor wie a:hover).
    { re: /--?[A-Za-z][\w-]*(?=\s*:(?![^;{}]*\{))/y, type: 'attr' },
    { re: /[A-Za-z][\w-]*(?=\s*:(?![^;{}]*\{))/y, type: 'attr' },
    { re: /-?(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?/y, type: 'num' },
    { re: /[A-Za-z_][\w-]*|--[\w-]+/y, type: (w, code, end) => (isCall(code, end) ? 'fn' : 'plain') },
  ],
  json: [
    { re: /"(?:\\.|[^\\"\n])*"(?=\s*:)/y, type: 'attr' },
    { re: STR_DQ, type: 'str' },
    { re: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, type: 'num' },
    { re: /\b(?:true|false|null)\b/y, type: 'lit' },
  ],
  yaml: [
    { re: /(?<!\S)#[^\n]*/y, type: 'com' },
    { re: /^[ \t]*(?:- )?[\w./"' -]+?(?=:(?:[ \t]|$))/my, type: 'attr' },
    { re: STR_DQ, type: 'str' },
    { re: STR_SQ, type: 'str' },
    { re: /\b(?:true|false|null|yes|no|on|off)\b/y, type: 'lit' },
    { re: /\b\d+(?:\.\d+)?\b/y, type: 'num' },
    { re: /\w+/y, type: 'plain' },
  ],
  sh: [
    { re: /\$\{[^}\n]*\}|\$[\w@#?*$!]+/y, type: 'attr' },
    { re: /(?<![^\s;])#[^\n]*/y, type: 'com' },
    { re: /"(?:\\[\s\S]|[^\\"])*"?/y, type: 'str' },
    { re: /'[^']*'?/y, type: 'str' },
    { re: /(?<=\s)--?[A-Za-z][\w-]*/y, type: 'type' },
    { re: /[A-Za-z_][\w.-]*/y, type: (w) => (SH_KW.has(w) ? 'kw' : 'plain') },
    { re: /\d+/y, type: 'num' },
  ],
  md: [
    { re: /^```[\s\S]*?(?:\n```[^\n]*|(?![\s\S]))/my, type: 'str' },
    { re: /^#{1,6}[ \t][^\n]*/my, type: 'kw' },
    { re: /^>[^\n]*/my, type: 'com' },
    { re: /^[ \t]*(?:[-*+]|\d+\.)(?=[ \t])/my, type: 'tag' },
    { re: /<!--[\s\S]*?(?:-->|(?![\s\S]))/y, type: 'com' },
    { re: /`[^`\n]+`/y, type: 'str' },
    { re: /\*\*[^*\n]+\*\*|__[^_\n]+__/y, type: 'attr' },
    { re: /!?\[[^\]\n]*\]\([^)\n]*\)/y, type: 'fn' },
    { re: /\w+/y, type: 'plain' },
  ],
};

function push(out, type, text) {
  const last = out[out.length - 1];
  if (last && last.type === type) last.text += text;
  else out.push({ type, text });
}

function runRules(code, rules) {
  const out = [];
  let pos = 0;
  let plainStart = 0;
  outer: while (pos < code.length) {
    for (const rule of rules) {
      rule.re.lastIndex = pos;
      const m = rule.re.exec(code);
      if (!m || m[0].length === 0) continue;
      if (pos > plainStart) push(out, 'plain', code.slice(plainStart, pos));
      const end = pos + m[0].length;
      push(out, typeof rule.type === 'function' ? rule.type(m[0], code, end) : rule.type, m[0]);
      pos = plainStart = end;
      continue outer;
    }
    pos++;
  }
  if (pos > plainStart) push(out, 'plain', code.slice(plainStart, pos));
  return out;
}

// HTML braucht Zustand (innerhalb/außerhalb eines Tags) und färbt <script>/<style> als JS/CSS.
function tokenizeHtml(code) {
  const out = [];
  const at = (re, pos) => {
    re.lastIndex = pos;
    const m = re.exec(code);
    return m && m[0].length ? m : null;
  };
  const COMMENT = /<!--[\s\S]*?(?:-->|(?![\s\S]))/y;
  const DOCTYPE = /<![^>]*>?/y;
  const TAG = /<(\/?)([A-Za-z][\w:-]*)/y;
  const SPACE = /\s+/y;
  const ATTR = /[^\s"'>\/=]+/y;
  const VALUE = /"[^"]*"?|'[^']*'?/y;
  const TAG_END = /\/?>/y;
  const ENTITY = /&#?\w+;/y;
  let pos = 0;
  let plainStart = 0;
  const flush = () => {
    if (pos > plainStart) push(out, 'plain', code.slice(plainStart, pos));
  };
  const emit = (type, text) => {
    flush();
    push(out, type, text);
    pos += text.length;
    plainStart = pos;
  };

  while (pos < code.length) {
    let m;
    if (code[pos] === '<' && (m = at(COMMENT, pos) || at(DOCTYPE, pos))) {
      emit(m[0].startsWith('<!--') ? 'com' : 'kw', m[0]);
    } else if (code[pos] === '<' && (m = at(TAG, pos))) {
      const closing = m[1] === '/';
      const name = m[2].toLowerCase();
      emit('tag', m[0]);
      let selfClosing = false;
      while (pos < code.length) {
        let a;
        if ((a = at(TAG_END, pos))) {
          selfClosing = a[0] === '/>';
          emit('tag', a[0]);
          break;
        }
        if ((a = at(SPACE, pos)) || code[pos] === '=' || code[pos] === '/') {
          pos += a ? a[0].length : 1;
        } else if ((a = at(VALUE, pos))) emit('str', a[0]);
        else if ((a = at(ATTR, pos))) emit('attr', a[0]);
        else pos++;
      }
      if (!closing && !selfClosing && (name === 'script' || name === 'style')) {
        const rest = code.slice(pos);
        const endIdx = rest.search(new RegExp(`</${name}\\s*>`, 'i'));
        const inner = endIdx === -1 ? rest : rest.slice(0, endIdx);
        if (inner) {
          flush();
          for (const t of runRules(inner, RULES[name === 'script' ? 'js' : 'css'])) push(out, t.type, t.text);
          pos += inner.length;
          plainStart = pos;
        }
      }
    } else if (code[pos] === '&' && (m = at(ENTITY, pos))) {
      emit('num', m[0]);
    } else {
      pos++;
    }
  }
  flush();
  return out;
}

export function tokenize(code, lang) {
  if (lang === 'html') return tokenizeHtml(code);
  if (RULES[lang]) return runRules(code, RULES[lang]);
  return code ? [{ type: 'plain', text: code }] : [];
}

// Verteilt die Tokens auf Zeilen. Ein mehrzeiliger Kommentar wird pro Zeile neu geöffnet und geschlossen.
export function toLines(tokens) {
  const lines = [];
  let cur = '';
  for (const { type, text } of tokens) {
    const parts = text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        lines.push(cur);
        cur = '';
      }
      const p = parts[i];
      if (p) cur += type === 'plain' ? escapeHtml(p) : `<span class="t-${type}">${escapeHtml(p)}</span>`;
    }
  }
  lines.push(cur);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop(); // Zeilenumbruch am Dateiende
  return lines;
}

export function highlight(code, lang) {
  return toLines(tokenize(code.replace(/\r\n?/g, '\n'), lang));
}

const EXT_LANG = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js',
  json: 'json', webmanifest: 'json', map: 'json',
  css: 'css', scss: 'css', sass: 'css', less: 'css',
  html: 'html', htm: 'html', xhtml: 'html', xml: 'html', svg: 'html', vue: 'html', svelte: 'html', php: 'html',
  md: 'md', markdown: 'md',
  py: 'py', pyw: 'py',
  sh: 'sh', bash: 'sh', zsh: 'sh', env: 'sh',
  yml: 'yaml', yaml: 'yaml',
};
const NAME_LANG = { dockerfile: 'sh', makefile: 'sh', '.bashrc': 'sh', '.zshrc': 'sh', '.env': 'sh' };
const EXT_LABEL = {
  js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript (JSX)', ts: 'TypeScript', tsx: 'TypeScript (TSX)',
  json: 'JSON', css: 'CSS', scss: 'SCSS', less: 'Less', html: 'HTML', htm: 'HTML', svg: 'SVG', xml: 'XML', vue: 'Vue',
  svelte: 'Svelte', php: 'PHP', md: 'Markdown', py: 'Python', sh: 'Shell', yml: 'YAML', yaml: 'YAML', txt: 'Text',
};

const extOf = (path) => {
  const name = path.split('/').pop().toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1) : '';
};

export function languageFor(path) {
  const name = path.split('/').pop().toLowerCase();
  return NAME_LANG[name] || EXT_LANG[extOf(path)] || 'text';
}

export function languageLabel(path) {
  const name = path.split('/').pop();
  if (/^dockerfile$/i.test(name)) return 'Dockerfile';
  return EXT_LABEL[extOf(path)] || (extOf(path) ? extOf(path).toUpperCase() : 'Text');
}
