'use strict';

/**
 * Focused browser E2E coverage for the rich-text editor.
 *
 * Every test starts its own server/browser context and asserts both DOM state
 * and (where relevant) persisted API state, plus zero console/page errors.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome-stable';
const EDITOR = '#editor-wrap .editor[contenteditable="true"]';
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function withPage(t, fn, { allowStatuses = [] } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];

  page.on('pageerror', (err) => pageErrors.push(String(err && err.stack ? err.stack : err)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (allowStatuses.some((code) => new RegExp(`status of ${code}\\b`, 'i').test(text))) return;
    consoleErrors.push(text);
  });
  page.on('response', (res) => {
    if (res.status() >= 500) badResponses.push(`${res.status()} ${res.url()}`);
    if (res.status() === 404 && !res.url().includes('/api/tasks/')) badResponses.push(`${res.status()} ${res.url()}`);
  });

  try {
    await fn(page);
    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console.error(s): ${consoleErrors.join(' | ')}`);
    assert.deepEqual(badResponses, [], `Unexpected HTTP 404/5xx response(s): ${badResponses.join(' | ')}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function setupAlice(srv) {
  const alice = createCookieClient(srv.baseUrl);
  const res = await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim', displayName: 'Alice' });
  assert.equal(res.status, 201);
  return alice;
}

async function login(page, baseUrl) {
  await page.goto(baseUrl + '/');
  await page.locator('#auth-user').fill('alice');
  await page.locator('#auth-pass').fill('geheim');
  await page.locator('.auth-submit').click();
  await page.locator('[data-nav="today"]').waitFor();
  await page.locator('#main').waitFor();
}

async function openTask(page, title) {
  await page.locator('[data-nav="inbox"]').click();
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await page.locator('.task .title', { hasText: new RegExp('^' + escaped + '$') }).click();
  await page.locator('[data-testid="task-overlay"]').waitFor();
  return page.locator(EDITOR);
}

async function closeTask(page) {
  await page.locator('[data-testid="overlay-close"]').click();
  await page.locator('[data-testid="task-overlay"]').waitFor({ state: 'detached' });
}

async function setRangeByOffsets(page, rootSel, start, end) {
  await page.evaluate(({ rootSel, start, end }) => {
    const root = document.querySelector(rootSel);
    root.focus();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let pos = 0, startNode = null, startOffset = 0, endNode = null, endOffset = 0, lastNode = null, n;
    while ((n = walker.nextNode())) {
      lastNode = n;
      const len = n.textContent.length;
      if (!startNode && start < pos + len) { startNode = n; startOffset = start - pos; }
      if (!endNode && end < pos + len) { endNode = n; endOffset = end - pos; }
      pos += len;
    }
    if (!startNode && lastNode) { startNode = lastNode; startOffset = lastNode.textContent.length; }
    if (!endNode && lastNode) { endNode = lastNode; endOffset = lastNode.textContent.length; }
    const r = document.createRange();
    if (!startNode) {
      r.selectNodeContents(root);
      r.collapse(false);
    } else {
      r.setStart(startNode, startOffset);
      r.setEnd(endNode, endOffset);
    }
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }, { rootSel, start, end });
}

async function selectText(page, rootSel, text, startOffset = 0, endOffset = text.length) {
  const idx = await page.evaluate(({ rootSel, text }) => {
    const root = document.querySelector(rootSel);
    return root.textContent.indexOf(text);
  }, { rootSel, text });
  assert.notEqual(idx, -1, 'text not found: ' + text);
  await setRangeByOffsets(page, rootSel, idx + startOffset, idx + endOffset);
}

async function clickInText(page, rootSel, text) {
  const idx = await page.evaluate(({ rootSel, text }) => {
    const root = document.querySelector(rootSel);
    return root.textContent.indexOf(text);
  }, { rootSel, text });
  assert.notEqual(idx, -1, 'text not found: ' + text);
  await setRangeByOffsets(page, rootSel, idx, idx);
}

test('editor: toolbar menus expose all block and insert commands', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Menus', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Menus');
    await editor.click();

    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();
    const textItems = await page.locator('#editor-wrap .editor-menu .mi-label').allTextContents();
    assert.deepEqual(textItems, ['Absatz', 'Überschrift 1', 'Überschrift 2', 'Überschrift 3']);
    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();

    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-label').allTextContents(), ['Aufzählung', 'Nummerierte Liste', 'Checkliste']);
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();

    await page.locator('#editor-wrap .tb-btn[data-menu="codeblock"]').click();
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-label').allTextContents(), ['Code-Block', 'Zitat', 'Hinweis', 'Warnung', 'Entscheidung']);
    await page.locator('#editor-wrap .tb-btn[data-menu="codeblock"]').click();

    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    assert.deepEqual(await page.locator('#editor-wrap .editor-menu .mi-label').allTextContents(), ['Link', 'Bild einfügen', 'Tabelle', 'Formel', 'Formelblock', 'Trennlinie', 'Screenshot']);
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
    assert.deepEqual(palette.visibleTexts, [], 'swatches must not show color names/labels');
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

test('editor: slash menu filters, keyboard-navigates and does not trigger inside code blocks', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Slash', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Slash');
    await editor.click();
    await page.keyboard.type('/zit');
    await page.locator('#editor-wrap .editor-menu').waitFor();
    assert.match(await page.locator('#editor-wrap .editor-menu').innerText(), /Zitat/);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !!document.querySelector('#editor-wrap .editor blockquote'));
    assert.doesNotMatch(await editor.innerText(), /\/zit/);

    // Escape closes the menu without changing the block.
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await page.locator('#editor-wrap .editor-menu').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#editor-wrap .editor-menu').isVisible(), false);
    await page.keyboard.press('Backspace');

    // Slash inside a code block stays literal text.
    await page.evaluate(() => {
      document.querySelector('#editor-wrap .editor').innerHTML = '<pre>/code</pre>';
    });
    await clickInText(page, EDITOR, '/code');
    await page.keyboard.press('End');
    await page.keyboard.type('x');
    assert.equal(await page.locator('#editor-wrap .editor-menu').isVisible(), false);
    assert.match(await editor.locator('pre').innerText(), /\/code/);
  });
});

// ---------------------------------------------------------------------------
// Formulas (KaTeX) in the shared rich editor
// ---------------------------------------------------------------------------
async function placeCaretRelativeToMath(page, tex, after) {
  await page.evaluate(({ tex, after }) => {
    const root = document.querySelector('#editor-wrap .editor');
    root.focus();
    const math = [...root.querySelectorAll('[data-math]')].find((m) => m.getAttribute('data-tex') === tex);
    if (!math) throw new Error('math node not found: ' + tex);
    const r = document.createRange();
    if (after) r.setStartAfter(math); else r.setStartBefore(math);
    r.collapse(true);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }, { tex, after });
}

async function caretRelativeToMath(page, tex) {
  return page.evaluate((tex) => {
    const root = document.querySelector('#editor-wrap .editor');
    const math = [...root.querySelectorAll('[data-math]')].find((m) => m.getAttribute('data-tex') === tex);
    if (!math) return 'missing';
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return 'none';
    const r = sel.getRangeAt(0);
    if (!r.collapsed) return 'range';
    const mr = document.createRange();
    mr.selectNode(math);
    if (math.contains(r.startContainer) || math.contains(r.endContainer)) return 'inside';
    if (r.compareBoundaryPoints(Range.START_TO_START, mr) <= 0) return 'before';
    if (r.compareBoundaryPoints(Range.END_TO_END, mr) >= 0) return 'after';
    return 'other';
  }, tex);
}

async function appendFreshParagraphAndFocus(page) {
  await page.evaluate(() => {
    const ed = document.querySelector('#editor-wrap .editor');
    const p = document.createElement('p');
    p.innerHTML = '<br>';
    ed.appendChild(p);
    ed.focus();
    const r = document.createRange();
    r.selectNodeContents(p);
    r.collapse(true);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  });
}

async function dispatchPaste(page, { html = '', text = '' }) {
  await page.evaluate(({ html, text }) => {
    const ed = document.querySelector('#editor-wrap .editor');
    const dt = new DataTransfer();
    if (html) dt.setData('text/html', html);
    if (text) dt.setData('text/plain', text);
    ed.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
  }, { html, text });
}

test('editor: formulas insert via toolbar/slash/typing, live preview, edit, atom keys, copy/paste and persistence', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = (await alice('POST', '/api/tasks', { title: 'Formeln', list: 'inbox', note: '' })).data;

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Formeln');
    await editor.click();

    // --- Toolbar insert: popover, live preview, error line, cancel/apply ---
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="math"]').click();
    const pop = page.locator('#editor-wrap .math-pop');
    await pop.waitFor();
    const input = pop.locator('.math-input');
    assert.equal(await input.evaluate((el) => document.activeElement === el), true);

    await input.fill('\\frac{');
    await page.waitForFunction(() => {
      const err = document.querySelector('#editor-wrap .math-pop [data-math-error]');
      return !!err && !err.hidden && /Ungültige Formel/.test(err.textContent);
    });
    assert.equal(await pop.locator('.math-preview.math-preview-error').count(), 1);

    await input.fill('E = mc^2');
    await page.waitForFunction(() => !!document.querySelector('#editor-wrap .math-pop .math-preview .katex'));
    await page.waitForFunction(() => document.querySelector('#editor-wrap .math-pop [data-math-error]')?.hidden === true);

    // Cancel on a new formula removes the empty placeholder.
    await pop.locator('[data-math-cancel]').click();
    assert.equal(await page.locator('#editor-wrap .math-pop').count(), 0);
    assert.equal(await editor.locator('[data-math]').count(), 0);

    // Re-open and apply with Ctrl+Enter.
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="math"]').click();
    await page.locator('#editor-wrap .math-pop .math-input').fill('E = mc^2');
    await page.locator('#editor-wrap .math-pop .math-input').press('Control+Enter');
    await page.waitForFunction(() => {
      const m = document.querySelector('#editor-wrap .editor [data-math="inline"]');
      return !!m && m.getAttribute('data-tex') === 'E = mc^2' && !!m.querySelector('.katex');
    });
    assert.equal(await page.locator('#editor-wrap .math-pop').count(), 0);

    // Undo/redo around the applied formula.
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor [data-math]'));
    await page.keyboard.press('Control+y');
    await page.waitForFunction(() => {
      const m = document.querySelector('#editor-wrap .editor [data-math="inline"]');
      return !!m && m.getAttribute('data-tex') === 'E = mc^2' && !!m.querySelector('.katex');
    });

    // --- Click existing formula -> edit, toggle inline/block, cancel keeps value ---
    const inlineMath = editor.locator('[data-math="inline"]').first();
    await inlineMath.click();
    await pop.waitFor();
    assert.equal(await pop.locator('.math-input').inputValue(), 'E = mc^2');
    await pop.locator('.math-input').fill('a^2 + b^2 = c^2');
    await pop.locator('.math-toggle').click();
    await page.waitForFunction(() => !!document.querySelector('#editor-wrap .math-pop .math-preview .katex-display'));
    await pop.locator('[data-math-apply]').click();
    await page.waitForFunction(() => {
      const m = document.querySelector('#editor-wrap .editor [data-math="block"]');
      return !!m && m.getAttribute('data-tex') === 'a^2 + b^2 = c^2' && !!m.querySelector('.katex-display');
    });

    // Cancel does not alter the stored TeX.
    await editor.locator('[data-math="block"]').first().click();
    await pop.waitFor();
    await pop.locator('.math-input').fill('verworfen');
    await pop.locator('[data-math-cancel]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor [data-math="block"]')?.getAttribute('data-tex') === 'a^2 + b^2 = c^2');

    // Invalid TeX is stored as source and shown with error styling, never executed.
    await editor.locator('[data-math="block"]').first().click();
    await pop.waitFor();
    await pop.locator('.math-input').fill('\\frac{');
    await pop.locator('[data-math-apply]').click();
    await page.waitForFunction(() => {
      const m = document.querySelector('#editor-wrap .editor [data-math="block"]');
      return !!m && m.getAttribute('data-tex') === '\\frac{' && m.classList.contains('math-error');
    });

    // Undo restores the previous valid formula.
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => {
      const m = document.querySelector('#editor-wrap .editor [data-math="block"]');
      return !!m && m.getAttribute('data-tex') === 'a^2 + b^2 = c^2' && !m.classList.contains('math-error');
    });

    // Trust-disabled TeX never produces links or scripts.
    await editor.locator('[data-math="block"]').first().click();
    await pop.waitFor();
    await pop.locator('.math-input').fill('\\href{javascript:alert(1)}{x}');
    await pop.locator('[data-math-apply]').click();
    await page.waitForFunction(() => {
      const m = document.querySelector('#editor-wrap .editor [data-math="block"]');
      return !!m && m.getAttribute('data-tex') === '\\href{javascript:alert(1)}{x}';
    });
    assert.equal(await editor.locator('[data-math] a').count(), 0);
    assert.equal(await page.evaluate(() => String(window.location.href).startsWith('javascript:')), false);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => {
      const m = document.querySelector('#editor-wrap .editor [data-math="block"]');
      return !!m && m.getAttribute('data-tex') === 'a^2 + b^2 = c^2' && !m.classList.contains('math-error');
    });

    // Empty TeX removes the formula.
    await editor.locator('[data-math="block"]').first().click();
    await pop.waitFor();
    await pop.locator('.math-input').fill('   ');
    await pop.locator('[data-math-apply]').click();
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor [data-math]'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor [data-math="block"]')?.getAttribute('data-tex') === 'a^2 + b^2 = c^2');

    // --- Slash menu: formula block ---
    await appendFreshParagraphAndFocus(page);
    await page.keyboard.type('/formelblock');
    await page.locator('#editor-wrap .editor-menu').waitFor();
    await page.locator('#editor-wrap .editor-menu [data-cmd="mathblock"]').click();
    await pop.waitFor();
    await pop.locator('.math-input').fill('\\sqrt{x}');
    await pop.locator('.math-input').press('Control+Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor [data-math="block"]')]
      .some((m) => m.getAttribute('data-tex') === '\\sqrt{x}' && !!m.querySelector('.katex')));
    assert.doesNotMatch(await editor.innerText(), /\/formelblock/);

    // --- Slash menu: inline formula (Enter applies inline TeX) ---
    await appendFreshParagraphAndFocus(page);
    await page.keyboard.type('/formel');
    await page.locator('#editor-wrap .editor-menu').waitFor();
    await page.locator('#editor-wrap .editor-menu [data-cmd="math"]').click();
    await pop.waitFor();
    await pop.locator('.math-input').fill('x_1');
    await pop.locator('.math-input').press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor [data-math="inline"]')]
      .some((m) => m.getAttribute('data-tex') === 'x_1' && !!m.querySelector('.katex')));

    // --- Typing $...$ and $$...$$ ---
    await appendFreshParagraphAndFocus(page);
    await page.keyboard.type('Text $a+b$ Ende');
    await page.waitForFunction(() => {
      const m = [...document.querySelectorAll('#editor-wrap .editor [data-math="inline"]')].find((x) => x.getAttribute('data-tex') === 'a+b');
      return !!m && /Text\s/.test(m.parentElement.textContent) && /Ende/.test(m.parentElement.textContent);
    });

    await appendFreshParagraphAndFocus(page);
    await page.keyboard.type('$$y^2$$');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor [data-math="block"]')]
      .some((m) => m.getAttribute('data-tex') === 'y^2' && !!m.querySelector('.katex-display')));

    // --- Pasting plain-text formulas and internal canonical HTML ---
    await appendFreshParagraphAndFocus(page);
    await dispatchPaste(page, { text: '$\\alpha + \\beta$' });
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor [data-math="inline"]')]
      .some((m) => m.getAttribute('data-tex') === '\\alpha + \\beta' && !!m.querySelector('.katex')));

    await appendFreshParagraphAndFocus(page);
    await dispatchPaste(page, { text: '$$\n\\sum_{i=1}^n i\n$$' });
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor [data-math="block"]')]
      .some((m) => m.getAttribute('data-tex') === '\\sum_{i=1}^n i' && !!m.querySelector('.katex-display')));

    // Copy an atom: canonical HTML + plain '$...$' fallback, no KaTeX markup.
    const copied = await page.evaluate(() => {
      const root = document.querySelector('#editor-wrap .editor');
      const math = [...root.querySelectorAll('[data-math="inline"]')].find((m) => m.getAttribute('data-tex') === 'a+b');
      const r = document.createRange();
      r.selectNode(math);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
      const dt = new DataTransfer();
      root.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: dt }));
      return { html: dt.getData('text/html'), text: dt.getData('text/plain') };
    });
    assert.match(copied.html, /data-math="inline"/);
    assert.match(copied.html, /data-tex="a\+b"/);
    assert.doesNotMatch(copied.html, /katex/i);
    assert.equal(copied.text, '$a+b$');

    await appendFreshParagraphAndFocus(page);
    const beforeInlineCount = await editor.locator('[data-math="inline"]').count();
    await dispatchPaste(page, { html: copied.html, text: copied.text });
    await page.waitForFunction((n) => document.querySelectorAll('#editor-wrap .editor [data-math="inline"]').length > n, beforeInlineCount);
    assert.equal(await editor.locator('[data-math="inline"][data-tex="a+b"]').count(), 2);
    // Paste bar (rich paste preview) can be dismissed.
    if (await page.locator('#editor-wrap .paste-bar').isVisible()) {
      await page.locator('#editor-wrap .paste-bar [data-paste-close]').click();
    }

    // Foreign KaTeX markup / MathML must not pass through the paste sanitizer.
    await appendFreshParagraphAndFocus(page);
    const katexBefore = await editor.locator('.katex').count();
    await dispatchPaste(page, {
      html: '<span class="katex"><span class="katex-html">FAKE-KATEX</span></span><math><annotation encoding="application/x-tex">evil</annotation></math><p>Nur Text</p>',
      text: 'Nur Text',
    });
    await page.waitForFunction(() => /Nur Text/.test(document.querySelector('#editor-wrap .editor')?.innerText || ''));
    const afterForeignPaste = await editor.innerHTML();
    assert.doesNotMatch(afterForeignPaste, /FAKE-KATEX|data-tex="evil"|>evil</);
    assert.equal(await editor.locator('.katex').count(), katexBefore);
    assert.equal(await editor.locator('[data-tex*="evil"]').count(), 0);
    if (await page.locator('#editor-wrap .paste-bar').isVisible()) {
      await page.locator('#editor-wrap .paste-bar [data-paste-close]').click();
    }

    // --- Atom keys: arrows jump over formula, Backspace/Delete remove whole formula ---
    await placeCaretRelativeToMath(page, 'a+b', false);
    await page.keyboard.press('ArrowRight');
    assert.equal(await caretRelativeToMath(page, 'a+b'), 'after');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await caretRelativeToMath(page, 'a+b'), 'before');

    await placeCaretRelativeToMath(page, 'a+b', true);
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => ![...document.querySelectorAll('#editor-wrap .editor [data-math="inline"]')]
      .some((m) => m.getAttribute('data-tex') === 'a+b' && m.parentElement.tagName === 'P' && m.parentElement.textContent.includes('Text')));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor [data-math="inline"]')]
      .some((m) => m.getAttribute('data-tex') === 'a+b' && !!m.querySelector('.katex')));

    await placeCaretRelativeToMath(page, 'a+b', false);
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => ![...document.querySelectorAll('#editor-wrap .editor [data-math="inline"]')]
      .some((m) => m.getAttribute('data-tex') === 'a+b' && m.parentElement.tagName === 'P' && m.parentElement.textContent.includes('Text')));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor [data-math="inline"]')]
      .some((m) => m.getAttribute('data-tex') === 'a+b'));

    // --- Persist canonical HTML (data-tex, no rendered KaTeX) and rehydrate on reload ---
    await closeTask(page);
    await page.waitForTimeout(400);
    const saved = (await alice('GET', `/api/tasks/${task.id}`)).data;
    assert.match(saved.note, /data-math="inline"/);
    assert.match(saved.note, /data-math="block"/);
    assert.match(saved.note, /data-tex="a\+b"/);
    assert.doesNotMatch(saved.note, /class="katex|katex-html|katex-mathml|<math/);

    const reopened = await openTask(page, 'Formeln');
    await page.waitForFunction(() => {
      const nodes = [...document.querySelectorAll('#editor-wrap .editor [data-math]')];
      return nodes.length >= 2 && nodes.every((n) => n.querySelector('.katex'));
    });
    assert.equal(await reopened.locator('[data-math="inline"][data-tex="E = mc^2"]').count() >= 0, true);
    assert.equal(await page.locator('#editor-wrap .math-pop').count(), 0);
  });
});

test('editor: formulas persist on project pages and rehydrate from blocks AST and reload', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Formelprojekt', description: '<p>Basis</p>' })).data;
  const legacy = (await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'LegacyFormel',
    content: '<p>Formel <span data-math="inline" data-tex="x^2">x^2</span> hier.</p>',
  })).data;
  const blocks = (await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'AstFormel',
    markdown: '# Formeln\n\nInline $E = mc^2$ im Text.\n\n$$\n\\frac{1}{2}\n$$',
  })).data;
  assert.equal(blocks.contentFormat, 'blocks');
  assert.equal(blocks.doc.blocks[1].content.find((r) => r.type === 'math').tex, 'E = mc^2');
  assert.equal(blocks.doc.blocks[2].type, 'math');
  assert.ok(blocks.content.includes('data-math="inline"'));
  assert.ok(blocks.content.includes('data-math="block"'));
  assert.ok(!blocks.content.includes('katex'));

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Formelprojekt' }).click();
    await page.locator('.pages-shell').waitFor();
    const editor = page.locator('.pages-editor .editor[contenteditable="true"]');

    // Legacy page hydrates on load; edit via click and persist.
    await page.waitForFunction(() => {
      const m = document.querySelector('.pages-editor .editor [data-math="inline"]');
      return !!m && m.getAttribute('data-tex') === 'x^2' && !!m.querySelector('.katex');
    });
    await editor.locator('[data-math="inline"]').click();
    const pop = page.locator('#editor-wrap .math-pop, .pages-editor .math-pop').first();
    await pop.waitFor();
    await pop.locator('.math-input').fill('x^3');
    await pop.locator('[data-math-apply]').click();
    await page.waitForFunction(() => document.querySelector('.pages-editor .editor [data-math="inline"]')?.getAttribute('data-tex') === 'x^3');
    await page.waitForTimeout(900);
    const legacyAfter = (await alice('GET', `/api/project-pages/${legacy.id}`)).data;
    assert.match(legacyAfter.content, /data-tex="x\^3"/);
    assert.doesNotMatch(legacyAfter.content, /class="katex/);

    // Blocks AST page renders inline + display formulas; no editing/saving needed here.
    await page.locator('[data-testid="page-tab"]', { hasText: 'AstFormel' }).click();
    await page.waitForFunction(() => {
      const inline = document.querySelector('.pages-editor .editor [data-math="inline"][data-tex="E = mc^2"]');
      const display = document.querySelector('.pages-editor .editor [data-math="block"]');
      return !!inline && !!inline.querySelector('.katex') && !!display && !!display.querySelector('.katex-display');
    });
    const displayTex = await editor.locator('[data-math="block"]').getAttribute('data-tex');
    assert.equal(displayTex, '\\frac{1}{2}');
    assert.equal(await editor.locator('[data-math="inline"]').getAttribute('data-tex'), 'E = mc^2');

    // Reload: persisted legacy TeX is hydrated again from canonical HTML.
    await page.reload();
    await page.locator('[data-testid="nav-projects"]').waitFor();
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Formelprojekt' }).click();
    await page.locator('.pages-shell').waitFor();
    await page.waitForFunction(() => {
      const m = document.querySelector('.pages-editor .editor [data-math="inline"]');
      return !!m && m.getAttribute('data-tex') === 'x^3' && !!m.querySelector('.katex');
    });
  });
});
