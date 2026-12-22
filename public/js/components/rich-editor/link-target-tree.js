'use strict';

/** Builds and renders the internal-link picker from the authorized app snapshot. */

import { LISTS } from '../../app/constants.js';
import { byPriority } from '../../views/day/helpers.js';

const GROUP_ORDER = ['working', 'inbox', 'backlog', 'waiting', 'done'];

function taskNode(task, tr) {
  const key = `task:${task.id}`;
  return {
    key, type: 'task', id: task.id, title: task.title || tr('(ohne Titel)'),
    meta: `P${task.priority || 5}`,
    children: (task.subtasks || []).map((subtask) => ({
      key: `subtask:${subtask.id}`, title: subtask.title || tr('(ohne Titel)'),
      meta: tr('Unteraufgabe'),
    })),
  };
}

function projectNode(project, tasks, tr) {
  const key = `project:${project.id}`;
  const pages = (project.pages || []).map((page) => ({
    key: `page:${page.id}`, type: 'project_page', id: page.id, title: page.title || tr('(ohne Titel)'),
  }));
  const sections = [
    { key: `${key}:pages`, title: tr('Seiten'), children: pages },
    { key: `${key}:tasks`, title: tr('AUFGABEN'), children: tasks },
  ];
  return {
    key, type: 'project', id: project.id, title: project.name || tr('(ohne Titel)'),
    children: sections.filter((section) => section.children.length),
  };
}

function buildTree({ tasks = [], projects = [] }, tr) {
  const byGroup = new Map();
  const byProject = new Map();
  for (const task of [...tasks].sort(byPriority)) {
    const groups = task.projectId ? byProject : byGroup;
    const key = task.projectId || task.list;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(taskNode(task, tr));
  }
  const groups = GROUP_ORDER.map((id) => ({
    key: id, title: tr(LISTS.find((list) => list.id === id).name),
    children: byGroup.get(id) || [],
  }));
  const projectNodes = [...projects]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    .map((project) => projectNode(project, byProject.get(project.id) || [], tr));
  groups.push({ key: 'projects', title: tr('PROJEKTE'), children: projectNodes });
  return groups.filter((group) => group.children.length);
}

function filterTree(nodes, query) {
  if (!query) return nodes;
  return nodes.flatMap((node) => {
    if (node.title.toLocaleLowerCase().includes(query)) return [node];
    const children = filterTree(node.children || [], query);
    return children.length ? [{ ...node, children }] : [];
  });
}

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  if (tag === 'button') node.type = 'button';
  return node;
}

/**
 * Renders the authorized app snapshot as a browsable tree of link targets.
 * @param {object} options Tree container, snapshot, translations and selection callbacks.
 * @returns {object} Search renderer and selection updater.
 */
export function createLinkTargetTree({ results, data, tr, onSelect, onApply, onLayout }) {
  const nodes = buildTree(data, tr);
  const expanded = new Map([['working', true]]);
  const options = new Map();
  let selectedKey = '';
  let query = '';

  function select(target) {
    options.get(selectedKey)?.setAttribute('aria-pressed', 'false');
    selectedKey = target ? `${target.type === 'project_page' ? 'page' : target.type}:${target.id}` : '';
    options.get(selectedKey)?.setAttribute('aria-pressed', 'true');
  }

  function makeLabel(node) {
    const label = element(node.type ? 'button' : 'span', 'link-target-option', node.title);
    if (node.meta) label.append(element('small', '', node.meta));
    if (!node.type) return label;
    options.set(node.key, label);
    label.setAttribute('aria-pressed', String(node.key === selectedKey));
    label.onclick = () => onSelect(node);
    label.ondblclick = () => onApply(node);
    return label;
  }

  function makeBranch(node, label) {
    const branch = element('div', 'link-target-branch');
    for (const child of node.children) branch.append(renderNode(child));
    const toggle = element('button', 'link-target-toggle');
    const caret = element('span', 'link-target-caret');
    caret.setAttribute('aria-hidden', 'true');
    toggle.append(caret);
    if (!node.type) toggle.append(label);
    toggle.setAttribute('aria-label', tr('{name} ein-/ausklappen', { name: node.title }));
    function setExpanded(open) {
      branch.hidden = !open;
      caret.textContent = open ? '▾' : '▸';
      toggle.setAttribute('aria-expanded', String(open));
    }
    setExpanded(Boolean(query) || expanded.get(node.key) === true);
    toggle.onclick = () => {
      expanded.set(node.key, branch.hidden);
      setExpanded(branch.hidden);
      onLayout();
    };
    return { branch, toggle };
  }

  function renderNode(node) {
    const root = element('div', 'link-target-node');
    const row = element('div', 'link-target-row');
    const label = makeLabel(node);
    root.append(row);
    if (node.children?.length) {
      const { branch, toggle } = makeBranch(node, label);
      row.append(toggle);
      if (node.type) row.append(label);
      root.append(branch);
    } else {
      row.append(element('span', 'link-target-indent'), label);
    }
    return root;
  }

  function render(value = '') {
    query = value.trim().toLocaleLowerCase();
    options.clear();
    const matches = filterTree(nodes, query);
    results.replaceChildren(...matches.map(renderNode));
    if (!matches.length) results.append(element('p', 'link-target-empty', tr('Nichts gefunden.')));
    onLayout();
  }

  return { render, select };
}
