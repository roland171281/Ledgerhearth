'use strict';

/** Browser regression tests for atomic Mermaid blocks and zoom Escape handling. */

const test = require('node:test');
const { assert, startTestServer, withPage, setupAlice, login, openTask, closeTask } = require('./helpers/e2e-ui');

const NOTE = '<pre><code class="language-mermaid">graph TD; A-->B</code></pre>';

test('mermaid: preview is an atomic selectable and deletable block', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Diagramm', note: NOTE });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openTask(page, 'Diagramm');
    const preview = page.locator('.mermaid-preview');
    await preview.locator('svg').waitFor();
    await preview.locator('.mermaid-preview-body').click();
    assert.match(await preview.getAttribute('class'), /mermaid-selected/);
    await page.keyboard.press('Delete');
    await preview.waitFor({ state: 'detached' });
    assert.equal(await page.locator('pre:has(code.language-mermaid)').count(), 0);
    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((task) => task.title === 'Diagramm');
    assert.doesNotMatch(saved.note, /language-mermaid/);
  });
});

test('mermaid: source caret exits upward and Escape closes only zoom', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Diagramm Quelle', note: NOTE });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openTask(page, 'Diagramm Quelle');
    const preview = page.locator('.mermaid-preview');
    await preview.locator('svg').waitFor();
    await preview.locator('.mermaid-preview-source').click();
    const pre = page.locator('pre.mermaid-source-open');
    await pre.waitFor({ state: 'visible' });
    assert.equal(await page.locator('.code-bar .code-exit-btn').isVisible(), false,
      'the ordinary code-block exit action is not shown for Mermaid source');
    await pre.evaluate((element) => {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.press('ArrowUp');
    assert.equal(await pre.evaluate((element) => element.contains(window.getSelection().anchorNode)), false);

    await preview.locator('.mermaid-preview-diagram').click();
    const editor = page.locator('#overlay-root .editor');
    await editor.focus();
    await preview.locator('.mermaid-preview-body').dblclick();
    await page.locator('#mermaid-modal').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('#mermaid-modal').waitFor({ state: 'hidden' });
    assert.equal(await editor.evaluate((element) => document.activeElement === element), true,
      'Escape returns focus to the editor that opened the Mermaid zoom modal');
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 1);
    await closeTask(page);
  });
});

test('mermaid: locked project descriptions cannot select or delete diagrams', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/projects', { name: 'Geschütztes Diagramm', description: NOTE });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Geschütztes Diagramm' }).click();
    const preview = page.locator('.project-description-editor-host .mermaid-preview');
    await preview.locator('svg').waitFor();
    await preview.locator('.mermaid-preview-body').click();
    assert.equal(await preview.evaluate((element) => element.classList.contains('mermaid-selected')), false);
    await page.keyboard.press('Delete');
    assert.equal(await preview.count(), 1, 'Delete cannot remove a diagram while locked');
    assert.equal(await page.locator('.project-description-editor-host pre code').textContent(), 'graph TD; A-->B');
  });
});
