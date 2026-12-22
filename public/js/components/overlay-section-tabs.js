'use strict';

/** Makes overlay comment, history and backlink sections behave like one accordion. */
export function installOverlaySectionTabs(container) {
  if (!container) return;
  const sections = [...container.querySelectorAll(':scope > .comments-block')];
  for (const section of sections) {
    const heading = section.querySelector(':scope > h3');
    if (!heading) continue;
    heading.setAttribute('role', 'button');
    heading.setAttribute('tabindex', '0');
    heading.setAttribute('aria-expanded', 'false');
    heading.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      heading.click();
    };
  }
  container.addEventListener('click', (event) => {
    const heading = event.target.closest('.overlay-sections > .comments-block > h3');
    const active = heading?.parentElement;
    if (!active) return;
    const expanded = !active.classList.contains('collapsed');
    heading.setAttribute('aria-expanded', String(expanded));
    if (!expanded) return;
    for (const section of sections) {
      if (section === active) continue;
      section.classList.add('collapsed');
      section.querySelector(':scope > h3')?.setAttribute('aria-expanded', 'false');
    }
  });
}
