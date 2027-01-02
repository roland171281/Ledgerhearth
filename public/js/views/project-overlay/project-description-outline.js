'use strict';

/** Mount a live outline for the editor currently shown in a project description. */
export function mountProjectDescriptionOutline({ editor, host, layoutHost = host, tr }) {
  const outline = document.createElement('section');
  outline.className = 'project-outline';
  outline.setAttribute('role', 'navigation');
  outline.setAttribute('aria-label', tr('Inhaltsverzeichnis'));
  outline.innerHTML = `<div class="project-outline-title"><span></span></div><div class="project-outline-list"></div>`;
  outline.querySelector('.project-outline-title span').textContent = tr('Inhaltsverzeichnis');
  host.appendChild(outline);
  const list = outline.querySelector('.project-outline-list');
  let highlightAnimation = null;

  function render() {
    const headings = [...editor.querySelectorAll('h1, h2, h3')]
      .map((heading) => ({ heading, title: heading.innerText.replace(/\s+/g, ' ').trim() }))
      .filter((entry) => entry.title);
    outline.hidden = headings.length === 0;
    layoutHost.classList.toggle('has-project-outline', headings.length > 0);
    const buttons = [...list.querySelectorAll('.project-outline-item')];
    const activeItem = buttons.includes(document.activeElement) ? document.activeElement : null;
    const activeHeading = activeItem?.heading;
    const activeIndex = activeItem ? buttons.indexOf(activeItem) : -1;
    const current = new Map(buttons.map((item) => [item.heading, item]));
    const tree = buildOutlineTree(headings);
    list.replaceChildren(...tree.map((node) => renderNode(node, current)));
    if (activeIndex >= 0) {
      const next = [...list.querySelectorAll('.project-outline-item')];
      (next.find((item) => item.heading === activeHeading) || next[activeIndex] || next.at(-1))
        ?.focus({ preventScroll: true });
    }
  }

  function renderNode(node, current) {
    const wrapper = document.createElement('div');
    wrapper.className = `project-outline-node project-outline-node-h${node.level}`;
    const item = current.get(node.heading) || document.createElement('button');
    item.type = 'button';
    item.className = `project-outline-item project-outline-h${node.level}`;
    item.dataset.testid = 'project-outline-item';
    item.heading = node.heading;
    if (item.textContent !== node.title) item.textContent = node.title;
    item.onclick = () => navigateToHeading(node.heading);
    wrapper.appendChild(item);
    if (node.children.length) {
      const children = document.createElement('div');
      children.className = 'project-outline-children';
      children.append(...node.children.map((child) => renderNode(child, current)));
      wrapper.appendChild(children);
    }
    return wrapper;
  }

  function navigateToHeading(heading) {
    const editorBox = editor.getBoundingClientRect();
    const headingBox = heading.getBoundingClientRect();
    editor.scrollTo({
      top: Math.max(0, editor.scrollTop + headingBox.top - editorBox.top - 12),
      behavior: 'smooth',
    });
    highlightAnimation?.cancel();
    highlightAnimation = heading.animate([
      { backgroundColor: 'color-mix(in srgb, var(--accent) 18%, transparent)' },
      { backgroundColor: 'transparent' },
    ], { duration: 900, easing: 'ease-out' });
  }

  const observer = new MutationObserver(render);
  observer.observe(editor, { childList: true, subtree: true, characterData: true });
  render();
  return () => {
    observer.disconnect();
    highlightAnimation?.cancel();
    layoutHost.classList.remove('has-project-outline');
    outline.remove();
  };
}

function buildOutlineTree(headings) {
  const roots = [];
  const parents = [];
  for (const entry of headings) {
    const level = Number(entry.heading.tagName.slice(1));
    while (parents.length && parents.at(-1).level >= level) parents.pop();
    const node = { ...entry, level, children: [] };
    (parents.at(-1)?.children || roots).push(node);
    parents.push(node);
  }
  return roots;
}
