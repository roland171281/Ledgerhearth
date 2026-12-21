'use strict';

/** rich editor E2E: inline code formatting. */

const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  selectText, setRangeByOffsets, EDITOR,
} = require('./helpers/e2e-ui');

async function clickInlineCode(page) {
  const bubble = page.locator('#editor-wrap .editor-bubble');
  await bubble.waitFor();
  const btn = bubble.locator('[data-cmd="code"]');
  await btn.click();
  return btn;
}

test('editor: inline code wraps and unwraps selected text and persists', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'InlineCode', list: 'inbox', note: '<p>Hallo Welt</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    let editor = await openTask(page, 'InlineCode');
    await selectText(page, EDITOR, 'Welt');
    const btn = await clickInlineCode(page);
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor code')?.textContent === 'Welt');
    assert.equal(await editor.innerHTML(), '<p>Hallo <code>Welt</code></p>');
    assert.match((await btn.getAttribute('class')) || '', /active/);

    await btn.click();
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor code'));
    assert.equal(await editor.innerHTML(), '<p>Hallo Welt</p>');

    await btn.click();
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor code')?.textContent === 'Welt');
    assert.equal(await editor.innerHTML(), '<p>Hallo <code>Welt</code></p>');

    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'InlineCode');
    assert.equal(saved.note, '<p>Hallo <code>Welt</code></p>');

    editor = await openTask(page, 'InlineCode');
    assert.equal(await editor.locator('code').textContent(), 'Welt');
    await closeTask(page);
  });
});

test('editor: inline code applies per block across multi-paragraph selections', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'InlineMulti', list: 'inbox', note: '<p>Eins</p><p>Zwei</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'InlineMulti');
    await editor.click();
    await page.keyboard.press('Control+a');
    const btn = await clickInlineCode(page);
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor code').length === 2);
    assert.equal(await editor.innerHTML(), '<p><code>Eins</code></p><p><code>Zwei</code></p>');
    assert.equal(await editor.locator('code p').count(), 0);

    await btn.click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor code').length === 0);
    assert.equal(await editor.innerHTML(), '<p>Eins</p><p>Zwei</p>');

    await setRangeByOffsets(page, EDITOR, 2, 6);
    await clickInlineCode(page);
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor code').length === 2);
    assert.equal(await editor.innerHTML(), '<p>Ei<code>ns</code></p><p><code>Zw</code>ei</p>');
    assert.deepEqual(await editor.locator('code').allTextContents(), ['ns', 'Zw']);
  });
});
