'use strict';

/** Mount a live outline for the editor currently shown in a project description. */
export function mountProjectDescriptionOutline({ editor, host, layoutHost = host, tr }) {
  const outline = document.createElement('section');
  outline.className = 'project-outline';
  outline.setAttribute('role', 'navigation');
  outline.setAttribute('aria-label', tr('Inhaltsverzeichnis'));
  outline.innerHTML = `<div class="project-outline-title"></div><div class="project-outline-list"></div>`;
  outline.querySelector('.project-outline-title').textContent = tr('Inhaltsverzeichnis');
  const spacer = host.classList.contains('pages-rail') ? document.createElement('div') : null;
  if (spacer) {
    spacer.className = 'project-outline-spacer';
    spacer.setAttribute('aria-hidden', 'true');
    host.appendChild(spacer);
  }
  host.appendChild(outline);
  const list = outline.querySelector('.project-outline-list');
  let highlightAnimation = null;

  function render() {
    const headings = [...editor.querySelectorAll('h1, h2, h3')]
      .map((heading) => ({ heading, title: heading.textContent.replace(/\s+/g, ' ').trim() }))
      .filter((entry) => entry.title);
    outline.hidden = headings.length === 0;
    if (spacer) spacer.hidden = headings.length === 0;
    layoutHost.classList.toggle('has-project-outline', headings.length > 0);
    const activeItem = list.contains(document.activeElement) ? document.activeElement : null;
    const activeHeading = activeItem?.heading;
    const activeIndex = activeItem
      ? [...list.children].indexOf(document.activeElement)
      : -1;
    const current = new Map([...list.children].map((item) => [item.heading, item]));
    const next = headings.map(({ heading, title }) => {
      const item = current.get(heading) || document.createElement('button');
      item.type = 'button';
      item.className = `project-outline-item project-outline-${heading.tagName.toLowerCase()}`;
      item.dataset.testid = 'project-outline-item';
      item.heading = heading;
      if (item.textContent !== title) item.textContent = title;
      item.onclick = () => navigateToHeading(heading);
      return item;
    });
    for (const item of [...list.children]) {
      if (!next.includes(item)) item.remove();
    }
    next.forEach((item, index) => {
      if (list.children[index] !== item) list.insertBefore(item, list.children[index] || null);
    });
    if (activeIndex >= 0) {
      (next.find((item) => item.heading === activeHeading) || next[activeIndex] || next.at(-1))
        ?.focus({ preventScroll: true });
    }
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
    spacer?.remove();
    outline.remove();
  };
}
