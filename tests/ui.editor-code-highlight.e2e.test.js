'use strict';

/** rich editor E2E: code block insertion, canonical HTML and syntax highlighting. */

const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  clickInText, EDITOR,
} = require('./helpers/e2e-ui');

const highlightTexts = (page, classes) => page.evaluate((names) => {
  const api = window.CSS && CSS.highlights;
  const out = {};
  for (const name of names) {
    const hl = api ? api.get('mytodos-code-' + name) : null;
    out[name] = hl ? [...hl].map((range) => range.toString()) : [];
  }
  return out;
}, classes);

test('editor: inserting a code block keeps canonical markup and highlights the chosen language', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'CodeHighlight', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    let editor = await openTask(page, 'CodeHighlight');
    await editor.click();
    await page.locator('#editor-wrap .tb-btn[data-menu="codeblock"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="code"]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre > code'));

    await page.keyboard.type('const answer = 42; // note');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre code')?.textContent === 'const answer = 42; // note');

    await page.locator('#editor-wrap .code-bar .code-lang-btn').click();
    await page.locator('#editor-wrap .code-lang-menu [data-code-lang="javascript"]').click();
    await page.waitForFunction(() => {
      const pre = document.querySelector('#editor-wrap .editor pre');
      const code = pre && pre.querySelector('code');
      return pre && !/language-/.test(pre.className || '') && code?.className === 'language-javascript';
    });
    await page.waitForFunction(() => [...(CSS.highlights.get('mytodos-code-keyword') || [])].some((r) => r.toString() === 'const'));

    const hl = await highlightTexts(page, ['keyword', 'number', 'comment']);
    assert.ok(hl.keyword.includes('const'));
    assert.ok(hl.number.includes('42'));
    assert.ok(hl.comment.includes('// note'));

    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'CodeHighlight');
    assert.equal(saved.note, '<pre><code class="language-javascript">const answer = 42; // note</code></pre>');

    editor = await openTask(page, 'CodeHighlight');
    await page.waitForFunction(() => [...(CSS.highlights.get('mytodos-code-keyword') || [])].some((r) => r.toString() === 'const'));
    await clickInText(page, EDITOR, 'answer');
    await page.locator('#editor-wrap .code-bar').waitFor();
    assert.equal(await page.locator('#editor-wrap .code-lang-value').textContent(), 'JavaScript');

    await page.locator('#editor-wrap .code-lang-btn').click();
    await page.locator('#editor-wrap .code-lang-menu [data-code-lang=""]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre code')?.className === '');
    await page.waitForFunction(() => !(CSS.highlights.get('mytodos-code-keyword')?.size));
    assert.deepEqual((await highlightTexts(page, ['keyword', 'number', 'comment'])).keyword, []);
  });
});

test('editor: converting a paragraph into a code block creates <pre><code> and highlights it', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'CodeConvert', list: 'inbox', note: '<p>let value = "x";</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'CodeConvert');
    await clickInText(page, EDITOR, 'let');
    await page.locator('#editor-wrap .tb-btn[data-menu="codeblock"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="code"]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre > code'));
    assert.equal(await editor.locator('pre > code').textContent(), 'let value = "x";');
    assert.equal(await editor.locator('pre').getAttribute('class') || '', '');

    await page.locator('#editor-wrap .code-bar .code-lang-btn').click();
    await page.locator('#editor-wrap .code-lang-menu [data-code-lang="javascript"]').click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre code')?.className === 'language-javascript');
    await page.waitForFunction(() => [...(CSS.highlights.get('mytodos-code-keyword') || [])].some((r) => r.toString() === 'let'));

    const hl = await highlightTexts(page, ['keyword', 'string']);
    assert.ok(hl.keyword.includes('let'));
    assert.ok(hl.string.includes('"x"'));

    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'CodeConvert');
    assert.equal(saved.note, '<pre><code class="language-javascript">let value = "x";</code></pre>');
  });
});

test('editor: existing Python code blocks are highlighted on open', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const note = '<pre><code class="language-python">def greet(name):\n  return "hi"</code></pre>';
  await alice('POST', '/api/tasks', { title: 'CodePython', list: 'inbox', note });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openTask(page, 'CodePython');
    await page.waitForFunction(() => [...(CSS.highlights.get('mytodos-code-keyword') || [])].some((r) => r.toString() === 'def'));
    const hl = await highlightTexts(page, ['keyword', 'string', 'function']);
    assert.ok(hl.keyword.includes('def'));
    assert.ok(hl.keyword.includes('return'));
    assert.ok(hl.string.includes('"hi"'));
    assert.ok(hl.function.includes('greet'));
  });
});

test('editor: multiline code blocks with <br> and language aliases highlight correctly', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const note = '<pre><code class="language-c++">int main() {<br>  return 0;<br>}</code></pre>';
  await alice('POST', '/api/tasks', { title: 'CodeMultiline', list: 'inbox', note });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openTask(page, 'CodeMultiline');
    await page.waitForFunction(() => [...(CSS.highlights.get('mytodos-code-keyword') || [])].some((r) => r.toString() === 'return'));
    const hl = await highlightTexts(page, ['keyword', 'number', 'function']);
    assert.ok(hl.keyword.includes('int'));
    assert.ok(hl.keyword.includes('return'));
    assert.ok(hl.number.includes('0'));
    assert.ok(hl.function.includes('main'));
  });
});

test('editor: Ctrl+Enter exits a code block and undo restores it', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'CodeExitEnter', list: 'inbox', note: '<pre><code>const kept = true;</code></pre>',
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'CodeExitEnter');
    await editor.locator('pre code').click();
    const placeCaretAtCodeEnd = () => editor.evaluate((root) => {
      const code = root.querySelector('pre code');
      const range = document.createRange();
      range.selectNodeContents(code);
      range.collapse(false);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });

    await placeCaretAtCodeEnd();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    const lineBreakHtml = await editor.locator('pre code').innerHTML();
    assert.match(lineBreakHtml, /<br|\n/);
    await placeCaretAtCodeEnd();
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(100);
    const exitedHtml = await editor.innerHTML();
    assert.match(exitedHtml, /<pre><code>const kept = true;/);
    assert.match(exitedHtml, /<p>/);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(100);
    const undoneHtml = await editor.innerHTML();
    assert.match(undoneHtml, /<pre><code>const kept = true;/);
    assert.doesNotMatch(undoneHtml, /<p>/);
    await closeTask(page);
    const state = await alice('GET', '/api/state');
    const task = state.data.tasks.find((item) => item.title === 'CodeExitEnter');
    assert.match(task.note, /<pre><code>const kept = true;<br><br><\/code><\/pre>/);
  });
});

test('editor: code toolbar exits visibly and ArrowDown creates text after a final code block', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'VisibleCodeExit', list: 'inbox', note: '<pre><code>const visible = true;</code></pre>',
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'VisibleCodeExit');
    await editor.locator('pre code').click();
    const exitButton = page.locator('.code-bar .code-exit-btn');
    await exitButton.waitFor({ state: 'visible' });
    assert.equal((await exitButton.innerText()).trim(), '↵ Text darunter');
    assert.equal(await exitButton.getAttribute('aria-label'), 'Text darunter');
    assert.match(await exitButton.getAttribute('title'), /Strg\/Cmd\+Enter/);

    const placeCaretAtCodeEnd = () => editor.evaluate((root) => {
      const code = root.querySelector('pre code');
      const range = document.createRange();
      range.selectNodeContents(code);
      range.collapse(false);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    const assertParagraphAfterCode = async () => page.waitForFunction(() => {
      const pre = document.querySelector('#editor-wrap .editor pre');
      return pre?.nextElementSibling?.tagName === 'P';
    });

    await placeCaretAtCodeEnd();
    await exitButton.click();
    await assertParagraphAfterCode();
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor pre')?.nextElementSibling);

    await editor.locator('pre code').click();
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowDown');
    await assertParagraphAfterCode();
    assert.equal(await editor.evaluate((root) => {
      const selection = window.getSelection();
      const anchor = selection?.anchorNode?.nodeType === Node.ELEMENT_NODE
        ? selection.anchorNode : selection?.anchorNode?.parentElement;
      return root.contains(selection?.anchorNode) && anchor?.closest('p') === root.querySelector('pre + p');
    }), true, 'ArrowDown places the caret in the new paragraph after the code block');
    await closeTask(page);
  });
});

test('editor: ArrowDown stays inside a code block before trailing blank lines', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'CodeTrailingLines', list: 'inbox',
    note: '<pre><code>erste Zeile<br><br></code></pre>',
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'CodeTrailingLines');
    const code = editor.locator('pre code');
    await code.click();
    await code.evaluate((element) => {
      const range = document.createRange();
      range.setStart(element.firstChild, 'erste Zeile'.length);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.press('ArrowDown');
    assert.equal(await editor.locator('pre + p').count(), 0,
      'ArrowDown before trailing blank lines does not exit the code block');
    await closeTask(page);
  });
});

test('editor: ArrowDown enters an existing paragraph after a code block', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'CodeExistingParagraph', list: 'inbox', note: '<pre><code>hello</code></pre><p>following</p>',
  });
  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'CodeExistingParagraph');
    await editor.locator('pre code').click();
    await editor.locator('pre code').evaluate((code) => {
      const range = document.createRange();
      range.selectNodeContents(code);
      range.collapse(false);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.press('ArrowDown');
    assert.equal(await editor.locator('pre + p').count(), 1);
    assert.equal(await editor.evaluate((root) => root.querySelector('pre + p').contains(window.getSelection().anchorNode)), true);
    await closeTask(page);
  });
});

test('editor: ArrowDown exits an empty code block with its placeholder line break', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'EmptyCodeArrowDown', list: 'inbox', note: '<pre><code><br></code></pre>',
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'EmptyCodeArrowDown');
    await editor.locator('pre').evaluate((pre) => {
      const range = document.createRange();
      range.setStartBefore(pre.querySelector('br'));
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.querySelector('#editor-wrap .editor').focus();
    });
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor pre')?.nextElementSibling?.tagName === 'P');
    assert.equal(await editor.evaluate((root) => {
      const selection = window.getSelection();
      return root.querySelector('pre + p')?.contains(selection?.anchorNode);
    }), true, 'the caret moves to a new paragraph after the empty code block');
    await closeTask(page);
  });
});

test('editor: ArrowDown exits a syntax-highlighted block from its lower blank area', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'PythonCodeArrowDown', list: 'inbox', note: '<pre><code class="language-python">import os</code></pre>',
  });

  await withPage(t, async (page) => {
    await page.setViewportSize({ width: 1245, height: 490 });
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'PythonCodeArrowDown');
    const pre = editor.locator('pre');
    await pre.waitFor({ state: 'visible' });
    await pre.click({ position: { x: 155, y: 80 }, force: true });
    const caret = await editor.evaluate((root) => {
      const preNode = root.querySelector('pre');
      const selection = window.getSelection();
      const remainder = document.createRange();
      remainder.selectNodeContents(preNode);
      remainder.setStart(selection.anchorNode, selection.anchorOffset);
      return {
        anchor: selection.anchorNode?.nodeName,
        offset: selection.anchorOffset,
        textAfter: remainder.toString(),
        breaksAfter: remainder.cloneContents().querySelectorAll('br').length,
        pre: preNode.innerHTML,
      };
    });
    await page.keyboard.press('ArrowDown');
    assert.equal(await editor.locator('pre + p').count(), 1,
      `ArrowDown exits from the lower blank area of the highlighted final block: ${JSON.stringify(caret)}`);
    await closeTask(page);
  });
});

test('editor: code bar sits below a first code block when there is no room above', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'CodeBarLowSpace', list: 'inbox', note: '<pre><code>const first = true;</code></pre>',
  });

  await withPage(t, async (page) => {
    await page.setViewportSize({ width: 900, height: 520 });
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'CodeBarLowSpace');
    await editor.locator('pre code').click();
    await page.locator('.code-bar').waitFor({ state: 'visible' });
    const geometry = await page.locator('.code-bar').evaluate((bar) => {
      const pre = document.querySelector('#editor-wrap .editor pre').getBoundingClientRect();
      const rect = bar.getBoundingClientRect();
      return { barTop: rect.top, barBottom: rect.bottom, codeTop: pre.top, codeBottom: pre.bottom, viewportBottom: innerHeight };
    });
    assert.ok(geometry.barTop >= geometry.codeBottom,
      `when the code block is too close to the editor top, its toolbar appears below it: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.barBottom <= geometry.viewportBottom,
      `the fallback keeps the toolbar visible: ${JSON.stringify(geometry)}`);
    await closeTask(page);
  });
});
