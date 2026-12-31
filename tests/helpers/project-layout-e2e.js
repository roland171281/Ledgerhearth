'use strict';

/** Shared helpers for project layout browser E2E files. */

const base = require('./e2e-ui');

function withPage(t, fn, { viewport = { width: 1280, height: 800 } } = {}) {
  return base.withPage(t, fn, { permissions: [], viewport });
}

function login(page, baseUrl, options = {}) {
  return base.login(page, baseUrl, { waitAuth: false, toInbox: false, ...options });
}

async function openProject(page, name) {
  if (!(await page.locator('[data-testid="projects-view"]').isVisible())) {
    await page.locator('[data-testid="nav-projects"]').click();
  }
  await page.locator('[data-testid="projects-view"]').waitFor();
  await page.locator(`[data-testid="project-row"][title="${name}"]`).click();
  await page.locator('[data-testid="project-overlay"]').waitFor();
  await page.locator('[data-testid="project-description"]').waitFor({ state: 'attached' });
  await page.waitForTimeout(220);
}

async function closeProject(page) {
  await page.locator('[data-testid="project-close"]').click();
  await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
}

function longDescription(paragraphs = 24) {
  return Array.from({ length: paragraphs }, (_, i) =>
    `<p>Absatz ${i + 1}: ausführliche Projektbeschreibung mit genug Text, damit die Karte deutlich höher als die Hälfte des verfügbaren Platzes wird.</p>`
  ).join('');
}

async function measureProject(page) {
  return page.evaluate(() => {
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    const scroll = document.querySelector('.project-scroll');
    const desc = document.querySelector('[data-el="descCard"]');
    const tasks = document.querySelector('[data-el="tasksCard"]');
    const tasksBody = tasks.querySelector('.day-card-body');
    const box = document.querySelector('[data-el="tasksBox"]');
    const comments = document.querySelector('[data-el="comments"]');
    const history = document.querySelector('[data-el="history"]');
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      scroll: {
        clientH: scroll.clientHeight,
        scrollH: scroll.scrollHeight,
        overflowY: getComputedStyle(scroll).overflowY,
        containerType: getComputedStyle(scroll).containerType,
      },
      desc: {
        rect: rect(desc),
        collapsed: desc.classList.contains('collapsed'),
        isLong: desc.classList.contains('is-long'),
        maximized: desc.classList.contains('maximized'),
        bodyDisplay: getComputedStyle(desc.querySelector('.project-desc-body')).display,
      },
      tasks: {
        rect: rect(tasks),
        collapsed: tasks.classList.contains('collapsed'),
        maximized: tasks.classList.contains('maximized'),
        bodyDisplay: getComputedStyle(tasksBody).display,
        zIndex: getComputedStyle(tasks).zIndex,
        ariaExpanded: document.querySelector('[data-el="tasksHead"]').getAttribute('aria-expanded'),
      },
      box: { rect: rect(box), clientH: box.clientHeight, scrollH: box.scrollHeight, overflowY: getComputedStyle(box).overflowY },
      comments: { collapsed: comments.classList.contains('collapsed'), bodyDisplay: getComputedStyle(comments.querySelector('.c-body')).display },
      history: { collapsed: history.classList.contains('collapsed'), bodyDisplay: getComputedStyle(history.querySelector('.c-body')).display },
    };
  });
}

module.exports = { ...base, withPage, login, openProject, closeProject, longDescription, measureProject };
