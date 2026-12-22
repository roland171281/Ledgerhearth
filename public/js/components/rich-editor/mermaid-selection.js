'use strict';

/** Atomic selection state and source lookup for Mermaid preview blocks. */

import { codeLanguageOf } from './editor-helpers.js';

let selectedPreview = null;

/** Returns the selected preview inside root, if it is still connected. */
export function getSelectedMermaidPreview(root) {
  if (selectedPreview?.isConnected && (!root || root.contains(selectedPreview))) return selectedPreview;
  selectedPreview = root
    ? root.querySelector('.mermaid-preview.mermaid-selected')
    : document.querySelector('.mermaid-preview.mermaid-selected');
  return selectedPreview;
}

/** Clears the atomic Mermaid selection inside root. */
export function clearMermaidSelection(root) {
  const scope = root || document;
  scope.querySelectorAll('.mermaid-preview.mermaid-selected').forEach((element) => element.classList.remove('mermaid-selected'));
  if (!root || (selectedPreview && root.contains(selectedPreview))) selectedPreview = null;
}

/** Marks one preview as the atomic selected block and anchors the caret after it. */
export function selectMermaidPreview(preview) {
  if (!preview) return;
  const root = preview.closest('.editor') || document;
  clearMermaidSelection(root);
  preview.classList.add('mermaid-selected');
  selectedPreview = preview;
  const editor = preview.closest('[contenteditable="true"]');
  const selection = editor ? window.getSelection?.() : null;
  if (!selection) return;
  const range = document.createRange();
  range.setStartAfter(preview);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Finds the source pre immediately before or after a preview. */
export function mermaidSourceForPreview(preview) {
  if (!preview) return null;
  const next = preview.nextElementSibling;
  const previous = preview.previousElementSibling;
  if (next?.tagName === 'PRE' && codeLanguageOf(next) === 'mermaid') return next;
  if (previous?.tagName === 'PRE' && codeLanguageOf(previous) === 'mermaid') return previous;
  return null;
}
