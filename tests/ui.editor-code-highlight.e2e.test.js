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
