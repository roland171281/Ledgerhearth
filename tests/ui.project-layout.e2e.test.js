'use strict';

/**
 * Browser E2E coverage for the project overlay layout:
 * - description/tasks height sharing + inner scrollbars + quiet outer scroll
 * - description auto-collapse on blur
 * - tasks card maximize/restore and collapse
 * - existing-task picker as fixed overlay (no reflow, no spurious scrollbar)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome-stable';

async function withPage(t, fn, { viewport = { width: 1280, height: 800 } } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];
  page.on('pageerror', (err) => pageErrors.push(String(err && err.stack ? err.stack : err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', (res) => {
    const status = res.status();
    if (status >= 500) badResponses.push(`${status} ${res.url()}`);
    if (status === 404 && !res.url().includes('/api/tasks/')) badResponses.push(`${status} ${res.url()}`);
  });
  try {
    await fn(page);
    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console.error(s): ${consoleErrors.join(' | ')}`);
    assert.deepEqual(badResponses, [], `Unexpected HTTP 404/5xx response(s): ${badResponses.join(' | ')}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function setupAlice(srv) {
  const alice = createCookieClient(srv.baseUrl);
  const res = await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim', displayName: 'Alice' });
  assert.equal(res.status, 201);
  return alice;
}

async function login(page, baseUrl) {
  await page.goto(baseUrl + '/');
  await page.locator('#auth-user').fill('alice');
  await page.locator('#auth-pass').fill('geheim');
  await page.locator('.auth-submit').click();
  await page.locator('[data-nav="today"]').waitFor();
  await page.locator('#main').waitFor();
}

async function openProject(page, name) {
  if (!(await page.locator('[data-testid="projects-view"]').isVisible())) {
    await page.locator('[data-testid="nav-projects"]').click();
  }
  await page.locator('[data-testid="projects-view"]').waitFor();
  await page.locator(`[data-testid="project-row"][title="${name}"]`).click();
  await page.locator('[data-testid="project-overlay"]').waitFor();
  await page.locator('[data-testid="project-description"]').waitFor({ state: 'attached' });
  // Let the overlay-in animation settle before geometric measurements.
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
      box: {
        rect: rect(box),
        clientH: box.clientHeight,
        scrollH: box.scrollHeight,
        overflowY: getComputedStyle(box).overflowY,
      },
      comments: {
        collapsed: comments.classList.contains('collapsed'),
        bodyDisplay: getComputedStyle(comments.querySelector('.c-body')).display,
      },
      history: {
        collapsed: history.classList.contains('collapsed'),
        bodyDisplay: getComputedStyle(history.querySelector('.c-body')).display,
      },
    };
  });
}

test('UI E2E: Project layout — long description and tasks split height 50/50, inner scrollbars only', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Langprojekt', description: longDescription(24) })).data;
  for (let i = 1; i <= 20; i++) {
    await alice('POST', '/api/tasks', { title: `Aufgabe ${i}`, list: 'inbox', projectId: project.id });
  }
  await alice('POST', `/api/projects/${project.id}/comments`, { text: 'Projektnotiz' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, 'Langprojekt');
    await page.waitForFunction(() => document.querySelector('[data-el="descCard"]')?.classList.contains('is-long'));

    const initial = await measureProject(page);
    // Title pill stretches across the header right up to the members panel.
    const header = await page.evaluate(() => {
      const title = document.querySelector('.project-title-pill').getBoundingClientRect();
      const block = document.querySelector('.project-title-block').getBoundingClientRect();
      const members = document.querySelector('[data-el="membersPanel"]')?.getBoundingClientRect();
      return { title: { left: title.left, right: title.right, width: title.width }, blockWidth: block.width, members: members && { left: members.left, right: members.right } };
    });
    assert.ok(header.members, 'project header must contain a members panel');
    assert.ok(Math.abs(header.title.width - header.blockWidth) <= 1,
      `title pill should fill its block (${header.title.width} vs ${header.blockWidth})`);
    assert.ok(header.members.left - header.title.right >= 0 && header.members.left - header.title.right <= 12,
      `title pill should extend up to members panel (gap ${header.members.left - header.title.right})`);
    assert.equal(initial.desc.collapsed, false);
    assert.equal(initial.desc.isLong, true);
    assert.equal(initial.scroll.overflowY, 'auto');
    assert.ok(initial.scroll.scrollH <= initial.scroll.clientH + 1,
      `outer project scroll must not appear (scrollH ${initial.scroll.scrollH}, clientH ${initial.scroll.clientH})`);
    // Long description shares the remaining height roughly 50/50 with the tasks card.
    assert.ok(initial.desc.rect.h > 150, `description card should be tall, got ${initial.desc.rect.h}`);
    assert.ok(initial.tasks.rect.h > 150, `tasks card should be tall, got ${initial.tasks.rect.h}`);
    assert.ok(Math.abs(initial.desc.rect.h - initial.tasks.rect.h) <= 6,
      `description (${initial.desc.rect.h}) and tasks (${initial.tasks.rect.h}) should share height ~50/50`);
    // The 20 tasks overflow inside the tasks card (own scrollbar), not the page.
    assert.equal(initial.box.overflowY, 'auto');
    assert.ok(initial.box.clientH > 40, `tasks list must stay usable, got ${initial.box.clientH}`);
    assert.ok(initial.box.scrollH > initial.box.clientH, 'many tasks must scroll inside the tasks box');

    // Journal comments/history are collapsed by default and take no body height.
    assert.equal(initial.comments.collapsed, true);
    assert.equal(initial.comments.bodyDisplay, 'none');
    assert.equal(initial.history.collapsed, true);
    assert.equal(initial.history.bodyDisplay, 'none');

    // Maximize tasks: fixed overlay fills the viewport, body + list grow, label flips.
    const normalH = initial.tasks.rect.h;
    await page.locator('[data-el="tasksMax"]').click();
    await page.waitForFunction(() => document.querySelector('[data-el="tasksCard"]')?.classList.contains('maximized'));
    const maxed = await measureProject(page);
    assert.equal(maxed.tasks.maximized, true);
    assert.equal(maxed.tasks.collapsed, false);
    assert.equal(maxed.tasks.zIndex, '600');
    assert.ok(maxed.tasks.rect.x >= 39 && maxed.tasks.rect.x <= 41, `maximized x should be 40, got ${maxed.tasks.rect.x}`);
    assert.ok(maxed.tasks.rect.y >= 39 && maxed.tasks.rect.y <= 41, `maximized y should be 40, got ${maxed.tasks.rect.y}`);
    assert.ok(maxed.tasks.rect.w >= 1199 && maxed.tasks.rect.w <= 1201, `maximized width should be 1200, got ${maxed.tasks.rect.w}`);
    assert.ok(maxed.tasks.rect.h >= 719 && maxed.tasks.rect.h <= 721, `maximized height should be 720, got ${maxed.tasks.rect.h}`);
    assert.equal(maxed.tasks.bodyDisplay, 'flex');
    assert.equal(await page.locator('[data-el="tasksMax"]').getAttribute('aria-label'), 'Aufgaben verkleinern');
    assert.equal(maxed.box.overflowY, 'auto');
    assert.ok(maxed.box.scrollH > maxed.box.clientH, 'maximized tasks list still scrolls internally');

    // Restore: same geometry as before maximizing.
    await page.locator('[data-el="tasksMax"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-el="tasksCard"]')?.classList.contains('maximized'));
    const restored = await measureProject(page);
    assert.ok(Math.abs(restored.tasks.rect.h - normalH) <= 2,
      `restored tasks height ${restored.tasks.rect.h} should match ${normalH}`);
    assert.equal(await page.locator('[data-el="tasksMax"]').getAttribute('aria-label'), 'Aufgaben maximieren');

    // Collapsing hides the body (unlayered CSS regression guard).
    await page.locator('[data-el="tasksHead"] h3').click();
    await page.waitForFunction(() => document.querySelector('[data-el="tasksCard"]')?.classList.contains('collapsed'));
    const collapsed = await measureProject(page);
    assert.equal(collapsed.tasks.collapsed, true);
    assert.equal(collapsed.tasks.bodyDisplay, 'none');
    assert.equal(collapsed.tasks.ariaExpanded, 'false');
    assert.ok(collapsed.tasks.rect.h > 0 && collapsed.tasks.rect.h < 70,
      `collapsed tasks card should only show header, got ${collapsed.tasks.rect.h}`);
    assert.ok(collapsed.desc.rect.h > 0, 'description remains visible when tasks collapse');

    // Maximizing from collapsed auto-expands first, then restores to expanded.
    await page.locator('[data-el="tasksMax"]').click();
    const maxFromCollapsed = await measureProject(page);
    assert.equal(maxFromCollapsed.tasks.collapsed, false);
    assert.equal(maxFromCollapsed.tasks.maximized, true);
    assert.equal(maxFromCollapsed.tasks.bodyDisplay, 'flex');
    await page.locator('[data-el="tasksMax"]').click();
    const expandedAgain = await measureProject(page);
    assert.equal(expandedAgain.tasks.maximized, false);
    assert.equal(expandedAgain.tasks.collapsed, false);
    assert.equal(expandedAgain.tasks.bodyDisplay, 'flex');
    assert.ok(Math.abs(expandedAgain.tasks.rect.h - normalH) <= 2);
  });
});

test('UI E2E: Project layout — short/empty description, auto-collapse on blur, single vs many tasks', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const kurz = (await alice('POST', '/api/projects', { name: 'Kurz', description: '<p>Kurze Beschreibung</p>' })).data;
  await alice('POST', '/api/tasks', { title: 'Einzige Aufgabe', list: 'inbox', projectId: kurz.id });
  const viele = (await alice('POST', '/api/projects', { name: 'KurzViele', description: '<p>Kurz</p>' })).data;
  for (let i = 1; i <= 20; i++) {
    await alice('POST', '/api/tasks', { title: `Kurzaufgabe ${i}`, list: 'inbox', projectId: viele.id });
  }
  await alice('POST', '/api/projects', { name: 'Leerprojekt' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);

    // Short description + single task: description stays compact, tasks take the
    // remaining space, and a single task needs no inner scrollbar.
    await openProject(page, 'Kurz');
    const one = await measureProject(page);
    assert.equal(one.desc.collapsed, false);
    assert.equal(one.desc.isLong, false);
    assert.ok(one.desc.rect.h > 100 && one.desc.rect.h < 200,
      `short description should stay compact, got ${one.desc.rect.h}`);
    assert.ok(one.tasks.rect.h > one.desc.rect.h + 80,
      `tasks should use remaining height (desc ${one.desc.rect.h}, tasks ${one.tasks.rect.h})`);
    assert.ok(one.scroll.scrollH <= one.scroll.clientH + 1, 'outer scroll must stay quiet with one task');
    assert.equal(one.box.overflowY, 'auto');
    assert.ok(one.box.scrollH <= one.box.clientH + 1,
      `one task must not show a tasks scrollbar (scrollH ${one.box.scrollH}, clientH ${one.box.clientH})`);

    // Project journal comments: collapsed by default, toggle expands/collapses.
    assert.equal(one.comments.collapsed, true);
    assert.equal(one.comments.bodyDisplay, 'none');
    await page.locator('#project-comments-toggle').click();
    assert.equal(await page.locator('[data-el="comments"]').evaluate((el) => el.classList.contains('collapsed')), false);
    assert.notEqual(
      await page.locator('[data-el="comments"] .c-body').evaluate((el) => getComputedStyle(el).display),
      'none'
    );
    await page.locator('#project-comments-toggle').click();
    assert.equal(await page.locator('[data-el="comments"]').evaluate((el) => el.classList.contains('collapsed')), true);
    await closeProject(page);

    // Short description + many tasks: still no outer scrollbar, tasks scroll inside.
    await openProject(page, 'KurzViele');
    const many = await measureProject(page);
    assert.equal(many.desc.isLong, false);
    assert.ok(many.scroll.scrollH <= many.scroll.clientH + 1, 'outer scroll must stay quiet with many tasks');
    assert.equal(many.box.overflowY, 'auto');
    assert.ok(many.box.scrollH > many.box.clientH, 'many tasks need their own internal scrollbar');
    await closeProject(page);

    // Empty description starts collapsed; expanding + blurring empty collapses again.
    await openProject(page, 'Leerprojekt');
    const empty = await measureProject(page);
    assert.equal(empty.desc.collapsed, true);
    assert.equal(empty.desc.bodyDisplay, 'none');
    assert.equal(await page.locator('[data-el="descToggle"]').getAttribute('aria-expanded'), 'false');
    await page.locator('[data-el="descToggle"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-el="descCard"]')?.classList.contains('collapsed'));
    const editor = page.locator('[data-testid="project-description"] .editor');
    await editor.click();
    await page.locator('[data-testid="project-quick-add"]').click();
    await page.waitForFunction(() => document.querySelector('[data-el="descCard"]')?.classList.contains('collapsed'));
    assert.equal(await page.locator('[data-el="descToggle"]').getAttribute('aria-expanded'), 'false');

    // Non-empty description stays open after blur (and saves).
    await page.locator('[data-el="descToggle"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-el="descCard"]')?.classList.contains('collapsed'));
    await editor.fill('Bleibt sichtbar');
    await page.locator('[data-testid="project-quick-add"]').click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((el) => el.classList.contains('collapsed')), false);
    await page.waitForTimeout(700);
    const saved = (await alice('GET', '/api/state')).data.projects.find((p) => p.name === 'Leerprojekt');
    assert.match(saved.description, /Bleibt sichtbar/);
  });
});

test('UI E2E: Project existing-task picker — fixed overlay, no reflow, no spurious scrollbar', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Pickerprojekt', description: longDescription(18) })).data;
  await alice('POST', '/api/tasks', { title: 'Aufgabe im Projekt', list: 'inbox', projectId: project.id });
  for (let i = 1; i <= 30; i++) {
    await alice('POST', '/api/tasks', { title: `Bestehende Aufgabe ${i}`, list: 'inbox' });
  }

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, 'Pickerprojekt');
    await page.waitForFunction(() => document.querySelector('[data-el="descCard"]')?.classList.contains('is-long'));

    const toggle = page.locator('[data-el="existingToggle"]');
    const panel = page.locator('[data-el="existingPanel"]');
    const search = page.locator('[data-el="existingSearch"]');
    const groups = page.locator('[data-el="existingGroups"]');
    const before = await page.evaluate(() => {
      const card = document.querySelector('[data-el="tasksCard"]');
      const scroll = document.querySelector('.project-scroll');
      const quick = document.querySelector('[data-testid="project-quick-add"]').getBoundingClientRect();
      const togg = document.querySelector('[data-el="existingToggle"]').getBoundingClientRect();
      return {
        cardH: card.getBoundingClientRect().height,
        scrollH: scroll.scrollHeight,
        scrollClientH: scroll.clientHeight,
        quick: { top: quick.top, bottom: quick.bottom, left: quick.left, right: quick.right, h: quick.height },
        togg: { top: togg.top, bottom: togg.bottom, left: togg.left, right: togg.right, h: togg.height },
      };
    });
    // Quick-add input and existing toggle sit side by side on the same row.
    assert.ok(Math.abs(before.quick.top - before.togg.top) <= 1,
      `input (top ${before.quick.top}) and toggle (top ${before.togg.top}) must align`);
    assert.ok(before.quick.right <= before.togg.left + 1,
      `input (right ${before.quick.right}) must sit left of toggle (left ${before.togg.left})`);
    assert.ok(Math.abs(before.quick.h - before.togg.h) <= 2,
      `input (${before.quick.h}) and toggle (${before.togg.h}) heights should match`);

    const panelMetrics = () => page.evaluate(() => {
      const p = document.querySelector('[data-el="existingPanel"]');
      const card = document.querySelector('[data-el="tasksCard"]');
      const scroll = document.querySelector('.project-scroll');
      const r = p.getBoundingClientRect();
      return {
        display: getComputedStyle(p).display,
        visible: r.width > 0 && r.height > 0,
        position: getComputedStyle(p).position,
        zIndex: getComputedStyle(p).zIndex,
        overflowY: getComputedStyle(p).overflowY,
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
        panelClientH: p.clientHeight,
        panelScrollH: p.scrollHeight,
        maxHeight: p.style.maxHeight,
        openAbove: p.dataset.openAbove,
        cardH: card.getBoundingClientRect().height,
        outerScrollH: scroll.scrollHeight,
        outerScrollClientH: scroll.clientHeight,
        itemCount: p.querySelectorAll('.add-item').length,
        visibleItemCount: [...p.querySelectorAll('.add-item')].filter((el) => el.getClientRects().length > 0).length,
        groupCount: p.querySelectorAll('.add-group').length,
      };
    });
    const assertInsideViewport = (m, vw = 1280, vh = 800) => {
      assert.ok(m.rect.left >= 0 && m.rect.right <= vw + 0.5,
        `panel horizontally inside viewport: ${m.rect.left}..${m.rect.right}`);
      assert.ok(m.rect.top >= 0 && m.rect.bottom <= vh + 0.5,
        `panel vertically inside viewport: ${m.rect.top}..${m.rect.bottom}`);
    };
    const assertNoReflow = (m) => {
      assert.ok(Math.abs(m.cardH - before.cardH) <= 1,
        `tasks card must not reflow when panel opens (${before.cardH} -> ${m.cardH})`);
      assert.ok(m.outerScrollH <= m.outerScrollClientH + 1,
        'outer project scroll must stay quiet while panel is open');
    };
    const assertNoSpuriousScrollbar = (m) => {
      assert.ok(m.panelScrollH <= m.panelClientH + 1,
        `panel must not scroll when content fits (scrollH ${m.panelScrollH}, clientH ${m.panelClientH})`);
    };

    // Open: fixed overlay, stays in viewport, no reflow, empty collapsed inbox
    // group means content fits -> no scrollbar.
    await toggle.click();
    await panel.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.el), 'existingSearch');
    const opened = await panelMetrics();
    assert.equal(opened.position, 'fixed');
    assert.equal(opened.zIndex, '600');
    assert.equal(opened.overflowY, 'auto');
    assertInsideViewport(opened);
    assertNoReflow(opened);
    assertNoSpuriousScrollbar(opened);
    assert.equal(opened.visibleItemCount, 0, 'collapsed groups hide their items');
    assert.equal(opened.groupCount, 1, 'only inbox group with unassigned tasks exists');

    // Expanding the group re-measures: 30 items exceed the viewport -> panel
    // clamps to the viewport and scrolls internally, still without page reflow.
    await groups.locator('.add-group-head').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-el="existingGroups"] .add-item').length === 30);
    const expanded = await panelMetrics();
    assert.equal(expanded.itemCount, 30);
    assert.equal(expanded.visibleItemCount, 30);
    assertInsideViewport(expanded);
    assertNoReflow(expanded);
    assert.ok(expanded.panelScrollH > expanded.panelClientH,
      `30 items must scroll inside the panel (scrollH ${expanded.panelScrollH}, clientH ${expanded.panelClientH})`);
    assert.ok(expanded.rect.height <= 780.5, 'panel must clamp to viewport height');

    // Filtering to 11 items fits the viewport even though neither anchor side
    // has enough room -> panel moves to fit instead of showing a scrollbar.
    await search.fill('Bestehende Aufgabe 1');
    await page.waitForFunction(() => document.querySelectorAll('[data-el="existingGroups"] .add-item').length === 11);
    const filtered = await panelMetrics();
    assert.equal(filtered.itemCount, 11);
    assert.equal(filtered.visibleItemCount, 11);
    assertInsideViewport(filtered);
    assertNoReflow(filtered);
    assertNoSpuriousScrollbar(filtered);
    assert.ok(filtered.groupCount >= 1);

    // No results: panel shrinks, stays in viewport and scroll-free.
    await search.fill('gibt es nicht');
    await groups.locator('.add-empty').waitFor();
    const emptySearch = await panelMetrics();
    assert.equal(emptySearch.visibleItemCount, 0);
    assertInsideViewport(emptySearch);
    assertNoReflow(emptySearch);
    assertNoSpuriousScrollbar(emptySearch);

    // Resize while open repositions within the new viewport.
    await search.fill('Bestehende Aufgabe 1');
    await page.waitForFunction(() => document.querySelectorAll('[data-el="existingGroups"] .add-item').length === 11);
    await page.setViewportSize({ width: 1000, height: 620 });
    await page.waitForFunction(() => {
      const r = document.querySelector('[data-el="existingPanel"]').getBoundingClientRect();
      return r.bottom <= 620 && r.right <= 1000;
    });
    const resized = await panelMetrics();
    assertInsideViewport(resized, 1000, 620);
    assertNoSpuriousScrollbar(resized);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Outside click closes the panel (pointerdown outside panel + toggle).
    await page.locator('[data-testid="project-quick-add"]').click();
    await panel.waitFor({ state: 'hidden' });

    // Escape closes and returns focus to the toggle.
    await toggle.click();
    await panel.waitFor();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.el), 'existingToggle');
    assert.equal(await page.locator('[data-testid="project-overlay"]').count(), 1, 'Escape only closes the picker');

    // Toggle closes again on second click; panel can be reopened afterwards.
    await toggle.click();
    await panel.waitFor();
    await toggle.click();
    await panel.waitFor({ state: 'hidden' });
    await toggle.click();
    await panel.waitFor();
    assertInsideViewport(await panelMetrics());
    await page.locator('[data-testid="project-quick-add"]').click();
    await panel.waitFor({ state: 'hidden' });
  });
});
