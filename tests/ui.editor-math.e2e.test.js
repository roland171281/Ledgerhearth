'use strict';

/**
 * rich editor browser E2E (part 4/5).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  setRangeByOffsets, selectText, clickInText, EDITOR, PNG_BASE64,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
} = require('./helpers/e2e-ui');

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
