'use strict';

/**
 * Task overlay content, comments, and field-value rendering.
 */

import { navigateInternal } from '../../core/overlay-stack.js';

/** Installs task content, editor and comment actions. */
export function installTaskContentAndComments(__ctx) {
  
  
  // Content on the right (scrollable): main description or subtask.
  // Comments live outside (always visible at the bottom edge of the window).
  function buildContent(t, s) {
    const c = __ctx.overlayDom.contentEl;
    c.innerHTML = '';
    if (s) {
      c.innerHTML = `
        <input id="sub-title" placeholder="${__ctx.tr('Titel der Unteraufgabe')}" />
        <div id="editor-wrap"></div>
        <div class="editor-hint">${__ctx.tr('Bilder einfügen: Strg+V (Screenshot kopieren) oder Datei hierher ziehen')}</div>
      `;
      const title = c.querySelector('#sub-title');
      title.value = s.title;
      title.oninput = () => {
        s.title = title.value;
        __ctx.queueMutation('sub-title:' + s.id, (opts) =>
          __ctx.afterTaskCreated(t.id, () => __ctx.api.patchSubtask(s.id, { title: s.title }, opts))
        );
        // Keep the rail row in sync live (without re-render so focus/selection stays)
        const railT = document.querySelector(`.rail-item[data-sub="${s.id}"] .t`);
        if (railT) railT.textContent = s.title || __ctx.tr('(ohne Titel)');
      };
      title.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!title.value.trim()) {
            // Empty row + Enter = done: back to the main content
            t.subtasks = (t.subtasks || []).filter((x) => x.id !== s.id);
            __ctx.overlay.sub = null;
            __ctx.cancelMutation('sub-title:' + s.id);
            __ctx.cancelMutation('sub-note:' + s.id);
            __ctx.api.deleteSubtask(s.id).catch((e) => console.error('[deleteSubtask]', e));
            __ctx.render();
            return;
          }
          c.querySelector('.editor')?.focus();
        }
      };
      __ctx.buildEditor(c.querySelector('#editor-wrap'), () => s.note, (html) => {
        s.note = html;
        __ctx.queueMutation('sub-note:' + s.id, (opts) =>
          __ctx.afterTaskCreated(t.id, () => __ctx.api.patchSubtask(s.id, {
            note: s.note, notePreservationToken: s.notePreservationToken,
          }, opts))
        );
      }, {
        getProjectId: () => t.projectId,
        getTaskId: () => t.id,
        onInternalLink: navigateInternal,
        readOnly: !t.capabilities?.edit,
      });
      return;
    }
  
    // Main content
    c.innerHTML = `
      <div id="editor-wrap"></div>
      <div class="editor-hint">Bilder einfügen: Strg+V (Screenshot kopieren) oder Datei hierher ziehen</div>
    `;
    __ctx.buildEditor(c.querySelector('#editor-wrap'), () => t.note, (html) => {
      t.note = html;
      __ctx.queueMutation('task-note:' + t.id, (opts) => __ctx.patchTaskRemote(t.id, {
        note: t.note, notePreservationToken: t.notePreservationToken,
      }, opts));
    }, {
      getProjectId: () => t.projectId,
      getTaskId: () => t.id,
      getLinkContext: () => ({ sourceType: 'task', sourceId: t.id, projectId: t.projectId, data: __ctx.getData() }),
      onInternalLink: navigateInternal,
      readOnly: !t.capabilities?.edit,
    });
    // "created on" on the right in the editor toolbar next to the image buttons
    const toolbar = c.querySelector('#editor-wrap .toolbar');
    toolbar?.classList.add('has-created-at');
    toolbar?.insertAdjacentHTML('beforeend',
      `<span class="created-at" title="${__ctx.tr('Angelegt am')}">${__ctx.tr('angelegt: {time}', { time: __ctx.fmtTime(t.createdAt) })}</span>`);
  }
  
  
  
  // Comments: separate area below the content - independent of the selection
  function buildComments(c, t) {
    c.innerHTML = `
      <h3 id="c-toggle" title="${__ctx.tr('Ein-/Ausklappen')}">${__ctx.iconSvg('message-square', 'icon-comments section-icon')}${__ctx.tr('Kommentare')} <span class="kcount" id="c-count">0</span><span class="c-caret">▾</span></h3>
      <div class="c-body" id="c-body">
        <div class="c-list" id="c-list"></div>
        <div class="c-input-row">
          <input id="c-input" placeholder="${__ctx.tr('Kommentar schreiben … (Enter)')}" />
          <button id="c-add" title="${__ctx.tr('Kommentar hinzufügen')}">+</button>
        </div>
      </div>
    `;
    c.querySelector('.c-input-row').style.display = t.capabilities?.createComment ? '' : 'none';
    const renderComments = () => {
      const list = c.querySelector('#c-list');
      if (!list) return;
      list.innerHTML = '';
      const cs = t.comments || [];
      c.querySelector('#c-count').textContent = String(cs.length);
      if (!cs.length) {
        list.innerHTML = `<div class="c-empty">${__ctx.tr('Noch keine Kommentare')}</div>`;
        return;
      }
      for (const co of cs) {
        const item = document.createElement('div');
        item.className = 'c-item';
        item.dataset.commentId = co.id;
        const txt = document.createElement('span');
        txt.className = 'c-text';
        txt.textContent = co.text;
        const stamp = document.createElement('span');
        stamp.className = 'stamp';
        stamp.textContent = __ctx.fmtTime(co.createdAt);
        item.append(txt, stamp);
        if (co.canEdit) {
          const edit = document.createElement('button');
          edit.className = 'comment-edit-btn';
          edit.title = __ctx.tr('Kommentar bearbeiten');
          edit.innerHTML = __ctx.iconSvg('pencil-line', 'button-icon');
          edit.onmousedown = (e) => e.preventDefault();
          edit.onclick = (e) => {
            e.preventDefault();
            __ctx.startCommentEdit({ item, comment: co, textEl: txt, rerender: renderComments });
          };
          const del = document.createElement('button');
          del.className = 'mini-x';
          del.title = __ctx.tr('Kommentar löschen');
          del.textContent = '✕';
          del.onclick = () => {
            t.comments = (t.comments || []).filter((x) => x.id !== co.id);
            __ctx.api.deleteComment(co.id).catch((e) => console.error('[deleteComment]', e));
            renderComments();
          };
          item.append(edit, del);
        }
        list.appendChild(item);
      }
    };
    renderComments();
    c.querySelector('#c-add').onclick = () => { __ctx.addComment(t, c.querySelector('#c-input').value); c.querySelector('#c-input').value = ''; renderComments(); };
    c.querySelector('#c-input').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); c.querySelector('#c-add').click(); } };
    c.querySelector('#c-toggle').onclick = () => c.classList.toggle('collapsed');
  }
  
  
  
  function fmtFieldVal(k, v) {
    if (v === null || v === undefined || v === '') return '—';
    if (k === 'list') return __ctx.LISTS.find((l) => l.id === v)?.name || String(v);
    if (k === 'done') return v ? __ctx.tr('Erledigt') : __ctx.tr('Offen');
    if (k === 'priority') return v ? 'P' + v : '—';
    if (k === 'due') return __ctx.fmtDate(v);
    if (k === 'completedAt') return __ctx.fmtTime(v);
    if (k === 'tags') return (v || []).length ? v.map((g) => '#' + g).join(' ') : '—';
    if (k === 'subtasks') return __ctx.tr('{done}/{total} erledigt', { done: (v || []).filter((s) => s.done).length, total: (v || []).length });
    if (k === 'work') {
      const days = (v && v.workDays) || [];
      const hrs = (v && v.workHours) || {};
      return days.length ? days.map((d) => hrs[d] ? `${d} (${__ctx.fmtHours(hrs[d])})` : d).join(', ') : '—';
    }
    return String(v);
  }

  return { buildContent, buildComments, fmtFieldVal };
}
