'use strict';

/**
 * Editor constants and small pure helpers: code block language metadata and
 * the table cell background swatch palette markup.
 */

import { tr } from '../../core/format.js';

const TABLE_BG_HUES = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'];
const TABLE_BG_TONES = [1, 2, 3, 4];
const CODE_LANGUAGE_VALUES = [
  '', 'bash', 'c', 'cpp', 'csharp', 'css', 'diff', 'dockerfile', 'go', 'html',
  'java', 'javascript', 'json', 'kotlin', 'markdown', 'mermaid', 'php', 'powershell',
  'python', 'ruby', 'rust', 'sql', 'toml', 'typescript', 'xml', 'yaml',
];
const CODE_LANGUAGE_NAMES = {
  bash: 'Bash', c: 'C', cpp: 'C++', csharp: 'C#', css: 'CSS', diff: 'Diff',
  dockerfile: 'Dockerfile', go: 'Go', html: 'HTML', java: 'Java',
  javascript: 'JavaScript', json: 'JSON', kotlin: 'Kotlin', markdown: 'Markdown',
  mermaid: 'Mermaid', php: 'PHP', powershell: 'PowerShell', python: 'Python', ruby: 'Ruby',
  rust: 'Rust', sql: 'SQL', toml: 'TOML', typescript: 'TypeScript',
  xml: 'XML', yaml: 'YAML',
};
function codeLanguageLabel(value) {
  if (!value) return tr('Klartext');
  return CODE_LANGUAGE_NAMES[value] || value;
}
function codeLanguageClassValue(el) {
  if (!el) return '';
  const cls = el.getAttribute('class') || '';
  const m = /(?:^|\s)language-([A-Za-z0-9_+#.-]{1,32})(?=\s|$)/.exec(cls);
  return m ? m[1] : '';
}
function codeLanguageOf(pre) {
  if (!pre) return '';
  const codeEl = [...pre.children].find((el) => el.tagName === 'CODE') || pre.querySelector('code');
  return codeLanguageClassValue(codeEl) || codeLanguageClassValue(pre);
}
function removeLanguageClass(el) {
  if (!el) return;
  const rest = [...el.classList].filter((c) => !c.startsWith('language-'));
  if (rest.length) el.className = rest.join(' ');
  else el.removeAttribute('class');
}
function ensureCodeElement(pre) {
  if (!pre || pre.tagName !== 'PRE') return null;
  let codeEl = [...pre.children].find((el) => el.tagName === 'CODE') || pre.querySelector('code');
  if (!codeEl) {
    codeEl = document.createElement('code');
    while (pre.firstChild) codeEl.appendChild(pre.firstChild);
    pre.appendChild(codeEl);
  } else if (codeEl.parentElement === pre) {
    for (const child of [...pre.childNodes]) {
      if (child !== codeEl) codeEl.appendChild(child);
    }
  }
  return codeEl;
}
function setCodeBlockLanguage(pre, value) {
  if (!pre) return;
  const lang = String(value || '').trim();
  const safe = /^[A-Za-z0-9_+#.-]{1,32}$/.test(lang) ? lang : '';
  const codeEl = ensureCodeElement(pre);
  removeLanguageClass(pre);
  if (codeEl) removeLanguageClass(codeEl);
  if (safe) (codeEl || pre).classList.add('language-' + safe);
}
function tableBgPaletteHtml() {
  return TABLE_BG_HUES.map((hue) => TABLE_BG_TONES.map((tone) => {
    const key = `${hue}-${tone}`;
    return `<button type="button" class="table-bg-opt" data-table-bg="${key}" aria-label="${tr('Hintergrundfarbe')} ${key}"><span class="table-bg-swatch" data-swatch="${key}"></span></button>`;
  }).join('')).join('');
}

export {
  TABLE_BG_HUES, TABLE_BG_TONES, CODE_LANGUAGE_VALUES, CODE_LANGUAGE_NAMES,
  codeLanguageLabel, codeLanguageClassValue, codeLanguageOf,
  removeLanguageClass, ensureCodeElement, setCodeBlockLanguage, tableBgPaletteHtml,
};
