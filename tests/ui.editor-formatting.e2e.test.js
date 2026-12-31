'use strict';

/**
 * rich editor browser E2E (part 2/5).
 */
const test = require('node:test');
const tableFixture = require('./fixtures/markdown-table-contract');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  setRangeByOffsets, selectText, clickInText, EDITOR, PNG_BASE64,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
} = require('./helpers/e2e-ui');

test('editor: clear formatting is precise for partial, styled and cross-block selections', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const note = '<p data-align="center" data-indent="2" style="font-size:18px">Ein <b>fetter Text</b> mit <span style="font-size:11px;color:#166534">kleinerem Text</span> und <code>Code</code> sowie <a href="https://example.com">Link</a>.</p><p>Zweiter Absatz mit <strong>Bold</strong>.</p>';
  await alice('POST', '/api/tasks', { title: 'Clear', list: 'inbox', note });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Clear');

    const clearSelection = async () => {
      await page.locator('#editor-wrap .editor-bubble').waitFor();
      await page.locator('#editor-wrap .editor-bubble [data-cmd="clear"]').click();
    };

    // Partial selection inside bold text leaves the rest bold.
    await selectText(page, EDITOR, 'fetter Text', 0, 6);
    await clearSelection();
    assert.match(await editor.innerHTML(), /Ein fetter<b> Text<\/b>/);
    assert.equal(await editor.locator('> p').first().getAttribute('data-align'), null);
    assert.equal(await editor.locator('> p').first().getAttribute('data-indent'), null);
    assert.equal(await editor.locator('> p').first().getAttribute('style'), null);

    // Partial selection inside a styled span/link/code splits wrappers.
    await selectText(page, EDITOR, 'kleinerem Text', 0, 9);
    await clearSelection();
    assert.match(await editor.innerHTML(), /kleinerem<span style="[^"]*"> Text<\/span>/);
    await selectText(page, EDITOR, 'Code', 0, 2);
    await clearSelection();
    assert.match(await editor.innerHTML(), /Co<code>de<\/code>/);
    await selectText(page, EDITOR, 'Link', 0, 2);
    await clearSelection();
    assert.match(await editor.innerHTML(), /Li<a href="https:\/\/example\.com"[^>]*>nk<\/a>/);

    // Cross-block selection preserves paragraph structure and untouched formatting.
    const bounds = await page.evaluate(({ rootSel }) => {
      const root = document.querySelector(rootSel);
      const text = root.textContent;
      const start = text.indexOf('fetter Text');
      const end = text.indexOf('Zweiter Absatz') + 'Zweiter'.length;
      return { start, end };
    }, { rootSel: EDITOR });
    await setRangeByOffsets(page, EDITOR, bounds.start, bounds.end);
    await clearSelection();
    const html = await editor.innerHTML();
    assert.equal(await editor.locator('> p').count(), 2);
    assert.doesNotMatch(html, /<p>\s*<p/);
    assert.match(html, /Zweiter Absatz mit <strong>Bold<\/strong>/);

    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => /<strong>Bold<\/strong>/.test(document.querySelector('#editor-wrap .editor')?.innerHTML || ''));
  });
});

test('editor: block alignment centers and right-aligns images', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const image = await alice('POST', '/api/attachments', {
    mime: 'image/png', base64: PNG_BASE64, filename: 'aligned.png',
  });
  await alice('POST', '/api/tasks', {
    title: 'Bildausrichtung', list: 'inbox',
    note: `<p data-align="center"><img src="${image.data.url}" width="120" height="60"></p>` +
      `<p data-align="right"><img src="${image.data.url}" width="120" height="60"></p>`,
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Bildausrichtung');
    const positions = await editor.locator('img').evaluateAll((images) => images.map((image) => {
      const box = image.getBoundingClientRect();
      const parent = image.parentElement.getBoundingClientRect();
      return { center: (box.left + box.right) / 2, parentCenter: (parent.left + parent.right) / 2,
        right: box.right, parentRight: parent.right };
    }));
    assert.ok(Math.abs(positions[0].center - positions[0].parentCenter) <= 1, 'centered image aligns to its paragraph');
    assert.ok(Math.abs(positions[1].right - positions[1].parentRight) <= 1, 'right-aligned image reaches its paragraph edge');
  });
});

test('editor: clearing an H1 removes its heading rule; deleting its text leaves no empty heading', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'H1 entfernen', list: 'inbox', note: '<h1>Überschrift</h1><p>Text darunter</p>',
  });
  await alice('POST', '/api/tasks', {
    title: 'H1 löschen', list: 'inbox', note: '<h1>Zu löschen</h1><p>Text darunter</p>',
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'H1 entfernen');
    await selectText(page, EDITOR, 'Überschrift');
    await page.locator('#editor-wrap .editor-bubble [data-cmd="clear"]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor h1') === null);
    assert.equal(await editor.locator('> p').first().innerText(), 'Überschrift');

    await closeTask(page);
    const secondEditor = await openTask(page, 'H1 löschen');
    await selectText(page, EDITOR, 'Zu löschen');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor h1') === null);
    assert.equal(await secondEditor.locator('h1').count(), 0);
    assert.equal(await secondEditor.locator('> p').first().evaluate((el) => getComputedStyle(el).borderBottomStyle), 'none');
  });
});

test('editor: text colors apply, clear, undo and persist', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Textfarbe', list: 'inbox', note: '<p>Farbig und neutral</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Textfarbe');
    const trigger = page.locator('#editor-wrap [data-text-color-trigger]');
    const menu = page.locator('#editor-wrap .text-color-menu[aria-label="Textfarbe"]');

    assert.equal(await page.locator('#editor-wrap .editor-toolbar [data-text-color-trigger]').count(), 0);
    await selectText(page, EDITOR, 'Farbig');
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    assert.equal(await trigger.locator('svg.ui-icon').count(), 1);
    await trigger.click();
    await menu.waitFor();
    const palette = await page.evaluate(() => {
      const grid = document.querySelector('#editor-wrap .text-color-menu[aria-label="Textfarbe"] .text-color-grid');
      const buttons = [...grid.querySelectorAll('.text-color-swatch')];
      return {
        count: buttons.length,
        columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        rows: getComputedStyle(grid).gridTemplateRows.split(' ').length,
        colors: buttons.map((button) => button.dataset.textColorChoice),
        tileColors: buttons.map((button) => getComputedStyle(button.firstElementChild).backgroundColor),
        blueTones: buttons.filter((button) => button.dataset.textColorChoice.startsWith('blue-')).map((button) => getComputedStyle(button.firstElementChild).backgroundColor),
        labels: buttons.map((button) => button.innerText.trim()),
      };
    });
    assert.equal(palette.count, 40);
    assert.equal(palette.columns, 10);
    assert.equal(palette.rows, 4);
    assert.ok(palette.colors.includes('gray-1') && palette.colors.includes('pink-4'));
    assert.deepEqual(palette.labels, Array(40).fill(''));
    assert.equal(new Set(palette.tileColors).size, 40);
    assert.equal(new Set(palette.blueTones).size, 4);
    await menu.locator('[data-text-color-choice="blue-3"]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor [data-text-color="blue-3"]')?.textContent === 'Farbig');
    assert.notEqual(
      await editor.locator('[data-text-color="blue-3"]').evaluate((element) => getComputedStyle(element).color),
      await editor.evaluate((element) => getComputedStyle(element).color),
    );
    const lightColor = await editor.locator('[data-text-color="blue-3"]').evaluate((element) => getComputedStyle(element).color);
    await page.evaluate(() => { document.body.dataset.theme = 'mitternacht'; });
    const darkColor = await editor.locator('[data-text-color="blue-3"]').evaluate((element) => getComputedStyle(element).color);
    assert.notEqual(lightColor, darkColor);
    await page.evaluate(() => { delete document.body.dataset.theme; });

    await trigger.click();
    await menu.waitFor();
    await selectText(page, EDITOR, 'neutral');
    await menu.waitFor({ state: 'hidden' });
    await selectText(page, EDITOR, 'Farbig');
    await trigger.click();
    await menu.locator('[data-text-color-choice=""]').click();
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor [data-text-color]'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor [data-text-color="blue-3"]')?.textContent === 'Farbig');
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor [data-text-color]'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor [data-text-color="blue-3"]')?.textContent === 'Farbig');

    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((task) => task.title === 'Textfarbe');
    assert.match(saved.note, /data-text-color="blue-3"/);
    const reopened = await openTask(page, 'Textfarbe');
    assert.equal(await reopened.locator('[data-text-color="blue-3"]').textContent(), 'Farbig');
  });
});

test('editor: toggle superscript and subscript; color and clear text highlight', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Inline marks', list: 'inbox', note: '<p>hochgestellt tiefgestellt markieren</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Inline marks');
    const toggle = async (text, command) => {
      await selectText(page, EDITOR, text);
      await page.locator(`#editor-wrap .editor-bubble [data-cmd="${command}"]`).click();
    };
    await toggle('hochgestellt', 'superscript');
    assert.equal(await editor.locator('sup').innerText(), 'hochgestellt');
    await toggle('hochgestellt', 'superscript');
    assert.equal(await editor.locator('sup').count(), 0);
    await toggle('tiefgestellt', 'subscript');
    assert.equal(await editor.locator('sub').innerText(), 'tiefgestellt');
    await toggle('tiefgestellt', 'subscript');
    assert.equal(await editor.locator('sub').count(), 0);

    await selectText(page, EDITOR, 'markieren');
    const trigger = page.locator('#editor-wrap [data-highlight-trigger]');
    await trigger.click();
    const menu = page.locator('#editor-wrap .highlight-menu');
    await menu.locator('[data-highlight-choice="blue-3"]').click();
    assert.equal(await editor.locator('mark[data-text-highlight="blue-3"]').innerText(), 'markieren');
    await selectText(page, EDITOR, 'markieren');
    await trigger.click();
    await menu.locator('[data-highlight-choice=""]').click();
    assert.equal(await editor.locator('mark').count(), 0);
  });
});

test('editor: paste modes for HTML paste and demo paste', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Paste', list: 'inbox', note: '<p>Start </p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Paste');
    await clickInText(page, EDITOR, 'Start ');
    await page.evaluate(() => {
      const ed = document.querySelector('#editor-wrap .editor');
      const dt = new DataTransfer();
      dt.setData('text/html', '<span style="color:#166534;background-color:#fde68a">Hallo <b>Welt</b></span>');
      dt.setData('text/plain', 'Hallo Welt');
      ed.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    });
    await page.locator('#editor-wrap .paste-bar').waitFor();
    assert.match(await editor.innerText(), /Hallo Welt/);
    assert.doesNotMatch(await editor.innerHTML(), /background-color/i);
    assert.equal(await editor.locator('span[style]').count(), 1);

    await page.locator('#editor-wrap .paste-bar [data-paste="structure"]').click();
    assert.equal(await editor.locator('span[style]').count(), 0);
    assert.equal(await editor.locator('b').count(), 1);

    await page.locator('#editor-wrap .paste-bar [data-paste="text"]').click();
    assert.equal(await editor.locator('b').count(), 0);
    assert.match(await editor.innerText(), /Hallo Welt/);

    // Mode switches are separate undo steps.
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor b').length === 1);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor span[style]').length === 1);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !/Hallo Welt/.test(document.querySelector('#editor-wrap .editor')?.textContent || ''));
  });
});

test('editor: tables insert, edit via table bar, paste HTML/Markdown and persist', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Tabellen', list: 'inbox', note: '' });
  await alice('POST', '/api/tasks', { title: 'TabellenPaste', list: 'inbox', note: '<p>Start</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Tabellen');
    await editor.click();

    // Toolbar insert opens the 10x10 grid picker; hover previews and picking 3x3
    // creates a 3-column table (header + two body rows) and focuses the first cell.
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="table"]').click();
    const picker = page.locator('#editor-wrap .table-picker');
    await picker.waitFor();
    assert.equal(await picker.locator('.table-picker-cell').count(), 100);
    await picker.locator('.table-picker-cell[data-row="2"][data-col="4"]').hover();
    assert.equal(await picker.locator('.table-picker-label').innerText(), '2 × 4');
    assert.equal(await picker.locator('.table-picker-cell.on').count(), 8);
    await picker.locator('.table-picker-cell[data-row="3"][data-col="3"]').hover();
    assert.equal(await picker.locator('.table-picker-label').innerText(), '3 × 3');
    await picker.locator('.table-picker-cell[data-row="3"][data-col="3"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table thead th').length === 3);
    assert.equal(await picker.isVisible(), false);
    assert.equal(await editor.locator('table tbody tr').count(), 2);
    assert.equal(await editor.locator('table td').count(), 6);

    // Typing and Tab move within the table cells.
    await page.keyboard.type('A');
    await page.keyboard.press('Tab');
    await page.keyboard.type('B');
    await page.waitForFunction(() => {
      const ths = [...document.querySelectorAll('#editor-wrap .editor table thead th')];
      return ths[0]?.textContent === 'A' && ths[1]?.textContent === 'B';
    });
    const bar = page.locator('#editor-wrap .table-bar');
    await bar.waitFor();
    assert.equal(await bar.locator('[data-table-action]').count(), 9);
    assert.deepEqual(
      await bar.locator('[data-table-action]').evaluateAll((els) => els.map((el) => el.dataset.tableAction)),
      ['row-add', 'col-add', 'row-del', 'col-del', 'cell-align-left', 'cell-align-center', 'cell-align-right', 'bg-menu', 'table-del'],
      'Table bar must expose editing, alignment and background actions',
    );

    // Add/remove rows and columns through the contextual table bar.
    await bar.locator('[data-table-action="row-add"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table tbody tr').length === 3);
    await bar.locator('[data-table-action="col-add"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table thead th').length === 4);
    assert.equal(await editor.locator('table tr').count(), 4);
    await bar.locator('[data-table-action="row-del"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table tbody tr').length === 2);
    await bar.locator('[data-table-action="col-del"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table thead th').length === 3);
    assert.equal(await editor.locator('table thead th').first().innerText(), 'A');
    assert.equal(await editor.locator('table thead th').nth(1).innerText(), 'B');

    // Undo/redo and persistence keep the table markup.
    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'Tabellen');
    assert.match(saved.note, /<table[\s>]/);
    assert.match(saved.note, /<th[^>]*>A<\/th>/);
    assert.match(saved.note, /<th[^>]*>B<\/th>/);
    const reopened = await openTask(page, 'Tabellen');
    assert.equal(await reopened.locator('table thead th').count(), 3);
    await closeTask(page);

    // HTML paste becomes a real table block (no paste bar), keeping caption/alignment/marks.
    const pasteEditor = await openTask(page, 'TabellenPaste');
    await clickInText(page, EDITOR, 'Start');
    await dispatchPaste(page, {
      html: '<table><caption>Import</caption><thead><tr><th align="right">X</th><th>Y</th></tr></thead><tbody><tr><td>1</td><td><strong>2</strong></td></tr></tbody></table>',
      text: 'X Y 1 2',
    });
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table').length === 1);
    assert.equal(await pasteEditor.locator('table caption').innerText(), 'Import');
    assert.equal(await pasteEditor.locator('table th').first().getAttribute('data-align'), 'right');
    assert.equal(await pasteEditor.locator('table td strong').innerText(), '2');

    // Plain-text GFM pipe table paste also becomes a table block.
    await appendFreshParagraphAndFocus(page);
    await dispatchPaste(page, { text: [
      tableFixture.header, tableFixture.delimiter, tableFixture.body, tableFixture.captionLine,
    ].join('\n') });
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table').length === 2);
    const tables = pasteEditor.locator('table');
    assert.equal(await tables.nth(1).locator('caption').innerText(), tableFixture.expected.caption);
    assert.deepEqual(await tables.nth(1).locator('thead th').allTextContents(), tableFixture.expected.headers);
    assert.deepEqual(await tables.nth(1).locator('tbody td').allTextContents(), tableFixture.expected.body);
    assert.equal(await tables.nth(1).locator('th').first().getAttribute('data-align'), 'left');
    assert.equal(await tables.nth(1).locator('th').nth(1).getAttribute('data-align'), 'right');
    assert.equal(await tables.nth(1).locator('tbody td').count(), 2);

    // Delete the first table via the table bar.
    await clickInText(page, EDITOR, 'X');
    await page.locator('#editor-wrap .table-bar').waitFor();
    await page.locator('#editor-wrap .table-bar [data-table-action="table-del"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table').length === 1);
    await closeTask(page);
    await page.waitForTimeout(250);
    const savedPaste = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'TabellenPaste');
    assert.equal((savedPaste.note.match(/<table/g) || []).length, 1);
    assert.ok(savedPaste.note.includes(tableFixture.expected.caption));
    for (const cell of [...tableFixture.expected.headers, ...tableFixture.expected.body]) {
      assert.ok(savedPaste.note.includes(cell), `saved table includes ${cell}`);
    }
  });
});
