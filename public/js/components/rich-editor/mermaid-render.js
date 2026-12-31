'use strict';

/** Mermaid render orchestration and public facade for the split helper modules. */

import { codeLanguageOf } from './editor-helpers.js';
import { ensureMermaid, watchMermaidTheme } from './mermaid-config.js';
import { ensurePreview, removePreview } from './mermaid-preview.js';

export { getSelectedMermaidPreview, clearMermaidSelection, selectMermaidPreview, mermaidSourceForPreview } from './mermaid-selection.js';
export { removeMermaidBlock, setMermaidSourceEditing } from './mermaid-preview.js';

function codeText(pre) {
  const code = pre.querySelector('code') || pre;
  return (code.textContent || '').replace(/\u00a0/g, ' ');
}

function normalizeSource(text) {
  let source = String(text || '').trim();
  const fenced = /^```(?:mermaid)?[ \t]*\r?\n([\s\S]*?)\r?\n?```[ \t]*$/i.exec(source);
  if (fenced) source = fenced[1].trim();
  return source;
}

function unwrapNestedPre(pre) {
  const hasNestedPre = !!pre.querySelector('pre');
  if (!hasNestedPre && !/```/.test(pre.textContent || '')) return pre;
  const inner = pre.querySelector('pre code.language-mermaid, pre code, code.language-mermaid, code');
  const source = normalizeSource(codeText(inner || pre));
  if (!source) return pre;
  const code = document.createElement('code');
  code.className = 'language-mermaid';
  code.textContent = source;
  pre.replaceChildren(code);
  pre.removeAttribute('style');
  pre.className = '';
  return pre;
}

function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function watchTheme(mermaid) {
  watchMermaidTheme(mermaid, () => {
    const previews = [...document.querySelectorAll('.mermaid-preview')];
    const roots = new Set(previews.map((preview) => preview.closest('.editor') || document.body));
    for (const root of roots) renderMermaidBlocks(root);
  });
}

/** Renders every canonical Mermaid source block below root into its preview. */
export async function renderMermaidBlocks(root) {
  if (!root) return;
  const pres = [...root.querySelectorAll('pre')].filter((pre) =>
    !pre.closest('pre pre') && !pre.parentElement?.closest('pre') && !pre.closest('.mermaid-preview'));
  const mermaidPres = [];
  for (const pre of pres) {
    if (codeLanguageOf(pre) === 'mermaid') mermaidPres.push(unwrapNestedPre(pre));
    else removePreview(pre);
  }
  for (const preview of [...root.querySelectorAll('.mermaid-preview')]) {
    const previous = preview.previousElementSibling;
    const next = preview.nextElementSibling;
    const owner = next?.tagName === 'PRE' && codeLanguageOf(next) === 'mermaid'
      ? next
      : previous?.tagName === 'PRE' && codeLanguageOf(previous) === 'mermaid' ? previous : null;
    if (!owner) preview.remove();
  }
  if (!mermaidPres.length) {
    root.querySelectorAll('[data-mermaid-pad]').forEach((element) => element.removeAttribute('data-mermaid-pad'));
    return;
  }

  let mermaid;
  try {
    mermaid = await ensureMermaid();
    watchTheme(mermaid);
  } catch (error) {
    for (const pre of mermaidPres) {
      const preview = ensurePreview(pre);
      preview.querySelector('.mermaid-preview-body').innerHTML = '<div class="mermaid-preview-error">Mermaid konnte nicht geladen werden.</div>';
    }
    return;
  }

  for (const pre of mermaidPres) {
    const preview = ensurePreview(pre);
    const selection = window.getSelection?.();
    const caretInPre = !!(selection?.rangeCount && pre.contains(selection.anchorNode));
    const editable = pre.closest('.editor')?.getAttribute('contenteditable') !== 'false';
    if (editable && caretInPre && pre.classList.contains('mermaid-source-collapsed')) {
      pre.classList.remove('mermaid-source-collapsed');
      pre.classList.add('mermaid-source-open');
      pre.contentEditable = 'true';
      preview.classList.add('source-open');
      const sourceButton = preview.querySelector('.mermaid-preview-source');
      const diagramButton = preview.querySelector('.mermaid-preview-diagram');
      if (sourceButton) {
        sourceButton.hidden = true;
        sourceButton.setAttribute('aria-expanded', 'true');
      }
      if (diagramButton) {
        diagramButton.hidden = false;
        diagramButton.setAttribute('aria-expanded', 'true');
      }
      if (pre.previousElementSibling !== preview) pre.insertAdjacentElement('beforebegin', preview);
      ensurePreview(pre); // reconcile source-open pads and button state
    }

    const body = preview.querySelector('.mermaid-preview-body');
    const source = normalizeSource(codeText(pre));
    if (!source) {
      body.innerHTML = '<div class="mermaid-preview-empty">Leeres Mermaid-Diagramm.</div>';
      continue;
    }
    if (pre.dataset.mermaidSrc === source && body.querySelector('svg')) continue;
    const id = `mermaid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const { svg } = await mermaid.render(id, source);
      body.innerHTML = svg;
      pre.dataset.mermaidSrc = source;
    } catch (error) {
      document.getElementById(`d${id}`)?.remove();
      body.innerHTML = `<div class="mermaid-preview-error">Mermaid-Fehler: ${escapeHtml(String(error?.message || error))}</div>`;
      pre.dataset.mermaidSrc = source;
    }
  }
}
