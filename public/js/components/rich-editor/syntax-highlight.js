'use strict';

/**
 * Lightweight syntax highlighting for code blocks. Token colors are applied
 * through the CSS Custom Highlight API so the editable HTML stays canonical
 * plain text and saving/copying is unaffected.
 */

import { codeLanguageOf } from './editor-helpers.js';

const CLASSES = ['comment', 'string', 'number', 'keyword', 'type', 'function', 'tag', 'attr'];
const HIGHLIGHT_PREFIX = 'mytodos-code-';
const C_LIKE = new Set(['javascript', 'typescript', 'c', 'cpp', 'csharp', 'java', 'kotlin', 'go', 'rust', 'php', 'css', 'json']);
const HASH_COMMENT = new Set(['python', 'ruby', 'bash', 'yaml', 'toml', 'dockerfile', 'powershell']);
const MARKUP = new Set(['html', 'xml']);

const JS_KEYWORDS = 'as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield true false null undefined';
const KEYWORDS = {
  javascript: JS_KEYWORDS,
  typescript: JS_KEYWORDS + ' abstract declare enum implements infer interface is keyof namespace override private protected public readonly satisfies type',
  python: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None match case',
  ruby: 'alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield',
  bash: 'if then else elif fi for while until do done case esac function in select time coproc return exit export local readonly declare typeset unset shift source alias echo printf test',
  powershell: 'begin break catch class continue data define do dynamicparam else elseif end enum exit filter finally for foreach from function if in param process return switch throw trap try until using var while',
  sql: 'select from where insert into values update set delete create table drop alter add index primary key foreign references join left right inner outer on group by order having limit offset union all as distinct null is not and or in like between case when then else end asc desc',
  dockerfile: 'FROM RUN CMD LABEL EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL',
  yaml: 'true false null yes no on off',
  toml: 'true false',
  json: 'true false null',
  c: 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while',
  cpp: 'auto bool break case catch char class const constexpr continue default delete do double else enum explicit export extern false float for friend inline int long namespace new nullptr operator private protected public return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while',
  csharp: 'abstract as async await base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach get goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sealed set short sizeof static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using var virtual void volatile while',
  java: 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new null package private protected public return short static strictfp super switch synchronized this throw throws transient true try void volatile while var record sealed permits',
  kotlin: 'abstract actual annotation as break by catch class companion const constructor continue crossinline data delegate do dynamic else enum expect external false final finally for fun get if import in infix init inline inner interface internal is lateinit noinline null object open operator out override package private protected public reified return sealed set super suspend tailrec this throw true try typealias typeof val var vararg when where while',
  go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota',
  rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
  php: 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile eval exit extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new null or print private protected public readonly require require_once return static switch throw trait true try unset use var while xor yield',
};
const TYPES = {
  javascript: 'Array Boolean Date Error Function Map Number Object Promise RegExp Set String Symbol',
  typescript: 'any boolean bigint never number object string symbol unknown void Array Boolean Date Error Map Number Object Promise Record RegExp Set String',
  python: 'bool bytes dict float frozenset int list object set str tuple',
  c: 'char double float int long short signed struct union unsigned void size_t',
  cpp: 'bool char double float int long short signed size_t string struct unsigned void',
  csharp: 'bool byte char decimal double float int long object short string uint ulong ushort void',
  java: 'boolean byte char double float int long short void String Object List Map Set',
  kotlin: 'Any Boolean Byte Char Double Float Int List Long Map Nothing Set String Unit',
  go: 'bool byte complex64 complex128 error float32 float64 int int16 int32 int64 rune string uint uint16 uint32 uint64 uintptr',
  rust: 'bool char f32 f64 i8 i16 i32 i64 i128 isize str String u8 u16 u32 u64 u128 usize Vec Option Result',
  php: 'array bool callable float int iterable object string void mixed never',
  ruby: 'Array Boolean Float Hash Integer NilClass Object String Symbol',
};

const LANG_ALIASES = {
  'c++': 'cpp', 'c#': 'csharp', js: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', py: 'python', sh: 'bash',
  shell: 'bash', yml: 'yaml', md: 'markdown', htm: 'html',
  ps1: 'powershell', rb: 'ruby', rs: 'rust', docker: 'dockerfile',
};
function normalizeLanguage(lang) {
  return LANG_ALIASES[lang] || lang;
}

const configCache = new Map();
function configFor(lang) {
  if (configCache.has(lang)) return configCache.get(lang);
  const words = (value) => new Set(String(value || '').split(/\s+/).filter(Boolean));
  let lineComment = null;
  if (HASH_COMMENT.has(lang)) lineComment = '#';
  else if (lang === 'sql') lineComment = '--';
  else if (C_LIKE.has(lang)) lineComment = '//';
  const blockComment = (C_LIKE.has(lang) || lang === 'sql') ? ['/*', '*/'] : null;
  const cfg = {
    kw: words(KEYWORDS[lang]),
    types: words(TYPES[lang]),
    lineComment,
    blockComment,
    template: ['javascript', 'typescript', 'bash', 'sql', 'markdown', 'dockerfile'].includes(lang),
  };
  configCache.set(lang, cfg);
  return cfg;
}

function tokenizeCode(text, cfg) {
  const tokens = [];
  const push = (type, start, end) => { if (end > start) tokens.push({ type, start, end }); };
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r' || ch === ' ' || ch === '\t') { i++; continue; }
    if (cfg.lineComment && text.startsWith(cfg.lineComment, i)) {
      let end = text.indexOf('\n', i);
      if (end < 0) end = n;
      push('comment', i, end);
      i = end;
      continue;
    }
    if (cfg.blockComment && text.startsWith(cfg.blockComment[0], i)) {
      let end = text.indexOf(cfg.blockComment[1], i + cfg.blockComment[0].length);
      end = end < 0 ? n : end + cfg.blockComment[1].length;
      push('comment', i, end);
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'" || (ch === '`' && cfg.template)) {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        const c = text[j];
        if (c === '\\') { j += 2; continue; }
        if (c === quote) { j++; break; }
        if (c === '\n' && quote !== '`') break;
        j++;
      }
      push('string', i, j);
      i = j;
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      let j = i + 1;
      while (j < n && /[0-9A-Fa-fxXoObB._]/.test(text[j])) j++;
      push('number', i, j);
      i = j;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(text[j])) j++;
      const word = text.slice(i, j);
      let k = j;
      while (k < n && (text[k] === ' ' || text[k] === '\t')) k++;
      if (cfg.kw.has(word)) push('keyword', i, j);
      else if (cfg.types.has(word)) push('type', i, j);
      else if (text[k] === '(') push('function', i, j);
      i = j;
      continue;
    }
    i++;
  }
  return tokens;
}

function tokenizeMarkup(text) {
  const tokens = [];
  const push = (type, start, end) => { if (end > start) tokens.push({ type, start, end }); };
  const n = text.length;
  let i = 0;
  while (i < n) {
    if (text.startsWith('<!--', i)) {
      let end = text.indexOf('-->', i + 4);
      end = end < 0 ? n : end + 3;
      push('comment', i, end);
      i = end;
      continue;
    }
    if (text[i] === '<') {
      const m = /^<\/?([A-Za-z_][\w:-]*)/.exec(text.slice(i));
      if (m) {
        const nameStart = i + m[0].length - m[1].length;
        push('tag', nameStart, i + m[0].length);
        i += m[0].length;
        while (i < n && text[i] !== '>') {
          if (text[i] === '"' || text[i] === "'") {
            const quote = text[i];
            let j = i + 1;
            while (j < n && text[j] !== quote) j += text[j] === '\\' ? 2 : 1;
            push('string', i, Math.min(n, j + 1));
            i = Math.min(n, j + 1);
            continue;
          }
          const am = /^[A-Za-z_:][\w:.-]*/.exec(text.slice(i));
          if (am) { push('attr', i, i + am[0].length); i += am[0].length; continue; }
          i++;
        }
        if (i < n) i++;
        continue;
      }
    }
    i++;
  }
  return tokens;
}

function codeTextAndNodes(root) {
  const nodes = [];
  let text = '';
  (function walk(node) {
    if (node.nodeType === 3) {
      const start = text.length;
      text += node.nodeValue;
      nodes.push({ node, start, end: text.length });
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.tagName === 'BR') { text += '\n'; return; }
    for (const child of node.childNodes) walk(child);
  })(root);
  return { text, nodes };
}

function tokenRanges(nodes, lang, text) {
  const out = new Map();
  const normalized = normalizeLanguage(lang);
  if (!text || !normalized || normalized === 'markdown' || normalized === 'diff') return out;
  const tokens = MARKUP.has(normalized)
    ? tokenizeMarkup(text)
    : tokenizeCode(text, configFor(normalized));
  if (!tokens.length) return out;

  for (const tok of tokens) {
    let idx = 0;
    while (idx < nodes.length && nodes[idx].end <= tok.start) idx++;
    let pos = tok.start;
    while (pos < tok.end && idx < nodes.length) {
      const seg = nodes[idx];
      const start = Math.max(pos, seg.start);
      const end = Math.min(tok.end, seg.end);
      if (end > start) {
        const range = document.createRange();
        range.setStart(seg.node, start - seg.start);
        range.setEnd(seg.node, end - seg.start);
        let list = out.get(tok.type);
        if (!list) { list = []; out.set(tok.type, list); }
        list.push(range);
      }
      if (seg.end >= tok.end) break;
      pos = seg.end;
      idx++;
    }
  }
  return out;
}

const rootStates = new Map();

/**
 * Tokenizes all code blocks under `root` and updates the CSS custom highlights.
 * Unsupported browsers silently keep plain code blocks.
 */
export function highlightCodeBlocks(root) {
  if (!root || typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight === 'undefined') return;
  for (const [known, state] of rootStates) {
    if (!known.isConnected) rootStates.delete(known);
  }
  let state = rootStates.get(root);
  if (!state) { state = new Map(); rootStates.set(root, state); }

  const preSet = new Set(root.querySelectorAll('pre'));
  for (const pre of state.keys()) if (!preSet.has(pre)) state.delete(pre);

  const rangesByClass = new Map(CLASSES.map((cls) => [cls, []]));
  const collect = (preState) => {
    for (const [cls, ranges] of preState.ranges) {
      const target = rangesByClass.get(cls);
      if (target) target.push(...ranges);
    }
  };

  for (const pre of preSet) {
    const codeEl = [...pre.children].find((el) => el.tagName === 'CODE') || pre.querySelector('code');
    const target = codeEl || pre;
    const { text, nodes } = codeTextAndNodes(target);
    const lang = codeLanguageOf(pre).toLowerCase();
    const sig = lang + '\0' + text;
    let cached = state.get(pre);
    if (!cached || cached.sig !== sig) {
      cached = { sig, ranges: tokenRanges(nodes, lang, text) };
      state.set(pre, cached);
    }
    collect(cached);
  }
  for (const [otherRoot, otherState] of rootStates) {
    if (otherRoot === root || !otherRoot.isConnected) continue;
    for (const cached of otherState.values()) collect(cached);
  }
  for (const [cls, ranges] of rangesByClass) {
    const name = HIGHLIGHT_PREFIX + cls;
    if (!ranges.length) { CSS.highlights.delete(name); continue; }
    const highlight = new Highlight();
    for (const range of ranges) highlight.add(range);
    CSS.highlights.set(name, highlight);
  }
}
