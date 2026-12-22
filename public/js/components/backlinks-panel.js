'use strict';

/** Collapsible, ACL-filtered backlink panel for task and project overlays. */

import { api } from '../core/api.js';
import { tr } from '../core/format.js';
import { navigateInternal } from '../core/overlay-stack.js';

const TYPE_LABELS = { task: 'Aufgabe', project: 'Projekt', project_page: 'Projektseite' };

/** Creates a backlink panel bound to a dynamic target getter. */
export function createBacklinksPanel({ host, getTarget, onOpen = navigateInternal }) {
  let sequence = 0;
  let targetKey = '';
  let links = [];
  let expanded = false;

  host.innerHTML = `
    <section class="backlinks-panel collapsed">
      <button type="button" class="backlinks-toggle" aria-expanded="false">
        <span class="backlinks-caret">▸</span>
        <span>${tr('Backlinks')}</span>
        <span class="backlinks-count"></span>
      </button>
      <div class="backlinks-body" hidden></div>
    </section>`;
  const root = host.querySelector('.backlinks-panel');
  const toggle = host.querySelector('.backlinks-toggle');
  const count = host.querySelector('.backlinks-count');
  const body = host.querySelector('.backlinks-body');

  function render() {
    count.textContent = links.length ? String(links.length) : '';
    root.classList.toggle('has-backlinks', links.length > 0);
    body.replaceChildren();
    if (!links.length) {
      const empty = document.createElement('div');
      empty.className = 'backlinks-empty';
      empty.textContent = tr('Keine Backlinks.');
      body.appendChild(empty);
      return;
    }
    for (const link of links) {
      const source = link.source;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'backlink-item';
      const head = document.createElement('span');
      head.className = 'backlink-head';
      const type = document.createElement('span');
      type.className = 'backlink-type';
      type.textContent = tr(TYPE_LABELS[source.type] || source.type);
      const title = document.createElement('strong');
      title.textContent = source.title || source.id;
      head.append(type, title);
      button.appendChild(head);
      if (source.projectName) {
        const project = document.createElement('small');
        project.textContent = source.projectName;
        button.appendChild(project);
      }
      if (source.excerpt) {
        const excerpt = document.createElement('span');
        excerpt.className = 'backlink-excerpt';
        excerpt.textContent = source.excerpt;
        button.appendChild(excerpt);
      }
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
    body.textContent = tr('Lade…');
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
      message.className = 'backlinks-empty';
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
    expanded = !expanded;
    root.classList.toggle('collapsed', !expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.querySelector('.backlinks-caret').textContent = expanded ? '▾' : '▸';
    body.hidden = !expanded;
    if (expanded) load();
  };

  render();
  load();
  return { update, refresh: load, destroy: () => { sequence += 1; host.replaceChildren(); } };
}
