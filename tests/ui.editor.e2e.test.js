'use strict';

/**
 * rich editor browser E2E (part 1/5).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  setRangeByOffsets, selectText, clickInText, EDITOR, PNG_BASE64,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
} = require('./helpers/e2e-ui');

test('editor: toolbar menus expose all block and insert commands', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Menus', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Menus');
    await editor.click();
    assert.equal(await page.locator('#editor-wrap [data-menu="more"]').count(), 0);

    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();
    const textItems = await page.locator('#editor-wrap .editor-menu .mi-label').allTextContents();
    assert.deepEqual(textItems, ['Absatz', 'Überschrift 1', 'Überschrift 2', 'Überschrift 3']);
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-ico').allTextContents(), ['¶', 'H1', 'H2', 'H3']);
    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();

    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-label').allTextContents(), ['Aufzählung', 'Nummerierte Liste', 'Checkliste']);
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-ico').allTextContents(), ['•', '1.', '☑']);
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();

    await page.locator('#editor-wrap .tb-btn[data-menu="codeblock"]').click();
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-label').allTextContents(), ['Code-Block', 'Zitat', 'Hinweis', 'Warnung', 'Entscheidung']);
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-ico').allTextContents(), ['</>', '„', 'i', '!', '◈']);
    await page.locator('#editor-wrap .tb-btn[data-menu="codeblock"]').click();

    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-label').allTextContents(), ['Interner Link', 'Externer Link', 'Bild einfügen', 'Tabelle', 'Formel', 'Formelblock', 'Trennlinie', 'Screenshot']);
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-ico').allTextContents(), ['↪', '↗', '▣', '▦', '∑', '∑', '―', '◉']);
    await page.locator('#editor-wrap .toolbar').click({ position: { x: 1, y: 1 } });
    assert.equal(await page.locator('#editor-wrap .editor-menu').isVisible(), false);
  });
});

test('editor: block conversions preserve content and caret position', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Blocks', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Blocks');
    await editor.click();
    await page.keyboard.type('Titel');
    for (const [cmd, tag] of [['h1', 'H1'], ['h2', 'H2'], ['h3', 'H3'], ['quote', 'BLOCKQUOTE'], ['code', 'PRE'], ['p', 'P']]) {
      await page.locator('#editor-wrap .tb-btn[data-menu="' + (cmd === 'quote' || cmd === 'code' ? 'codeblock' : 'text') + '"]').click();
      await page.locator('#editor-wrap .editor-menu [data-cmd="' + cmd + '"]').click();
      await page.waitForFunction(({ tag }) => {
        const root = document.querySelector('#editor-wrap .editor');
        return root && [...root.children].some((el) => el.tagName === tag && el.textContent.includes('Titel'));
      }, { tag });
      assert.match(await editor.innerText(), /Titel/);
    }

    // Toggle heading off and keep typing at the right position.
    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="h2"]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor h2')?.textContent === 'Titel');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Neuer Absatz');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      const h2 = root?.querySelector('h2');
      return h2?.textContent === 'Titel' && /Neuer Absatz/.test(root.textContent);
    });
    assert.match(await editor.innerHTML(), /<h2[^>]*>Titel<\/h2>/);
    assert.equal(await editor.locator('h2').count(), 1);
    assert.equal(await editor.locator('p').count(), 1);

    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'Blocks');
    assert.match(saved.note, /<h2[^>]*>Titel<\/h2>/);
    assert.match(saved.note, /Neuer Absatz/);
  });
});

test('editor: code block language picker sets, persists, clears and undoes', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const note = '<p>Intro</p><pre><code class="language-python">print("hi")</code></pre>';
  await alice('POST', '/api/tasks', { title: 'CodeLang', list: 'inbox', note });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    let editor = await openTask(page, 'CodeLang');
    await clickInText(page, EDITOR, 'print');
    const bar = page.locator('#editor-wrap .code-bar');
    const btn = bar.locator('.code-lang-btn');
    const menu = bar.locator('.code-lang-menu');
    await bar.waitFor();
    assert.equal(await bar.locator('.code-lang-value').textContent(), 'Python');
    const barBox = await page.evaluate(() => {
      const b = document.querySelector('#editor-wrap .code-bar').getBoundingClientRect();
      const t = document.querySelector('#editor-wrap .toolbar').getBoundingClientRect();
      return { barTop: b.top, barBottom: b.bottom, toolbarBottom: t.bottom };
    });
    assert.ok(barBox.barTop >= barBox.toolbarBottom, 'Sprachleiste darf die Toolbar nicht überlagern');

    // Open as a fixed menu, mark the current value, close again with Escape.
    await btn.click();
    await menu.waitFor();
    assert.equal(await menu.locator('.code-lang-opt.active').getAttribute('data-code-lang'), 'python');
    assert.ok(await menu.locator('.code-lang-opt').count() >= 20, 'Sprachliste muss die gängigen Sprachen enthalten');
    await page.keyboard.press('Escape');
    assert.equal(await menu.isVisible(), false);
    assert.equal(await bar.isVisible(), true);

    // Choose a language: the class moves onto <code> and is stored.
    await btn.click();
    await menu.locator('[data-code-lang="javascript"]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre code')?.className === 'language-javascript');
    assert.equal(await bar.locator('.code-lang-value').textContent(), 'JavaScript');
    const classes = await editor.evaluate((root) => ({
      pre: root.querySelector('pre')?.getAttribute('class') || '',
      code: root.querySelector('pre code')?.getAttribute('class') || '',
    }));
    assert.equal(classes.code, 'language-javascript');
    assert.equal(classes.pre, '');

    // History: undo/redo restores the previous language.
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre code')?.className === 'language-python');
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre code')?.className === 'language-javascript');

    await closeTask(page);
    await page.waitForTimeout(250);
    let saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'CodeLang');
    assert.match(saved.note, /<code class="language-javascript">print\("hi"\)<\/code>/);

    // Re-open: the picker reflects the stored language; clearing removes the class.
    editor = await openTask(page, 'CodeLang');
    await clickInText(page, EDITOR, 'print');
    await bar.waitFor();
    assert.equal(await bar.locator('.code-lang-value').textContent(), 'JavaScript');
    await btn.click();
    await menu.waitFor();
    await menu.locator('[data-code-lang=""]').click();
    await page.waitForFunction(() => !/language-/.test(document.querySelector('#editor-wrap .editor pre code')?.className || ''));
    assert.equal(await bar.locator('.code-lang-value').textContent(), 'Klartext');

    await closeTask(page);
    await page.waitForTimeout(250);
    saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'CodeLang');
    assert.doesNotMatch(saved.note, /language-/);
    assert.match(saved.note, /<code>print\("hi"\)<\/code>/);
  });
});

test('editor: divider insertion keeps text, handles empty lines and undo', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Divider', list: 'inbox', note: '<p>Oben</p><p>Unten</p>' });
  await alice('POST', '/api/tasks', { title: 'DividerEmpty', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Divider');
    // Caret inside the line splits it: text before, divider, text after.
    await selectText(page, EDITOR, 'Oben', 2, 2);
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="hr"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 1);
    assert.equal(await editor.locator('p').count(), 3);
    assert.equal(await editor.locator('p').nth(0).innerText(), 'Ob');
    assert.equal(await editor.locator('p').nth(1).innerText(), 'en');
    assert.equal(await editor.locator('p').nth(2).innerText(), 'Unten');
    assert.equal(await editor.locator('hr').count(), 1);

    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 0);
    assert.equal(await editor.locator('p').count(), 2);
    assert.equal(await editor.locator('p').first().innerText(), 'Oben');

    // Empty line: divider replaces the empty paragraph with hr + one fresh paragraph.
    await closeTask(page);
    const emptyEditor = await openTask(page, 'DividerEmpty');
    await emptyEditor.click();
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="hr"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 1);
    assert.equal(await emptyEditor.locator('hr').count(), 1);
    assert.equal(await emptyEditor.locator('p').count(), 1);
    assert.equal((await emptyEditor.locator('p').innerText()).trim(), '');
  });
});

test('editor: list conversion keeps caret and toggles back to paragraphs', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'ListToggle', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'ListToggle');
    await editor.click();
    await page.keyboard.type('Erster Punkt');
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="ul"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul > li').length === 1);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Zweiter Punkt');
    await page.waitForFunction(() => {
      const lis = [...document.querySelectorAll('#editor-wrap .editor ul > li')];
      return lis.length === 2 && lis[0].textContent === 'Erster Punkt' && lis[1].textContent === 'Zweiter Punkt';
    });

    // Toolbar toggle turns the list back into paragraphs.
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="ul"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul').length === 0);
    assert.equal(await editor.locator('> p').count(), 2);
    assert.doesNotMatch(await editor.innerHTML(), /<p>\s*<ul/);
    assert.match(await editor.innerText(), /Erster Punkt/);
    assert.match(await editor.innerText(), /Zweiter Punkt/);

    // Ordered list and checklist conversions apply to the current block and do
    // not leave invalid nesting (p > ul / p > ol).
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="ol"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ol > li').length === 1);
    assert.match(await editor.innerHTML(), /<ol[^>]*><li[^>]*>Zweiter Punkt<\/li><\/ol>/);
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="check"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul.checklist > li').length === 1);
    assert.doesNotMatch(await editor.innerHTML(), /<p>\s*<(ul|ol)/);
  });
});

test('editor: list keyboard navigation, exits and nested-list promotion', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'ListKeys',
    list: 'inbox',
    note: '<ul><li>Eins<ul><li>Unter</li></ul></li><li>Zwei</li><li>Drei</li></ul>',
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'ListKeys');

    // Indent and outdent a normal item.
    await clickInText(page, EDITOR, 'Zwei');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor ul ul li')].some((li) => li.textContent === 'Zwei'));
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => ![...document.querySelectorAll('#editor-wrap .editor > ul > li > ul > li')].some((li) => li.textContent === 'Zwei'));

    // Shift+Tab on a parent converts it to a paragraph and promotes its nested list.
    await clickInText(page, EDITOR, 'Eins');
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return !!root && [...root.children].some((el) => el.tagName === 'P' && el.textContent === 'Eins') &&
        !root.querySelector('p ul, p ol');
    });
    assert.equal(await editor.locator('> p').count(), 1);
    assert.equal(await editor.locator('p:empty').count(), 0);

    // Enter on an empty item exits the list; Escape/Backspace at start converts too.
    await page.evaluate(() => {
      document.querySelector('#editor-wrap .editor').innerHTML = '<ul><li>A</li><li>B</li><li>C</li></ul>';
      const ed = document.querySelector('#editor-wrap .editor');
      ed.focus();
      const r = document.createRange();
      r.selectNodeContents(ed.querySelectorAll('li')[1]);
      r.collapse(false);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor li')].some((li) => !li.textContent.trim()));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root && root.querySelectorAll('ul').length === 2 &&
        root.querySelectorAll('ul > li').length === 3 &&
        [...root.querySelectorAll('p')].some((p) => !p.textContent.trim());
    });

    await page.evaluate(() => {
      document.querySelector('#editor-wrap .editor').innerHTML = '<ul><li>A</li><li>B</li><li>C</li></ul>';
    });
    await clickInText(page, EDITOR, 'B');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root && root.querySelectorAll('ul > li').length === 2 &&
        [...root.querySelectorAll('p')].some((p) => p.textContent === 'B');
    });
    assert.doesNotMatch(await editor.innerText(), /AB/);

    // Code block Tab / Shift+Tab.
    await page.evaluate(() => {
      document.querySelector('#editor-wrap .editor').innerHTML = '<pre>line\n  indented</pre>';
    });
    await clickInText(page, EDITOR, 'indented');
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => /line\nindented/.test(document.querySelector('#editor-wrap .editor pre')?.textContent || ''));
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => /line\n  indented/.test(document.querySelector('#editor-wrap .editor pre')?.textContent || ''));
  });
});
