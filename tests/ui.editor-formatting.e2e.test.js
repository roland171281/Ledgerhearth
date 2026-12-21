'use strict';

/**
 * rich editor browser E2E (part 2/5).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  setRangeByOffsets, selectText, clickInText, EDITOR, PNG_BASE64,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
} = require('./helpers/e2e-ui');

test('editor: clear formatting is precise for partial, styled and cross-block selections', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const note = '<p>Ein <b>fetter Text</b> mit <span style="font-size:11px;color:#166534">kleinerem Text</span> und <code>Code</code> sowie <a href="https://example.com">Link</a>.</p><p>Zweiter Absatz mit <strong>Bold</strong>.</p>';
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

    // Demo paste via More menu.
    await page.locator('#editor-wrap .tb-btn[data-menu="more"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="pasteDemo"]').click();
    await page.locator('#editor-wrap .paste-bar').waitFor();
    assert.match(await editor.innerText(), /Elafonisi-Strand/);
    await page.mouse.click(20, 780);
    assert.equal(await page.locator('#editor-wrap .paste-bar').isVisible(), false);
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
    assert.equal(await bar.locator('[data-table-action]').count(), 6);
    assert.deepEqual(
      await bar.locator('[data-table-action]').evaluateAll((els) => els.map((el) => el.dataset.tableAction)),
      ['row-add', 'col-add', 'row-del', 'col-del', 'bg-menu', 'table-del'],
      'Table bar must expose editing + background actions, without alignment arrows',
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
    await dispatchPaste(page, { text: '| A | B |\n| :--- | ---: |\n| 1 | 2 |\n\n: Aus Text' });
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor table').length === 2);
    const tables = pasteEditor.locator('table');
    assert.equal(await tables.nth(1).locator('caption').innerText(), 'Aus Text');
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
    assert.match(savedPaste.note, /Aus Text/);
  });
});
