'use strict';

/** Focused browser coverage for project page creation and its async lifecycle. */
const test = require('node:test');
const { assert, startTestServer, withPage, setupAlice, loginInBrowser } = require('./helpers/e2e-ui');

test('UI E2E: project page creation follows Insert and stays disabled while pending', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Neue Projektseite', description: '<p>Bestehender Text</p>' })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: project.name }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    const addPage = page.locator('[data-testid="project-page-add"]');
    assert.equal(await addPage.innerText(), 'Seite hinzufügen');
    assert.equal(await addPage.getAttribute('aria-label'), 'Seite hinzufügen');
    assert.equal(await addPage.getAttribute('title'), 'Seite hinzufügen');
    assert.equal(await addPage.locator('svg').count(), 0);
    assert.ok(await addPage.evaluate((button) => {
      const insert = button.closest('.toolbar').querySelector('[data-menu="insert"]');
      return !!insert && button.previousElementSibling === insert;
    }), 'page creation immediately follows the Insert menu in the toolbar');

    let startRequest;
    let releaseRequest;
    const started = new Promise((resolve) => { startRequest = resolve; });
    const held = new Promise((resolve) => { releaseRequest = resolve; });
    let createCount = 0;
    await page.route(`**/api/projects/${project.id}/pages`, async (route) => {
      if (route.request().method() === 'POST') {
        createCount += 1;
        startRequest();
        await held;
      }
      await route.continue();
    });
    await addPage.click();
    await started;
    try {
      assert.equal(await addPage.isDisabled(), true);
      const editToggle = page.locator('[data-testid="project-description-edit-toggle"]');
      await editToggle.click();
      await editToggle.click();
      assert.equal(await addPage.isDisabled(), true,
        'lock and unlock do not re-enable the pending request');
      assert.equal(createCount, 1);
    } finally {
      releaseRequest();
    }
    await page.locator('.pages-shell').waitFor();
    await page.unroute(`**/api/projects/${project.id}/pages`);
    assert.equal((await alice('GET', `/api/projects/${project.id}/pages`)).data.pages.length, 1);
  });
});

test('UI E2E: delayed page creation cannot mutate the newly opened project', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const original = (await alice('POST', '/api/projects', { name: 'Ursprungsprojekt', description: '<p>Text A</p>' })).data;
  const next = (await alice('POST', '/api/projects', { name: 'Nächstes Projekt', description: '<p>Text B</p>' })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: original.name }).click();
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    let startRequest;
    let releaseRequest;
    const started = new Promise((resolve) => { startRequest = resolve; });
    const held = new Promise((resolve) => { releaseRequest = resolve; });
    await page.route(`**/api/projects/${original.id}/pages`, async (route) => {
      if (route.request().method() === 'POST') {
        startRequest();
        await held;
      }
      await route.continue();
    });
    await page.locator('[data-testid="project-page-add"]').click();
    await started;
    await page.locator('[data-testid="project-close"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: next.name }).click();
    const response = page.waitForResponse((result) =>
      result.url().includes(`/api/projects/${original.id}/pages`) && result.request().method() === 'POST');
    releaseRequest();
    await response;
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.pages-shell').count(), 0,
      'the new project stays in its own single-description mode');
    assert.equal((await alice('GET', `/api/projects/${original.id}/pages`)).data.pages.length, 1);
    assert.equal((await alice('GET', `/api/projects/${next.id}/pages`)).data.pages.length, 0);
  });
});
