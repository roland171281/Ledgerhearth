'use strict';

/**
 * project layout browser E2E (part 2/2).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openProject, closeProject,
  longDescription, measureProject,
} = require('./helpers/project-layout-e2e');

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
    await page.keyboard.press('Control+k');
    await page.locator('#command-palette').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('#command-palette').waitFor({ state: 'hidden' });
    assert.equal(await panel.isVisible(), true,
      'Escape closes the command palette before the underlying project picker');
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.el), 'existingToggle');
    assert.equal(await page.locator('[data-testid="project-overlay"]').count(), 1, 'Escape only closes the picker');

    await toggle.click();
    await panel.waitFor();
    await page.locator('[data-testid="project-quick-add"]').evaluate((input) => input.focus());
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.el), 'existingToggle',
      'Escape returns focus to the picker trigger even when focus left the panel');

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
