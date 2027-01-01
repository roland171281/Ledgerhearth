'use strict';

/** rich editor E2E: slash and toolbar menu overlay positioning/scrolling. */

const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login,
} = require('./helpers/e2e-ui');

test('editor: slash menu escapes the description card and scrolls when space is short', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/projects', { name: 'SlashOverlay', description: '<p>Basis</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'SlashOverlay' }).click();
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    const editor = page.locator('[data-testid="project-description"] .editor');
    await editor.waitFor();
    await editor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('/');

    const menu = page.locator('[data-testid="project-description"] .editor-menu');
    await menu.waitFor();
    const metrics = await page.evaluate(() => {
      const menuEl = document.querySelector('[data-testid="project-description"] .editor-menu');
      const card = document.querySelector('.project-desc-card');
      const mr = menuEl.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      const hitY = Math.min(mr.bottom - 12, cr.bottom + 20);
      const hit = document.elementFromPoint(mr.left + 12, hitY);
      return {
        position: getComputedStyle(menuEl).position,
        overflowY: getComputedStyle(menuEl).overflowY,
        rect: { top: mr.top, bottom: mr.bottom, left: mr.left, right: mr.right },
        cardBottom: cr.bottom,
        vw: window.innerWidth,
        vh: window.innerHeight,
        scrollHeight: menuEl.scrollHeight,
        clientHeight: menuEl.clientHeight,
        popoverOpen: menuEl.matches(':popover-open'),
        hitInside: !!(hit && hit.closest && hit.closest('.editor-menu') === menuEl),
      };
    });
    assert.equal(metrics.position, 'fixed');
    assert.equal(metrics.overflowY, 'auto');
    assert.equal(metrics.popoverOpen, true);
    assert.ok(metrics.rect.top >= 8, `top ${metrics.rect.top}`);
    assert.ok(metrics.rect.bottom <= metrics.vh - 8 + 1, `bottom ${metrics.rect.bottom} / vh ${metrics.vh}`);
    assert.ok(metrics.rect.left >= 8 && metrics.rect.right <= metrics.vw - 8);
    assert.ok(metrics.rect.bottom > metrics.cardBottom, 'menu must extend beyond the description card');
    assert.equal(metrics.hitInside, true, 'menu below the card edge must not be clipped');
    assert.ok(metrics.scrollHeight > metrics.clientHeight, 'long slash menu must scroll in available space');
    assert.ok(metrics.clientHeight > 100, `menu should keep usable height, got ${metrics.clientHeight}`);

    // Keyboard navigation scrolls the active row into view.
    for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowDown');
    const activeVisible = await page.evaluate(() => {
      const menuEl = document.querySelector('[data-testid="project-description"] .editor-menu');
      const active = menuEl.querySelector('.menu-item.active');
      if (!active) return false;
      const ar = active.getBoundingClientRect();
      const mr = menuEl.getBoundingClientRect();
      return ar.top >= mr.top - 1 && ar.bottom <= mr.bottom + 1;
    });
    assert.equal(activeVisible, true);
    assert.ok(await menu.evaluate((el) => el.scrollTop > 0), 'menu must be scrolled to the active row');

    await page.keyboard.press('Escape');
    assert.equal(await menu.isVisible(), false);
  });
});

test('editor: toolbar dropdown also overlays the description card without clipping', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/projects', { name: 'MenuOverlay', description: '<p>Basis</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'MenuOverlay' }).click();
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    const editor = page.locator('[data-testid="project-description"] .editor');
    await editor.waitFor();
    await editor.click();
    await page.locator('[data-testid="project-description"] .tb-btn[data-menu="insert"]').click();
    const menu = page.locator('[data-testid="project-description"] .editor-menu');
    await menu.waitFor();
    const metrics = await page.evaluate(() => {
      const menuEl = document.querySelector('[data-testid="project-description"] .editor-menu');
      const card = document.querySelector('.project-desc-card');
      const mr = menuEl.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      const hit = document.elementFromPoint(mr.left + 12, Math.min(mr.bottom - 10, cr.bottom + 20));
      return {
        position: getComputedStyle(menuEl).position,
        top: mr.top,
        bottom: mr.bottom,
        vh: window.innerHeight,
        cardBottom: cr.bottom,
        icons: menuEl.querySelectorAll('.mi-ico').length,
        hitInside: !!(hit && hit.closest && hit.closest('.editor-menu') === menuEl),
      };
    });
    assert.equal(metrics.position, 'fixed');
    assert.ok(metrics.top >= 8 && metrics.bottom <= metrics.vh - 8 + 1);
    assert.ok(metrics.bottom > metrics.cardBottom);
    assert.equal(metrics.hitInside, true);
    assert.equal(metrics.icons, 8);
  });
});
