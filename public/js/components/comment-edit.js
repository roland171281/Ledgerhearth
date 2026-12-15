'use strict';

import { api } from '../core/api.js';

/**
 * Turn a rendered comment text into an inline input.
 * Enter/blur saves, Esc cancels. Empty or unchanged text is discarded.
 */
export function startCommentEdit({ item, comment, textEl, rerender, update = api.updateComment }) {
  const previous = comment.text;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'comment-edit-input';
  input.value = previous;
  textEl.replaceWith(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const text = input.value.trim();
    if (!save || !text || text === previous) {
      rerender();
      return;
    }
    comment.text = text;
    update(comment.id, text).catch((e) => {
      comment.text = previous;
      console.error('[updateComment]', e);
      rerender();
    });
    rerender();
  };

  input.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  };
  input.onblur = () => finish(true);
}
