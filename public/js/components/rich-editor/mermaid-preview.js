'use strict';

/** Mermaid preview DOM, source/diagram toggle and atomic block removal. */

import { codeLanguageOf } from './editor-helpers.js';
import { openMermaidModal } from './mermaid-modal.js';
import {
  clearMermaidSelection,
  selectMermaidPreview,
  mermaidSourceForPreview,
} from './mermaid-selection.js';

function isEmptyPad(element) {
  if (!element?.dataset || element.dataset.mermaidPad !== '1') return false;
  const text = (element.textContent || '').replace(/[\u200B\u00A0\s]/g, '');
  return !text && !element.querySelector('img,table,pre,hr,ul,ol,blockquote,[data-math]');
}

function ensureEditableAround(preview) {
  const pre = preview.nextElementSibling?.tagName === 'PRE'
    ? preview.nextElementSibling
    : preview.previousElementSibling;
  const sourceOpen = pre?.classList.contains('mermaid-source-open');
  if (pre?.tagName === 'PRE') pre.contentEditable = sourceOpen ? 'true' : 'false';
  const makePad = () => {
    const paragraph = document.createElement('p');
    paragraph.dataset.mermaidPad = '1';
    paragraph.innerHTML = '<br>';
    return paragraph;
  };
  const promote = (element) => {
    if (!element?.dataset || element.dataset.mermaidPad !== '1' || isEmptyPad(element)) return;
    delete element.dataset.mermaidPad;
    element.removeAttribute('data-mermaid-pad');
  };

  if (sourceOpen) {
    promote(preview.previousElementSibling);
    promote(pre?.nextElementSibling);
    if (!preview.previousElementSibling) preview.insertAdjacentElement('beforebegin', makePad());
    if (pre && !pre.nextElementSibling) pre.insertAdjacentElement('afterend', makePad());
    return;
  }

  const first = pre && preview.previousElementSibling === pre ? pre : preview;
  promote(first.previousElementSibling);
  promote(preview.nextElementSibling);
  if (!first.previousElementSibling) first.insertAdjacentElement('beforebegin', makePad());
  if (!preview.nextElementSibling) preview.insertAdjacentElement('afterend', makePad());
  const before = first.previousElementSibling;
  if (isEmptyPad(before) && isEmptyPad(before.previousElementSibling)) before.remove();
  const after = preview.nextElementSibling;
  if (isEmptyPad(after) && isEmptyPad(after.nextElementSibling)) after.remove();
}

function setPreviewSourceOpen(preview, open) {
  const pre = mermaidSourceForPreview(preview);
  const root = preview.closest('.editor') || document.body;
  if (open && root.getAttribute('contenteditable') === 'false') return;
  root.querySelectorAll('.code-bar').forEach((bar) => { bar.hidden = true; });
  if (pre) {
    pre.classList.toggle('mermaid-source-open', open);
    pre.classList.toggle('mermaid-source-collapsed', !open);
    pre.contentEditable = open ? 'true' : 'false';
    if (open && pre.previousElementSibling !== preview) pre.insertAdjacentElement('beforebegin', preview);
    if (!open && pre.nextElementSibling !== preview) pre.insertAdjacentElement('afterend', preview);
  }
  preview.classList.toggle('source-open', open);
  const sourceButton = preview.querySelector('.mermaid-preview-source');
  const diagramButton = preview.querySelector('.mermaid-preview-diagram');
  if (sourceButton) {
    sourceButton.hidden = open || root.getAttribute('contenteditable') === 'false';
    sourceButton.setAttribute('aria-expanded', String(open));
  }
  if (diagramButton) {
    diagramButton.hidden = !open;
    diagramButton.setAttribute('aria-expanded', String(open));
  }
  if (open) clearMermaidSelection(preview.closest('.editor') || document);
  ensureEditableAround(preview);
}

function wirePreview(preview) {
  if (preview.dataset.mermaidBound === '1') return;
  preview.dataset.mermaidBound = '1';
  preview.addEventListener('click', (event) => {
    if (event.target.closest('[data-mermaid-source]')) {
      setPreviewSourceOpen(preview, true);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.target.closest('[data-mermaid-diagram]')) {
      setPreviewSourceOpen(preview, false);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.target.closest('[data-mermaid-open]')) {
      const svg = preview.querySelector('.mermaid-preview-body svg');
      if (svg) openMermaidModal(svg.outerHTML);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.target.closest('.mermaid-preview-body')) {
      if (preview.closest('.editor')?.getAttribute('contenteditable') === 'false') return;
      selectMermaidPreview(preview);
      event.preventDefault();
      event.stopPropagation();
    }
  });
  preview.addEventListener('dblclick', (event) => {
    if (event.target.closest('[data-mermaid-source],[data-mermaid-diagram],[data-mermaid-open]') ||
        !event.target.closest('.mermaid-preview-body')) return;
    const svg = preview.querySelector('.mermaid-preview-body svg');
    if (!svg) return;
    openMermaidModal(svg.outerHTML);
    event.preventDefault();
    event.stopPropagation();
  });
}

function syncPreview(pre, preview, sourceOpen) {
  preview.classList.toggle('source-open', sourceOpen);
  if (sourceOpen) {
    if (pre.previousElementSibling !== preview) pre.insertAdjacentElement('beforebegin', preview);
  } else if (pre.nextElementSibling !== preview) pre.insertAdjacentElement('afterend', preview);
  pre.contentEditable = sourceOpen ? 'true' : 'false';
  const sourceButton = preview.querySelector('.mermaid-preview-source');
  const diagramButton = preview.querySelector('.mermaid-preview-diagram');
  if (sourceButton) {
    sourceButton.hidden = sourceOpen || pre.closest('.editor')?.getAttribute('contenteditable') === 'false';
    sourceButton.setAttribute('aria-expanded', String(sourceOpen));
  }
  if (diagramButton) {
    diagramButton.hidden = !sourceOpen;
    diagramButton.setAttribute('aria-expanded', String(sourceOpen));
  }
  if (sourceButton && !diagramButton) {
    sourceButton.hidden = false;
    sourceButton.textContent = sourceOpen ? 'Diagramm' : 'Quelltext';
  }
}

/** Enables the Mermaid source toggle only while the containing editor is editable. */
export function setMermaidSourceEditing(root, enabled) {
  root?.querySelectorAll('.mermaid-preview').forEach((preview) => {
    if (!enabled && preview.classList.contains('source-open')) setPreviewSourceOpen(preview, false);
    const sourceButton = preview.querySelector('.mermaid-preview-source');
    if (sourceButton) sourceButton.hidden = !enabled || preview.classList.contains('source-open');
  });
}

function ensurePreview(pre) {
  let preview = null;
  for (const start of [pre.previousElementSibling, pre.nextElementSibling]) {
    let node = start;
    while (node?.classList.contains('mermaid-preview')) {
      const next = node.nextElementSibling;
      if (!preview) preview = node;
      else node.remove();
      node = next;
    }
  }
  const sourceOpen = pre.classList.contains('mermaid-source-open') && !pre.classList.contains('mermaid-source-collapsed');
  pre.classList.toggle('mermaid-source-open', sourceOpen);
  pre.classList.toggle('mermaid-source-collapsed', !sourceOpen);
  pre.contentEditable = sourceOpen ? 'true' : 'false';

  if (preview) {
    if (!preview.querySelector('.mermaid-preview-diagram')) {
      const openButton = preview.querySelector('.mermaid-preview-open');
      if (openButton) openButton.insertAdjacentHTML('beforebegin', '<button type="button" class="mermaid-preview-diagram" data-mermaid-diagram="1">Diagramm</button>');
    }
    syncPreview(pre, preview, sourceOpen);
    wirePreview(preview);
    ensureEditableAround(preview);
    return preview;
  }

  preview = document.createElement('div');
  preview.className = 'mermaid-preview';
  preview.setAttribute('contenteditable', 'false');
  preview.dataset.mermaidPreview = '1';
  preview.innerHTML = '<div class="mermaid-preview-bar"><span class="mermaid-preview-label">Mermaid-Diagramm</span><span class="mermaid-preview-actions"><button type="button" class="mermaid-preview-source" data-mermaid-source="1" aria-expanded="false">Quelltext</button><button type="button" class="mermaid-preview-diagram" data-mermaid-diagram="1">Diagramm</button><button type="button" class="mermaid-preview-open" data-mermaid-open="1">Maximieren / Zoom</button></span></div><div class="mermaid-preview-body"></div>';
  pre.insertAdjacentElement('afterend', preview);
  syncPreview(pre, preview, sourceOpen);
  wirePreview(preview);
  ensureEditableAround(preview);
  return preview;
}

/** Removes a preview and its helper state while preserving the source pre. */
export function removePreview(pre) {
  pre.classList.remove('mermaid-source-collapsed', 'mermaid-source-open');
  pre.removeAttribute('contenteditable');
  for (const sibling of [pre.previousElementSibling, pre.nextElementSibling]) {
    if (sibling?.classList.contains('mermaid-preview')) {
      clearMermaidSelection(sibling.closest('.editor') || document);
      sibling.remove();
    }
    if (sibling?.dataset?.mermaidPad === '1') sibling.remove();
  }
  const previous = pre.previousElementSibling;
  const next = pre.nextElementSibling;
  if (previous?.dataset?.mermaidPad === '1' && next?.dataset?.mermaidPad === '1') next.remove();
}

/** Removes source, preview and pads as one atomic Mermaid block. */
export function removeMermaidBlock(preview) {
  const pre = mermaidSourceForPreview(preview);
  const root = preview?.closest?.('[contenteditable="true"]') || preview?.parentElement;
  if (preview) {
    clearMermaidSelection(preview.closest('.editor') || document);
    preview.remove();
  }
  if (pre) removePreview(pre);
  if (pre?.isConnected) pre.remove();
  if (root && !root.querySelector('p,pre,table,ul,ol,blockquote,h1,h2,h3,h4,h5,h6')) {
    const paragraph = document.createElement('p');
    paragraph.innerHTML = '<br>';
    root.appendChild(paragraph);
  }
  return { pre, root };
}

/** Creates or reconciles the preview belonging to a Mermaid source pre. */
export { ensurePreview };
