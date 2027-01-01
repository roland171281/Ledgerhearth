'use strict';

/**
 * rich editor browser E2E (part 5/5).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  setRangeByOffsets, selectText, clickInText, EDITOR, PNG_BASE64,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
} = require('./helpers/e2e-ui');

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
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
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
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    await page.waitForFunction(() => {
      const m = document.querySelector('.pages-editor .editor [data-math="inline"]');
      return !!m && m.getAttribute('data-tex') === 'x^3' && !!m.querySelector('.katex');
    });
  });
});
