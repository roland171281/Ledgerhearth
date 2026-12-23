'use strict';

/** Browser regression for repeated rich-editor block deletion and image insertion. */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  EDITOR, PNG_BASE64, dispatchPaste,
} = require('./helpers/e2e-ui');
const { createCookieClient } = require('./helpers/test-server');

test('editor: repeated mixed block cleanup leaves image insertion usable', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Block cleanup project' })).data;
  const bob = await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
  const bobClient = createCookieClient(srv.baseUrl);
  await bobClient('POST', '/api/auth/login', { username: 'bob', password: 'geheim' });
  const uploaded = await bobClient('POST', '/api/attachments', {
    mime: 'image/png', base64: PNG_BASE64, filename: 'cleanup-source.png',
  });
  const task = (await bobClient('POST', '/api/tasks', { title: 'Block cleanup', list: 'inbox', note: '<p>Start</p>' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'owner' });
  await bobClient('PATCH', `/api/tasks/${task.id}`, { projectId: project.id });
  await alice('PATCH', `/api/projects/${project.id}/members/${bob.id}`, { role: 'viewer' });
  const mixedHtml = [
    '<p>Textblock</p><h2>Überschrift</h2>',
    '<ul><li>Liste</li></ul><ul class="checklist"><li class="checked">Erledigt</li></ul>',
    '<blockquote>Zitat</blockquote><aside data-callout="info">Hinweis</aside>',
    '<pre><code class="language-js">const x = 1;</code></pre>',
    '<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>B</td></tr></tbody></table>',
    `<p><img src="${uploaded.data.url}" alt="Quelle"></p>`,
    '<span data-math="inline" data-tex="x^2">x^2</span><div data-math="block" data-tex="y^2">y^2</div><hr>',
  ].join('');
  await bobClient('PATCH', `/api/tasks/${task.id}`, { note: mixedHtml });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl, { username: 'bob' });
    const editor = await openTask(page, 'Block cleanup');
    const uploadStatuses = [];
    page.on('response', (response) => {
      if (response.request().method() === 'POST' && response.url().endsWith('/api/attachments')) {
        uploadStatuses.push(response.status());
      }
    });

    for (let cycle = 0; cycle < 3; cycle++) {
      if (cycle > 0) {
        await editor.click();
        await dispatchPaste(page, { html: mixedHtml, text: `Komponenten ${cycle}` });
      }
      await page.waitForFunction(() => {
        const root = document.querySelector('#editor-wrap .editor');
        return root?.querySelector('h2, ul, blockquote, pre, table, [data-math], hr');
      });
      await editor.click();
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Backspace');
      await page.waitForFunction(() => {
        const root = document.querySelector('#editor-wrap .editor');
        return root && !root.querySelector('h1,h2,h3,ul,ol,blockquote,pre,table,[data-math],hr,img');
      });
      const clean = await editor.evaluate((root) => [...root.children].every((block) =>
        ['P'].includes(block.tagName) && !block.querySelector('table,ul,ol,pre,blockquote,[data-math],hr,img')));
      assert.equal(clean, true, `editor blocks should be clean after cycle ${cycle + 1}`);
    }

    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="image"]').click();
    await page.locator('#editor-wrap input[type="file"]').setInputFiles({
      name: 'cleanup.png', mimeType: 'image/png', buffer: Buffer.from(PNG_BASE64, 'base64'),
    });
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor img'));
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor img')?.complete);
    assert.deepEqual(uploadStatuses, [201], 'attachment upload must return HTTP 201');
    assert.ok(await editor.locator('img').evaluate((image) => image.naturalWidth > 0), 'inserted image must load');
    assert.equal(await editor.locator('img').count(), 1);
    await closeTask(page);
    const saved = (await bobClient('GET', `/api/tasks/${task.id}`)).data;
    assert.match(saved.note, /<img/);
    assert.doesNotMatch(saved.note, /<table|<blockquote|<pre|<h2|data-math=/);
  });
});
