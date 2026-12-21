'use strict';

/**
 * UI browser E2E (part 4/8).
 */
const test = require('node:test');
const {
  assert, startTestServer, createCookieClient, withPage, setupAlice, loginInBrowser,
  currentIsoWeekBounds, openTask, closeTask, setRangeByOffsets, selectText, clickInText,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
  EDITOR, PNG_BASE64,
} = require('./helpers/e2e-ui');

test('UI E2E: editor toolbar menus, slash command, bubble and paste modes', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const created = await alice('POST', '/api/tasks', { title: 'Editor UX', list: 'inbox' });
  const taskId = created.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Editor UX' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await editor.click();

    // Divider works even when the editor started with a bare text line.
    await page.keyboard.type('Linie');
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="hr"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 1);
    assert.match(await editor.innerText(), /Linie/);
    await page.keyboard.type('Erster Absatz');

    // Toolbar menu converts the current block to a heading.
    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();
    await page.locator('#editor-wrap .editor-menu').waitFor();
    assert.equal(await page.locator('#editor-wrap .editor-menu .menu-item').count(), 4);
    assert.equal(await page.locator('#editor-wrap .editor-menu [data-cmd="h1"]').count(), 1);
    await page.locator('#editor-wrap .editor-menu [data-cmd="h2"]').click();
    await page.waitForFunction(() => /Erster Absatz/.test(document.querySelector('#editor-wrap .editor h2')?.textContent || ''));

    // Slash menu filters and converts the new block to a quote.
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/zit');
    await page.locator('#editor-wrap .editor-menu').waitFor();
    assert.match(await page.locator('#editor-wrap .editor-menu').innerText(), /Zitat/);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !!document.querySelector('#editor-wrap .editor blockquote'));
    assert.doesNotMatch(await page.locator('#editor-wrap .editor blockquote').innerText(), /\/zit/);

    // Rich HTML paste opens the paste bar; modes switch between rich, structure and plain text.
    await page.keyboard.type('ZitatText');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Text ');
    const sampleHtml = '<b>Kreta</b> – <i>Highlight</i>: <span style="background-color:#fde68a;color:#166534;font-family:Georgia;font-size:17px">Elafonisi-Strand</span> mit <a href="https://example.com" target="_blank" rel="noopener">Link</a> und <code>Bus 90</code>.';
    await page.evaluate((html) => {
      const ed = document.querySelector('#editor-wrap .editor');
      const dt = new DataTransfer();
      dt.setData('text/html', html);
      dt.setData('text/plain', 'Kreta – Highlight: Elafonisi-Strand mit Link und Bus 90.');
      ed.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    }, sampleHtml);
    await page.locator('#editor-wrap .paste-bar').waitFor();
    await page.waitForFunction(() => /Elafonisi-Strand/.test(document.querySelector('#editor-wrap .editor')?.textContent || ''));
    assert.equal(await page.locator('#editor-wrap .editor span[style]').count(), 1);
    assert.doesNotMatch(await page.locator('#editor-wrap .editor').innerHTML(), /background-color/i);

    await page.locator('#editor-wrap .paste-bar [data-paste="structure"]').click();
    assert.equal(await page.locator('#editor-wrap .editor span[style]').count(), 0);
    assert.equal(await page.locator('#editor-wrap .editor a').count(), 1);
    assert.equal(await page.locator('#editor-wrap .editor code').count(), 1);

    await page.locator('#editor-wrap .paste-bar [data-paste="text"]').click();
    assert.equal(await page.locator('#editor-wrap .editor a').count(), 0);
    assert.equal(await page.locator('#editor-wrap .editor code').count(), 0);
    assert.match(await page.locator('#editor-wrap .editor').textContent(), /Elafonisi-Strand/);

    // Selection bubble: bold the word, then clear its formatting via the bubble.
    const selectKreta = async () => {
      await page.evaluate(() => {
        const root = document.querySelector('#editor-wrap .editor');
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const i = node.textContent.indexOf('Kreta');
          if (i !== -1) {
            const r = document.createRange();
            r.setStart(node, i);
            r.setEnd(node, i + 5);
            const s = window.getSelection();
            s.removeAllRanges();
            s.addRange(r);
            break;
          }
        }
      });
    };
    await selectKreta();
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="bold"]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor b, #editor-wrap .editor strong')].some((el) => el.textContent.includes('Kreta')));

    await selectKreta();
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="clear"]').click();
    await page.waitForFunction(() => ![...document.querySelectorAll('#editor-wrap .editor b, #editor-wrap .editor strong')].some((el) => el.textContent.includes('Kreta')));

    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(300);
    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.match(saved.data.note || '', /Linie/);
    assert.match(saved.data.note || '', /<hr>/);
    assert.match(saved.data.note || '', /<blockquote>/);
    assert.doesNotMatch(saved.data.note || '', /\/zit/);
    assert.match(saved.data.note || '', /Elafonisi-Strand/);
  });
});

test('UI E2E: clear formatting keeps block structure and unselected inline styles', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const note = '<p>Ein <b>fetter Text</b> mit <span style="font-size:11px;color:#166534">kleinerem Text</span> und <a href="https://example.com">Link</a>.</p><p>Zweiter Absatz mit <strong>Bold</strong>.</p>';
  const created = await alice('POST', '/api/tasks', { title: 'ClearFormat', list: 'inbox', note });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'ClearFormat' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');

    const selectRange = async (startText, startOffset, endText, endOffset) => {
      await page.evaluate(({ startText, startOffset, endText, endOffset }) => {
        const root = document.querySelector('#editor-wrap .editor');
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let sn = null, en = null, n;
        while ((n = walker.nextNode())) {
          if (!sn && n.textContent.includes(startText)) sn = n;
          if (n.textContent.includes(endText)) { en = n; if (startText === endText) break; }
        }
        const r = document.createRange();
        r.setStart(sn, sn.textContent.indexOf(startText) + startOffset);
        r.setEnd(en, en.textContent.indexOf(endText) + endOffset);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
      }, { startText, startOffset, endText, endOffset });
    };

    // Partial selection inside a styled span keeps the style on the rest.
    await selectRange('kleinerem Text', 0, 'kleinerem Text', 9);
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="clear"]').click();
    await page.waitForFunction(() => {
      const html = document.querySelector('#editor-wrap .editor')?.innerHTML || '';
      return html.includes('kleinerem<span style=') || html.includes('kleinerem <span');
    });

    // Selection across two paragraphs must not nest paragraphs or add lines.
    await selectRange('fetter Text', 0, 'Zweiter Absatz', 7);
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="clear"]').click();
    const html = await editor.innerHTML();
    assert.equal(await editor.locator('p').count(), 2);
    assert.doesNotMatch(html, /<p>\s*<p/);
    assert.match(html, /<p>Ein fetter Text/);
    assert.match(html, /Zweiter Absatz mit <strong>Bold<\/strong>/);
    assert.match(html, /Dritter|Absatz/);
  });
});

test('UI E2E: editor undo/redo and screenshot insertion', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const created = await alice('POST', '/api/tasks', {
    title: 'UndoRedo',
    list: 'inbox',
    note: '<p>Ein <b>fetter</b> Text</p>',
  });
  const taskId = created.data.id;
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.evaluate((b64) => {
      let calls = 0;
      window.electronBridge = {
        launchScreenshot: async () => true,
        readClipboardImage: async () => {
          calls += 1;
          return calls === 1 ? null : { mime: 'image/png', base64: b64, filename: 'shot.png', sig: 'sig2' };
        },
      };
    }, pngBase64);
    await page.locator('.task .title', { hasText: 'UndoRedo' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await editor.click();

    // Clear formatting, undo, redo.
    await page.keyboard.press('End');
    await page.keyboard.press('Control+Space');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor b'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !!document.querySelector('#editor-wrap .editor b'));
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor b'));

    // Typing is undoable as its own step.
    await page.keyboard.type(' mehr');
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !/mehr/.test(document.querySelector('#editor-wrap .editor')?.textContent || ''));

    // Divider insertion can be undone.
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="hr"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 1);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 0);

    // Screenshot inserts a real attachment and can be undone.
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="screenshot"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor img').length === 1, null, { timeout: 5000 });
    const src = await editor.locator('img').first().getAttribute('src');
    assert.match(String(src), /^\/api\/attachments\/att/);

    // Double-click image -> alt text popover; applying is undoable.
    await editor.locator('img').first().dblclick();
    await page.locator('#editor-wrap .alt-pop input').waitFor();
    await page.locator('#editor-wrap .alt-pop input').fill('Screenshot der Ansicht');
    await page.locator('#editor-wrap .alt-pop .ok').click();
    assert.equal(await editor.locator('img').first().getAttribute('alt'), 'Screenshot der Ansicht');
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor img')?.hasAttribute('alt'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor img').length === 0);

    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(300);
    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.match(saved.data.note || '', /Ein fetter Text/);
    assert.doesNotMatch(saved.data.note || '', /<hr>/);
  });
});

test('UI E2E: P0 editor H1, list indent/exit and link shortcut', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const created = await alice('POST', '/api/tasks', {
    title: 'P0 Editor',
    list: 'inbox',
    note: '<p>Titel</p><ul><li>Eins</li><li>Zwei</li></ul>',
  });
  const taskId = created.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'P0 Editor' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');

    // H1 via Text menu.
    await editor.locator('p', { hasText: 'Titel' }).click();
    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="h1"]').click();
    await page.waitForFunction(() => /Titel/.test(document.querySelector('#editor-wrap .editor h1')?.textContent || ''));

    // Tab indents the second item under the first; Shift+Tab outdents again.
    await editor.locator('li', { hasText: 'Zwei' }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul ul li').length === 1);
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul ul li').length === 0);
    assert.equal(await editor.locator('ul > li').count(), 2);

    // Enter on an empty list item exits the list into a paragraph.
    await editor.locator('li', { hasText: 'Zwei' }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor li')].some((li) => !li.textContent.trim() && !li.querySelector('ul, ol')));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root && root.querySelectorAll('ul > li').length === 2 && root.querySelectorAll('h1, p').length >= 2;
    });

    // Ctrl+Shift+K inserts a link without a selection.
    await page.keyboard.type('Siehe ');
    await page.keyboard.press('Control+Shift+k');
    await page.locator('#editor-wrap .link-pop input').waitFor();
    await page.locator('#editor-wrap .link-pop input').fill('example.com');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor a').length === 1);
    const link = editor.locator('a').first();
    assert.equal(await link.getAttribute('href'), 'https://example.com');
    assert.equal(await link.textContent(), 'https://example.com');

    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(300);
    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.match(saved.data.note || '', /<h1[^>]*>Titel<\/h1>/);
    assert.match(saved.data.note || '', /href="https:\/\/example\.com"/);
  });
});
