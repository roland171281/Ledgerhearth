'use strict';

/** Focused browser coverage for project page ordering. */
const test = require('node:test');
const { assert, startTestServer, withPage, setupAlice, loginInBrowser } = require('./helpers/e2e-ui');

async function seedProject(alice, name, titles = ['Eins', 'Zwei', 'Drei']) {
  const project = (await alice('POST', '/api/projects', { name, description: '<p>Start</p>' })).data;
  const pages = [];
  for (const title of titles) {
    pages.push((await alice('POST', `/api/projects/${project.id}/pages`, { title, content: '<p>Start</p>' })).data);
  }
  return { project, pages };
}

async function openProject(page, baseUrl, name) {
  await loginInBrowser(page, baseUrl);
  await page.locator('[data-testid="nav-projects"]').click();
  await page.locator('[data-testid="project-row"]', { hasText: name }).click();
  await page.locator('.pages-shell').waitFor();
  await page.locator('[data-testid="project-description-edit-toggle"]').click();
}

async function visiblePageIds(page) {
  return page.locator('.page-tab-row').evaluateAll((rows) => rows.map((row) => row.dataset.pageId));
}

async function dragToPageTitle(source, target, edge) {
  const box = await target.boundingBox();
  const y = edge === 'after' ? Math.max(1, box.height - 1) : 1;
  await source.dragTo(target, { targetPosition: { x: box.width / 2, y } });
}

test('UI E2E: project pages reorder by drag and keyboard and persist without losing the active draft', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const { project, pages } = await seedProject(alice, 'Seitenreihenfolge');

  await withPage(t, async (page) => {
    await openProject(page, srv.baseUrl, 'Seitenreihenfolge');
    const hintId = await page.locator('[data-testid="page-tab"]').first().getAttribute('aria-describedby');
    assert.match(await page.locator(`[id="${hintId}"]`).textContent(), /Leertaste.*Pfeiltasten.*Escape/);
    const textDrop = await page.locator('.page-tab-row').first().evaluate((target, sourceId) => {
      const transfer = new DataTransfer(); transfer.setData('text/plain', sourceId);
      const y = target.getBoundingClientRect().top + 1;
      const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer, clientY: y });
      target.dispatchEvent(over);
      const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientY: y });
      target.dispatchEvent(drop);
      return [over.defaultPrevented, drop.defaultPrevented, target.closest('.pages-list').querySelectorAll('.drop-before, .drop-after').length];
    }, pages[1].id);
    assert.deepEqual(textDrop, [false, false, 0], 'selected text cannot show a page reorder marker or act as a page drag');
    assert.deepEqual(await visiblePageIds(page), pages.map((item) => item.id));
    const leaveMarker = await page.locator('.page-tab-row').nth(1).evaluate((target, sourceId) => {
      const list = target.closest('.pages-list');
      const source = list.querySelector('.page-tab-row');
      const transfer = new DataTransfer(); transfer.setData('application/x-mytodos-page-id', sourceId);
      source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer,
        clientY: target.getBoundingClientRect().top + 1 }));
      const marked = target.classList.contains('drop-before') || target.classList.contains('drop-after');
      list.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      const blankSpaceCleared = list.querySelectorAll('.drop-before, .drop-after').length === 0;
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer,
        clientY: target.getBoundingClientRect().top + 1 }));
      list.dispatchEvent(new DragEvent('dragleave', { bubbles: true, dataTransfer: transfer }));
      const remaining = list.querySelectorAll('.drop-before, .drop-after').length;
      source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: transfer }));
      return [marked, blankSpaceCleared, remaining];
    }, pages[0].id);
    assert.deepEqual(leaveMarker, [true, true, 0], 'blank list space and leaving the list clear a real page marker');
    const markerCenters = await page.locator('.page-tab-row').evaluateAll((rows) => {
      const [previous, next] = rows;
      previous.classList.add('drop-after');
      next.classList.add('drop-before');
      const after = getComputedStyle(previous, '::after');
      const before = getComputedStyle(next, '::before');
      const centers = {
        after: previous.getBoundingClientRect().bottom - parseFloat(after.bottom) - parseFloat(after.height) / 2,
        before: next.getBoundingClientRect().top + parseFloat(before.top) + parseFloat(before.height) / 2,
      };
      previous.classList.remove('drop-after');
      next.classList.remove('drop-before');
      return centers;
    });
    assert.ok(Math.abs(markerCenters.after - markerCenters.before) < 0.1, JSON.stringify(markerCenters));
    const handle = page.locator('.page-tab-row[draggable="true"]').first();
    const third = page.locator('.page-tab-title', { hasText: 'Drei' });
    await dragToPageTitle(handle, third, 'before');
    await page.waitForFunction(() => [...document.querySelectorAll('.page-tab-row')].map((row) => row.querySelector('.page-tab-title')?.textContent).join(',') === 'Zwei,Eins,Drei');
    assert.deepEqual(await visiblePageIds(page), [pages[1].id, pages[0].id, pages[2].id]);

    const firstPage = page.locator(`.page-tab-row[data-page-id="${pages[0].id}"]`);
    const secondPage = page.locator(`.page-tab-row[data-page-id="${pages[1].id}"] .page-tab-title`);
    await dragToPageTitle(firstPage, secondPage, 'before');
    await page.waitForFunction(() => [...document.querySelectorAll('.page-tab-row')].map((row) => row.querySelector('.page-tab-title')?.textContent).join(',') === 'Eins,Zwei,Drei');

    await dragToPageTitle(firstPage, secondPage, 'after');
    await page.waitForFunction(() => [...document.querySelectorAll('.page-tab-row')].map((row) => row.querySelector('.page-tab-title')?.textContent).join(',') === 'Zwei,Eins,Drei');
    assert.deepEqual(await visiblePageIds(page), [pages[1].id, pages[0].id, pages[2].id]);

    await page.locator('[data-testid="page-tab"]', { hasText: 'Zwei' }).click();
    const editor = page.locator('.pages-editor .editor[contenteditable="true"]');
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Entwurf');
    await page.locator('[data-testid="page-tab"]', { hasText: 'Zwei' }).click();
    await page.keyboard.press('Space');
    await page.keyboard.press('Alt+ArrowDown');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => [...document.querySelectorAll('.page-tab-row')].map((row) => row.querySelector('.page-tab-title')?.textContent).join(',') === 'Eins,Zwei,Drei');
    await page.waitForTimeout(700);
    assert.equal(await page.locator('.page-tab-row.active').getAttribute('data-page-id'), pages[1].id);

    const saved = (await alice('GET', `/api/projects/${project.id}/pages`)).data.pages;
    assert.deepEqual(saved.map((item) => item.id), [pages[0].id, pages[1].id, pages[2].id]);
    assert.match((await alice('GET', `/api/project-pages/${pages[1].id}`)).data.content, /Entwurf/);
    await page.reload();
    await page.locator('[data-nav="inbox"]').waitFor();
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Seitenreihenfolge' }).click();
    await page.locator('.pages-shell').waitFor();
    assert.deepEqual(await visiblePageIds(page), [pages[0].id, pages[1].id, pages[2].id]);
  });
});

test('UI E2E: delayed reorder cannot replace another project pages', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const first = await seedProject(alice, 'Altes Projekt');
  const second = await seedProject(alice, 'Neues Projekt', ['Alpha', 'Beta']);
  await withPage(t, async (page) => {
    await openProject(page, srv.baseUrl, 'Altes Projekt');
    let captured;
    let release;
    const ready = new Promise((resolve) => { captured = resolve; });
    const hold = new Promise((resolve) => { release = resolve; });
    await page.route(`**/api/projects/${first.project.id}/pages/order`, async (route) => {
      const response = await route.fetch();
      captured();
      await hold;
      await route.fulfill({ response });
    });
    await page.locator('[data-testid="page-tab"]').first().focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await ready;
    await page.locator('[data-testid="project-close"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Neues Projekt' }).click();
    await page.locator('.pages-shell').waitFor();
    release();
    await page.waitForTimeout(300);
    assert.deepEqual(await visiblePageIds(page), second.pages.map((item) => item.id));
    const saved = (await alice('GET', `/api/projects/${second.project.id}/pages`)).data.pages;
    assert.deepEqual(saved.map((item) => item.id), second.pages.map((item) => item.id));
  });
});

test('UI E2E: external page refresh during native drag preserves the drop', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const { project, pages } = await seedProject(alice, 'Aktualisierte Reihenfolge');

  await withPage(t, async (page) => {
    await openProject(page, srv.baseUrl, 'Aktualisierte Reihenfolge');
    const source = page.locator(`.page-tab-row[data-page-id="${pages[0].id}"]`);
    const target = page.locator(`.page-tab-row[data-page-id="${pages[2].id}"]`);
    const sourceHandle = await source.elementHandle();
    const sourceBox = await source.boundingBox();
    await page.mouse.move(sourceBox.x + 80, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + 90, sourceBox.y + sourceBox.height / 2, { steps: 2 });
    await page.waitForFunction((id) => document.querySelector(`.page-tab-row[data-page-id="${id}"]`)?.classList.contains('dragging'), pages[0].id);

    const stateRefresh = page.waitForResponse((response) => response.request().method() === 'GET' && response.url().endsWith('/api/state'));
    await alice('PATCH', `/api/project-pages/${pages[0].id}`, { title: 'Eins nach Refresh' });
    await stateRefresh;
    await page.waitForFunction(() => document.querySelector('.pages-title')?.value === 'Eins nach Refresh');
    assert.equal(await sourceHandle.evaluate((row) => row.isConnected), true);

    const refreshedTargetBox = await target.boundingBox();
    await page.mouse.move(refreshedTargetBox.x + 90, refreshedTargetBox.y + refreshedTargetBox.height - 2, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(() => [...document.querySelectorAll('.page-tab-row')]
      .map((row) => row.querySelector('.page-tab-title')?.textContent).join(',') === 'Zwei,Drei,Eins nach Refresh', null, { timeout: 5000 });
    const saved = (await alice('GET', `/api/projects/${project.id}/pages`)).data.pages;
    assert.deepEqual(saved.map((item) => item.id), [pages[1].id, pages[2].id, pages[0].id]);
  });
});

test('UI E2E: failed project page reorder restores order and reports the error', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const { project, pages } = await seedProject(alice, 'Reihenfolgefehler', ['Vorher', 'Nachher']);

  await withPage(t, async (page) => {
    await openProject(page, srv.baseUrl, 'Reihenfolgefehler');
    await page.route(`**/api/projects/${project.id}/pages/order`, (route) => route.fulfill({
      status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'VALIDATION_ERROR', error: 'Fehler' }),
    }));
    await page.locator('[data-testid="page-tab"]').first().click();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.pages-order-announcement')?.textContent.startsWith('Seite ausgewählt.'));
    await page.keyboard.press('ArrowDown');
    assert.deepEqual(await visiblePageIds(page), [pages[1].id, pages[0].id]);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.pages-order-announcement')?.textContent === 'Seitenreihenfolge konnte nicht gespeichert werden');
    assert.deepEqual(await visiblePageIds(page), [pages[0].id, pages[1].id]);
    assert.equal(await page.locator('.page-tab-row.active').getAttribute('data-page-id'), pages[0].id);
  }, { allowStatuses: [409] });
});

test('UI E2E: a newer shared page order matching the old baseline is not replaced by a delayed reorder response', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const { project, pages } = await seedProject(alice, 'Gemeinsame Reihenfolge');

  await withPage(t, async (page) => {
    await openProject(page, srv.baseUrl, 'Gemeinsame Reihenfolge');
    let responseReady;
    let releaseResponse;
    const responseCaptured = new Promise((resolve) => { responseReady = resolve; });
    const holdResponse = new Promise((resolve) => { releaseResponse = resolve; });
    await page.route(`**/api/projects/${project.id}/pages/order`, async (route) => {
      const response = await route.fetch();
      responseReady();
      await holdResponse;
      await route.fulfill({ response });
    });

    const first = page.locator('.page-tab-row[draggable="true"]').first();
    const third = page.locator('.page-tab-title', { hasText: 'Drei' });
    await dragToPageTitle(first, third, 'after');
    await responseCaptured;
    assert.equal(await page.locator('[data-testid="page-add"]').isDisabled(), true);
    assert.equal(await page.locator('[data-testid="page-delete"]').first().isDisabled(), true);
    await alice('PATCH', `/api/projects/${project.id}/pages/order`, { ids: [pages[0].id, pages[1].id, pages[2].id] });
    await page.waitForTimeout(100);
    releaseResponse();

    await page.waitForFunction(() => [...document.querySelectorAll('.page-tab-row')].map((row) => row.querySelector('.page-tab-title')?.textContent).join(',') === 'Eins,Zwei,Drei');
    assert.deepEqual(await visiblePageIds(page), [pages[0].id, pages[1].id, pages[2].id]);
  });
});

test('UI E2E: remote page order cancels keyboard drag and delayed save does not steal focus', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const { project, pages } = await seedProject(alice, 'Tastaturfokus');

  await withPage(t, async (page) => {
    await openProject(page, srv.baseUrl, 'Tastaturfokus');
    await page.locator('[data-testid="page-tab"]').first().click();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.pages-order-announcement')?.textContent.startsWith('Seite ausgewählt.'));
    await page.keyboard.press('ArrowDown');
    assert.deepEqual(await visiblePageIds(page), [pages[1].id, pages[0].id, pages[2].id]);
    await alice('PATCH', `/api/project-pages/${pages[2].id}`, { title: 'Remote title update' });
    await page.locator(`.page-tab-row[data-page-id="${pages[2].id}"] .page-tab-title`).getByText('Remote title update').waitFor();
    assert.deepEqual(await visiblePageIds(page), [pages[1].id, pages[0].id, pages[2].id]);
    assert.equal(await page.locator('.pages-order-announcement').textContent(), 'Seite ausgewählt. Mit Pfeiltasten verschieben, Leertaste oder Eingabetaste speichern, Escape bricht ab.');

    await alice('PATCH', `/api/projects/${project.id}/pages/order`, { ids: [pages[2].id, pages[1].id, pages[0].id] });
    await page.waitForFunction((ids) => JSON.stringify([...document.querySelectorAll('.page-tab-row')].map((row) => row.dataset.pageId)) === JSON.stringify(ids),
      [pages[2].id, pages[1].id, pages[0].id]);
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('page-tab')), true);
    assert.deepEqual(await visiblePageIds(page), [pages[2].id, pages[1].id, pages[0].id]);

    let responseReady;
    let releaseResponse;
    const responseCaptured = new Promise((resolve) => { responseReady = resolve; });
    const holdResponse = new Promise((resolve) => { releaseResponse = resolve; });
    await page.route(`**/api/projects/${project.id}/pages/order`, async (route) => {
      const response = await route.fetch();
      responseReady();
      await holdResponse;
      await route.fulfill({ response });
    });
    await page.locator('[data-testid="page-tab"]', { hasText: 'Eins' }).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');
    await responseCaptured;
    const otherPageTab = page.locator('[data-testid="page-tab"]', { hasText: 'Zwei' });
    await otherPageTab.focus();
    releaseResponse();
    await page.waitForFunction(() => document.querySelector('.pages-order-announcement')?.textContent === 'Seitenreihenfolge gespeichert');
    assert.equal(await page.evaluate((id) => document.activeElement?.dataset.pageId === id, pages[1].id), true);
    assert.deepEqual(await visiblePageIds(page), [pages[2].id, pages[0].id, pages[1].id]);
  });
});

test('UI E2E: deleting the focused page during keyboard reorder focuses a remaining page', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const { project, pages } = await seedProject(alice, 'Entfernte Seite', ['Weg', 'Bleibt']);

  await withPage(t, async (page) => {
    await openProject(page, srv.baseUrl, 'Entfernte Seite');
    await page.locator('[data-testid="page-tab"]').first().click();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await alice('DELETE', `/api/project-pages/${pages[0].id}`);
    await page.waitForFunction(() => document.querySelectorAll('.page-tab-row').length === 1);
    assert.equal(await page.evaluate((id) => document.activeElement?.dataset.pageId === id, pages[1].id), true);
    assert.equal(await page.locator('.page-tab-row.active').getAttribute('data-page-id'), pages[1].id);
  });
});
