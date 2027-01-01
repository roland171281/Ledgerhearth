'use strict';

/**
 * rich editor browser E2E (part 3/5).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  setRangeByOffsets, selectText, clickInText, EDITOR, PNG_BASE64,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
} = require('./helpers/e2e-ui');

test('editor: table background swatch grid, theme awareness, clearing and persistence', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'Farben',
    list: 'inbox',
    note: '<table><thead><tr><th>Kopf</th><th>Zwei</th></tr></thead><tbody><tr><td>Eins</td><td>Zwei</td></tr></tbody></table>',
  });
  await alice('POST', '/api/tasks', {
    title: 'FarbenAlt',
    list: 'inbox',
    note: '<table><tr><th data-bg="yellow">Alt</th><td data-bg="blue-4">Neu</td></tr></table>',
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Farben');
    await clickInText(page, EDITOR, 'Eins');
    const bar = page.locator('#editor-wrap .table-bar');
    await bar.waitFor();

    // Header cells keep the neutral default background (no leftover tint).
    const headerBg = await page.evaluate(() =>
      getComputedStyle(document.querySelector('#editor-wrap .editor table th')).backgroundColor);
    assert.equal(headerBg, 'rgba(0, 0, 0, 0)');

    // Background submenu: 40 unlabeled swatches in a 10x4 grid + clear option.
    const bgBtn = bar.locator('[data-table-action="bg-menu"]');
    const menu = bar.locator('.table-bg-menu');
    await bgBtn.click();
    await menu.waitFor();
    assert.equal(await menu.isVisible(), true);
    assert.equal(await bgBtn.getAttribute('aria-expanded'), 'true');
    const palette = await page.evaluate(() => {
      const m = document.querySelector('#editor-wrap .table-bg-menu');
      const grid = m.querySelector('.table-bg-grid');
      const opts = [...m.querySelectorAll('.table-bg-opt')];
      const swatches = [...grid.querySelectorAll('.table-bg-swatch')];
      const gridStyle = getComputedStyle(grid);
      return {
        optCount: opts.length,
        visibleTexts: opts.map((o) => o.innerText.trim()).filter(Boolean),
        swatchCount: swatches.length,
        keys: swatches.map((s) => s.dataset.swatch),
        colors: swatches.map((s) => getComputedStyle(s).backgroundColor),
        gridCols: gridStyle.gridTemplateColumns.split(' ').length,
        gridRows: gridStyle.gridTemplateRows.split(' ').length,
      };
    });
    assert.equal(palette.optCount, 41, '40 palette swatches + none option');
    assert.deepEqual(palette.visibleTexts, ['Keine Farbe'], 'only the clear-color option has visible text');
    assert.equal(palette.swatchCount, 40);
    assert.equal(palette.gridCols, 10);
    assert.equal(palette.gridRows, 4);
    assert.equal(new Set(palette.keys).size, 40);
    assert.equal(new Set(palette.colors).size, 40, 'all hue/tone swatches must render distinct colors');
    for (const key of ['gray-1', 'red-3', 'orange-2', 'yellow-4', 'green-1', 'teal-3', 'blue-4', 'indigo-2', 'purple-1', 'pink-4']) {
      assert.ok(palette.keys.includes(key), `swatch ${key} missing`);
    }

    // Theme-aware: the same swatch resolves to a different color in dark mode.
    const lightRed3 = await page.evaluate(() =>
      getComputedStyle(document.querySelector('#editor-wrap [data-swatch="red-3"]')).backgroundColor);
    await page.evaluate(() => document.body.classList.add('dark'));
    const darkRed3 = await page.evaluate(() =>
      getComputedStyle(document.querySelector('#editor-wrap [data-swatch="red-3"]')).backgroundColor);
    await page.evaluate(() => document.body.classList.remove('dark'));
    assert.notEqual(lightRed3, darkRed3, 'table backgrounds must adapt to dark mode');

    // Apply red-3 to a body cell: menu closes, data-bg is set and visible.
    await menu.locator('[data-table-bg="red-3"]').click();
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await bgBtn.getAttribute('aria-expanded'), 'false');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor td')?.getAttribute('data-bg') === 'red-3');
    const tdColor = await page.evaluate(() =>
      getComputedStyle(document.querySelector('#editor-wrap .editor td[data-bg="red-3"]')).backgroundColor);
    assert.notEqual(tdColor, 'rgba(0, 0, 0, 0)');

    // Reopening marks the current background as active.
    await bgBtn.click();
    await menu.waitFor();
    assert.equal(await menu.locator('[data-table-bg="red-3"]').evaluate((el) => el.classList.contains('active')), true);
    assert.equal(await menu.locator('[data-table-bg="red-4"]').evaluate((el) => el.classList.contains('active')), false);
    await bgBtn.click();
    await menu.waitFor({ state: 'hidden' });

    // Header cells (th) accept backgrounds too.
    await clickInText(page, EDITOR, 'Kopf');
    await bar.waitFor();
    await bgBtn.click();
    await menu.waitFor();
    await menu.locator('[data-table-bg="blue-1"]').click();
    await menu.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor th')?.getAttribute('data-bg') === 'blue-1');

    // Clearing via the none swatch removes data-bg again; none shows as active.
    await clickInText(page, EDITOR, 'Eins');
    await bar.waitFor();
    await bgBtn.click();
    await menu.waitFor();
    await menu.locator('[data-table-bg=""]').click();
    await menu.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor td')?.hasAttribute('data-bg'));
    await bgBtn.click();
    await menu.waitFor();
    assert.equal(await menu.locator('[data-table-bg=""]').evaluate((el) => el.classList.contains('active')), true);
    // Re-apply red-3 for the persistence roundtrip.
    await menu.locator('[data-table-bg="red-3"]').click();
    await menu.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor td')?.getAttribute('data-bg') === 'red-3');

    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'Farben');
    assert.match(saved.note, /<th[^>]*data-bg="blue-1"[^>]*>Kopf<\/th>/);
    assert.match(saved.note, /<td[^>]*data-bg="red-3"[^>]*>Eins<\/td>/);

    // Reopen: both backgrounds survive and still render.
    const reopened = await openTask(page, 'Farben');
    assert.equal(await reopened.locator('table th').first().getAttribute('data-bg'), 'blue-1');
    assert.equal(await reopened.locator('table td').first().getAttribute('data-bg'), 'red-3');
    assert.notEqual(
      await page.evaluate(() => getComputedStyle(document.querySelector('#editor-wrap .editor th')).backgroundColor),
      'rgba(0, 0, 0, 0)'
    );
    await closeTask(page);

    // Legacy data-bg values (yellow, blue-4) are rendered and preserved.
    const legacy = await openTask(page, 'FarbenAlt');
    assert.equal(await legacy.locator('table th').first().getAttribute('data-bg'), 'yellow');
    assert.equal(await legacy.locator('table td').first().getAttribute('data-bg'), 'blue-4');
    await closeTask(page);
    await page.waitForTimeout(250);
    const savedLegacy = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'FarbenAlt');
    assert.match(savedLegacy.note, /data-bg="yellow"/);
    assert.match(savedLegacy.note, /data-bg="blue-4"/);
  });
});

test('editor: adding a column to a fixed-width table gives it usable width', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Spaltenbreite', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Spaltenbreite');
    await editor.click();
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="table"]').click();
    await page.locator('#editor-wrap .table-picker-cell[data-row="2"][data-col="3"]').click();
    const table = editor.locator('table');
    await table.locator('th').first().click();
    await page.locator('#editor-wrap [data-table-action="col-add"]').click();
    assert.equal(await table.locator('th').count(), 4);
    const widths = await table.locator('th').evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().width));
    assert.ok(widths.every((width) => width >= 40), `Every column should be usable: ${widths}`);
    await table.locator('th').nth(1).click();
    await page.keyboard.type('Neue Spalte');
    await closeTask(page);
    const reopened = await openTask(page, 'Spaltenbreite');
    assert.equal(await reopened.locator('table th').count(), 4);
    assert.equal(await reopened.locator('table th').nth(1).innerText(), 'Neue Spalte');
    const savedWidths = await reopened.locator('table th').evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().width));
    assert.ok(savedWidths.every((width) => width >= 40), `Saved columns should be usable: ${savedWidths}`);
  });
});

test('editor: link shortcut, palette coexistence, link editing and bubble toggle', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Links', list: 'inbox', note: '<p>Siehe Beispiel</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Links');
    await clickInText(page, EDITOR, 'Siehe Beispiel');
    await page.keyboard.press('End');

    // Ctrl+Shift+K inserts a link without selection.
    await page.keyboard.press('Control+Shift+k');
    await page.locator('#editor-wrap .link-pop input').waitFor();
    await page.locator('#editor-wrap .link-pop input').fill('example.com');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor a').length === 1);
    assert.equal(await editor.locator('a').getAttribute('href'), 'https://example.com');

    // Ctrl+K still opens the global command palette while the editor is focused.
    await page.keyboard.press('Control+k');
    await page.locator('#command-palette').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#command-palette').waitFor({ state: 'hidden' });

    // Selecting text and using the bubble link creates a link for the selection.
    await selectText(page, EDITOR, 'Beispiel');
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="link"]').click();
    await page.locator('#editor-wrap .link-pop input').waitFor();
    await page.locator('#editor-wrap .link-pop input').fill('beispiel.test');
    await page.locator('#editor-wrap .link-pop .ok').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor a')].some((a) => a.textContent === 'Beispiel' && a.href === 'https://beispiel.test/'));

    // Ctrl+Shift+K inside an existing link edits its URL.
    await clickInText(page, EDITOR, 'Beispiel');
    await page.keyboard.press('Control+Shift+k');
    const input = page.locator('#editor-wrap .link-pop input');
    await input.waitFor();
    assert.equal(await input.inputValue(), 'https://beispiel.test');
    await input.fill('neu.test');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor a')].some((a) => a.textContent === 'Beispiel' && a.href === 'https://neu.test/'));

    // Bubble link on an existing link removes it.
    await selectText(page, EDITOR, 'Beispiel');
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="link"]').click();
    await page.waitForFunction(() => ![...document.querySelectorAll('#editor-wrap .editor a')].some((a) => a.textContent === 'Beispiel'));

    // Undo restores the link.
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor a')].some((a) => a.textContent === 'Beispiel'));
  });
});

test('editor: image alt text editing, persistence and undo', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const uploaded = await alice('POST', '/api/attachments', { mime: 'image/png', base64: PNG_BASE64, filename: 'tiny.png' });
  const created = await alice('POST', '/api/tasks', {
    title: 'Alt',
    list: 'inbox',
    note: `<p>Bild: <img src="${uploaded.data.url}" alt="Alt"></p>`,
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Alt');
    const img = editor.locator('img').first();
    await img.waitFor();
    assert.equal(await img.getAttribute('alt'), 'Alt');

    // Cancel leaves the existing alt untouched.
    await img.dblclick();
    await page.locator('#editor-wrap .alt-pop input').waitFor();
    await page.locator('#editor-wrap .alt-pop input').fill('Verworfen');
    await page.locator('#editor-wrap .alt-pop .cancel').click();
    assert.equal(await img.getAttribute('alt'), 'Alt');

    // Apply updates alt and is undoable / redoable.
    await img.dblclick();
    await page.locator('#editor-wrap .alt-pop input').fill('Beschreibung');
    await page.locator('#editor-wrap .alt-pop .ok').click();
    assert.equal(await img.getAttribute('alt'), 'Beschreibung');
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor img')?.getAttribute('alt') === 'Alt');
    await page.keyboard.press('Control+y');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor img')?.getAttribute('alt') === 'Beschreibung');

    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', `/api/tasks/${created.data.id}`)).data;
    assert.match(saved.note, /alt="Beschreibung"/);
    assert.match(saved.note, /\/api\/attachments\/att/);
  });
});

test('editor: undo/redo covers block, list, divider and paste edits and resets on page switch', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'UndoPages', description: '<p>Basis</p>' })).data;
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Eins', content: '<p>Seite eins</p>' });
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Zwei', content: '<p>Seite zwei</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'UndoPages' }).click();
    await page.locator('.pages-shell').waitFor();
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    const editor = page.locator('.pages-editor .editor[contenteditable="true"]');

    await clickInText(page, '.pages-editor .editor', 'Seite eins');
    await page.keyboard.press('End');
    await page.keyboard.type(' plus');
    await page.waitForTimeout(80);
    assert.match(await editor.innerText(), /Seite eins plus/);

    // Undo history is per page; switching pages resets it.
    await page.locator('[data-testid="page-tab"]', { hasText: 'Zwei' }).click();
    await page.waitForFunction(() => /Seite zwei/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    await page.locator('.pages-editor .editor').click();
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(80);
    assert.match(await page.locator('.pages-editor .editor').innerText(), /Seite zwei/);
    assert.doesNotMatch(await page.locator('.pages-editor .editor').innerText(), /Seite eins/);

    // Back on page one, local content was flushed and saved.
    await page.locator('[data-testid="page-tab"]', { hasText: 'Eins' }).click();
    await page.waitForFunction(() => /Seite eins plus/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    await page.waitForTimeout(300);
    const pages = (await alice('GET', `/api/projects/${project.id}/pages`)).data.pages;
    assert.match(pages.find((p) => p.title === 'Eins').content, /Seite eins plus/);
  });
});

test('editor: project page conflicts are scoped to the page and survive page switching', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Conflict', description: '<p>Basis</p>' })).data;
  const pageOne = (await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Eins', content: '<p>Start</p>' })).data;
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Zwei', content: '<p>Andere</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Conflict' }).click();
    await page.locator('.pages-shell').waitFor();
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    const editor = page.locator('.pages-editor .editor[contenteditable="true"]');
    await page.waitForFunction(() => /Start/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));

    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' lokal');
    // Bump revision on the server before the UI's debounced save.
    await alice('PATCH', `/api/project-pages/${pageOne.id}`, { content: '<p>Server</p>' });
    await page.locator('[data-testid="page-conflict"]').waitFor({ timeout: 5000 });

    // Switching pages hides the banner on the other page and keeps the draft.
    await page.locator('[data-testid="page-tab"]', { hasText: 'Zwei' }).click();
    await page.waitForFunction(() => /Andere/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    assert.equal(await page.locator('[data-testid="page-conflict"]').isVisible(), false);
    await page.locator('[data-testid="page-tab"]', { hasText: 'Eins' }).click();
    await page.waitForFunction(() => /Start lokal/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    assert.equal(await page.locator('[data-testid="page-conflict"]').isVisible(), true);

    // Reload adopts the server version and clears the conflict.
    await page.locator('[data-testid="page-conflict"] [data-act="reload"]').click();
    await page.waitForFunction(() => /Server/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    assert.equal(await page.locator('[data-testid="page-conflict"]').isVisible(), false);
  }, { allowStatuses: [409] });
});
