'use strict';

/** E2E coverage for global and project-scoped content search. */
const test = require('node:test');
const { assert, startTestServer, withPage, setupAlice, loginInBrowser } = require('./helpers/e2e-ui');

test('UI E2E: Ctrl+K searches content and opens a task result', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = (await alice('POST', '/api/tasks', {
    title: 'Searchable cloud task', note: '<p>quasarpalette hidden note</p>',
  })).data;
  await alice('POST', `/api/tasks/${task.id}/comments`, { text: 'quasarpalette comment text' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('#global-search-btn').click();
    assert.equal(await page.locator('#palette-tab-search').getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Escape');
    await page.locator('#command-palette').waitFor({ state: 'hidden' });
    await page.keyboard.press('Control+k');
    const input = page.locator('#palette-input');
    assert.equal(await page.locator('#palette-tab-commands').getAttribute('aria-selected'), 'true');
    await input.fill('quasarpalette');
    assert.equal(await page.locator('.palette-item', { hasText: 'Searchable cloud task' }).count(), 0);
    await page.locator('#palette-tab-search').click();
    await input.fill('quasarpalette');
    const result = page.locator('.palette-item', { hasText: 'Searchable cloud task' });
    await result.first().waitFor();
    assert.match((await result.allTextContents()).join('\n'), /quasarpalette hidden note/);
    const categoryHeading = page.locator('.palette-group[data-category]').nth(1);
    await categoryHeading.waitFor();
    assert.equal(await categoryHeading.evaluate((element) => getComputedStyle(element).borderTopWidth), '1px');
    const lightMarker = await categoryHeading.evaluate((element) => getComputedStyle(element, '::before').backgroundColor);
    assert.equal(await categoryHeading.evaluate((element) => getComputedStyle(element).color), lightMarker);
    await page.evaluate(() => { document.body.dataset.theme = 'nord'; });
    const darkMarker = await categoryHeading.evaluate((element) => getComputedStyle(element, '::before').backgroundColor);
    assert.notEqual(lightMarker, darkMarker);
    assert.equal(await categoryHeading.evaluate((element) => getComputedStyle(element).color), darkMarker);
    await input.press('Enter');
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="overlay-title"]').inputValue(), task.title);
  });
});

test('UI E2E: project search scope and type filter constrain palette results', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const first = (await alice('POST', '/api/projects', { name: 'Atlas Alpha', description: '<p>zircon shared term</p>' })).data;
  const second = (await alice('POST', '/api/projects', { name: 'Atlas Beta', description: '<p>zircon shared term</p>' })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.setViewportSize({ width: 900, height: 900 });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: first.name }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="project-close"]').getAttribute('aria-label'), 'Schließen (Esc)');
    assert.equal((await page.locator('[data-testid="project-close"]').textContent()).trim(), '×');
    assert.match((await page.locator('[data-testid="project-complete"]').textContent()).trim(), /Open$/);
    assert.equal(await page.locator('[data-testid="project-complete"]').getAttribute('aria-label'), 'Projektstatus');
    assert.equal(await page.locator('[data-testid="project-complete"]').isVisible(), true);
    const headerControls = await page.evaluate(() => [
      '.project-title-pill', '[data-testid="project-close"]',
      '[data-testid="project-content-search"]', '[data-testid="project-complete"]', '.project-more summary',
    ].map((selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { selector, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height };
    }));
    assert.ok(Math.max(...headerControls.map((item) => item.top)) - Math.min(...headerControls.map((item) => item.top)) < 2,
      'project title and actions stay on one row at the tested desktop width');
    assert.ok(Math.max(...headerControls.map((item) => item.height)) - Math.min(...headerControls.map((item) => item.height)) < 1,
      'project header controls share one height');
    await page.evaluate(() => { document.documentElement.dataset.fontSize = 'xlarge'; });
    const scaledHeaderHeights = await page.evaluate(() => [
      '[data-testid="project-close"]', '[data-testid="project-content-search"]',
      '[data-testid="project-complete"]', '.project-more summary',
    ].map((selector) => document.querySelector(selector).getBoundingClientRect().height));
    assert.ok(Math.max(...scaledHeaderHeights) - Math.min(...scaledHeaderHeights) < 1,
      'header control heights still match at the largest font scale');
    await page.evaluate(() => { document.documentElement.dataset.fontSize = 'normal'; });
    await page.setViewportSize({ width: 600, height: 900 });
    const narrowControls = await page.evaluate(() => [
      '.project-title-pill', '[data-testid="project-close"]',
      '[data-testid="project-content-search"]', '[data-testid="project-complete"]', '.project-more summary',
    ].map((selector) => {
      const element = document.querySelector(selector);
      const rect = element.getBoundingClientRect();
      return { selector, visible: getComputedStyle(element).display !== 'none', left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }));
    assert.ok(narrowControls.every((item) => item.visible), 'narrow header keeps all primary controls visible');
    for (let i = 0; i < narrowControls.length; i++) {
      for (let j = i + 1; j < narrowControls.length; j++) {
        const a = narrowControls[i];
        const b = narrowControls[j];
        const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        assert.equal(overlap, false, `${a.selector} does not overlap ${b.selector} at narrow width`);
      }
    }
    for (let i = 0; i < headerControls.length; i++) {
      for (let j = i + 1; j < headerControls.length; j++) {
        const a = headerControls[i];
        const b = headerControls[j];
        const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        assert.equal(overlap, false, `${a.selector} does not overlap ${b.selector}`);
      }
    }
    await page.locator('[data-testid="project-content-search"]').click();
    assert.equal(await page.locator('.palette-tabs').isVisible(), false);
    assert.equal(await page.locator('#palette-project-clear').isVisible(), false);
    assert.equal(await page.locator('#palette-project-scope').isVisible(), false);
    await page.locator('#palette-input').fill('zircon');
    assert.equal(await page.locator('#palette-project-scope').isVisible(), false);
    const results = page.locator('.palette-item', { hasText: 'Atlas' });
    await results.first().waitFor();
    let text = (await results.allTextContents()).join('\n');
    assert.match(text, /Atlas Alpha/);
    assert.doesNotMatch(text, /Atlas Beta/);
    assert.equal(await page.locator('[data-filter="projects"] .palette-filter-count').textContent(), '1');

    await page.locator('[data-filter="projects"]').click();
    await page.waitForTimeout(300);
    text = (await results.allTextContents()).join('\n');
    assert.match(text, /Atlas Alpha/);
    assert.doesNotMatch(text, /Atlas Beta/);

    await page.keyboard.press('Escape');
    await page.locator('#command-palette').waitFor({ state: 'hidden' });
    await page.locator('[data-testid="project-close"]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
    await page.locator('#global-search-btn').click();
    assert.equal(await page.locator('.palette-tabs').isVisible(), true);
    assert.equal(await page.locator('#palette-tab-search').getAttribute('aria-selected'), 'true');
    await page.locator('#palette-input').fill('zircon');
    await page.waitForFunction(() => document.querySelectorAll('.palette-item').length >= 2);
    text = (await results.allTextContents()).join('\n');
    assert.match(text, /Atlas Alpha/);
    assert.match(text, /Atlas Beta/);
  });
});

test('UI E2E: clicking a comment result opens its task', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = (await alice('POST', '/api/tasks', { title: 'Task with searchable comment' })).data;
  const comment = (await alice('POST', `/api/tasks/${task.id}/comments`, { text: 'nebulaCommentTarget content' })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.keyboard.press('Control+k');
    await page.locator('#palette-tab-search').click();
    await page.locator('#palette-input').fill('nebulaCommentTarget');
    await page.locator('.palette-item', { hasText: task.title }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="overlay-title"]').inputValue(), task.title);
    const target = page.locator(`[data-comment-id="${comment.id}"]`);
    await target.waitFor();
    await page.waitForFunction((id) => document.querySelector(`[data-comment-id="${id}"]`)?.classList.contains('search-result-comment'), comment.id);
  });
});
