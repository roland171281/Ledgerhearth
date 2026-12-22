'use strict';

/** Collapsible, ACL-filtered backlink panel for task and project overlays. */

import { api } from '../core/api.js';
import { tr } from '../core/format.js';
import { iconSvg } from '../core/icons.js';
import { navigateInternal } from '../core/overlay-stack.js';

const TYPE_LABELS = { task: 'Aufgabe', project: 'Projekt', project_page: 'Projektseite' };

/** Creates a backlink panel bound to a dynamic target getter. */
export function createBacklinksPanel({ host, getTarget, onOpen = navigateInternal }) {
  let sequence = 0;
  let targetKey = '';
  let links = [];

  host.classList.add('comments-block', 'overlay-comments', 'overlay-backlinks', 'collapsed');
  host.innerHTML = `
    <h3 class="backlinks-toggle" role="button" tabindex="0" aria-expanded="false" title="${tr('Ein-/Ausklappen')}">
      ${iconSvg('link', 'section-icon icon-accent')}${tr('Backlinks')} <span class="kcount backlinks-count">0</span><span class="c-caret">▾</span>
    </h3>
    <div class="c-body"><div class="c-list backlinks-body"></div></div>`;
  const root = host;
  const toggle = host.querySelector('.backlinks-toggle');
  const count = host.querySelector('.backlinks-count');
  const body = host.querySelector('.backlinks-body');

  function render() {
    count.textContent = String(links.length);
    root.hidden = links.length === 0;
    body.replaceChildren();
    if (!links.length) {
      const empty = document.createElement('div');
      empty.className = 'c-empty backlinks-empty';
      empty.textContent = tr('Keine Backlinks.');
      body.appendChild(empty);
      return;
    }
    for (const link of links) {
      const source = link.source;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'backlink-item c-item';
      const content = document.createElement('span');
      content.className = 'c-text backlink-content';
      const head = document.createElement('span');
      head.className = 'backlink-head';
      const type = document.createElement('span');
      type.className = 'backlink-type';
      type.textContent = tr(TYPE_LABELS[source.type] || source.type);
      const title = document.createElement('strong');
      title.textContent = source.title || source.id;
      head.append(type, title);
      content.appendChild(head);
      if (source.projectName) {
        const project = document.createElement('small');
        project.textContent = source.projectName;
        content.appendChild(project);
      }
      if (source.excerpt) {
        const excerpt = document.createElement('span');
        excerpt.className = 'backlink-excerpt';
        excerpt.textContent = source.excerpt;
        content.appendChild(excerpt);
      }
      button.appendChild(content);
      button.onclick = () => onOpen({ type: source.type, id: source.id }, button);
      body.appendChild(button);
    }
  }

  async function load() {
    const target = getTarget();
    const seq = ++sequence;
    if (!target) {
      links = [];
      targetKey = '';
      render();
      return;
    }
    targetKey = `${target.type}\0${target.id}`;
    body.innerHTML = `<div class="c-empty">${tr('Lade…')}</div>`;
    try {
      const response = await api.getBacklinks(target.type, target.id);
      if (seq !== sequence) return;
      links = response.links || [];
      render();
    } catch (error) {
      if (seq !== sequence) return;
      links = [];
      render();
      const message = document.createElement('div');
      message.className = 'c-empty backlinks-empty';
      message.textContent = error.message || tr('Backlinks konnten nicht geladen werden.');
      body.appendChild(message);
    }
  }

  function update() {
    const target = getTarget();
    const nextKey = target ? `${target.type}\0${target.id}` : '';
    if (nextKey !== targetKey) load();
  }

  toggle.onclick = () => {
    const expanded = root.classList.toggle('collapsed') === false;
    toggle.setAttribute('aria-expanded', String(expanded));
    if (expanded) load();
  };

  render();
  load();
  return { update, refresh: load, destroy: () => { sequence += 1; host.replaceChildren(); } };
}
