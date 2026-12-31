'use strict';

/**
 * UI browser E2E (part 8/8).
 */
const test = require('node:test');
const {
  assert, startTestServer, createCookieClient, withPage, setupAlice, loginInBrowser,
  currentIsoWeekBounds, openTask, closeTask, setRangeByOffsets, selectText, clickInText,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
  EDITOR, PNG_BASE64,
} = require('./helpers/e2e-ui');

test('UI E2E: Project pages sidebar stays bounded with many pages and marks the active row square', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Viele Seiten', description: '<p>Basis</p>' })).data;
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Erste', content: '<p>Inhalt 1</p>' });
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Zweite', content: '<p>Inhalt 2</p>' });

  async function openProject(page) {
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Viele Seiten' }).click();
    await page.locator('.pages-shell').waitFor();
    await page.locator('[data-testid="page-tab"]').first().waitFor();
  }

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await openProject(page);
    const baseline = await page.evaluate(() => document.querySelector('.pages-shell').getBoundingClientRect().height);

    // Add many more pages through the API and reopen: the rail must scroll, not stretch the card.
    for (let i = 3; i <= 20; i++) {
      await alice('POST', `/api/projects/${project.id}/pages`, { title: `Seite ${i}`, content: `<p>Inhalt ${i}</p>` });
    }
    await page.reload();
    await page.locator('[data-nav="inbox"]').waitFor();
    await openProject(page);

    const metrics = await page.evaluate(() => {
      const shell = document.querySelector('.pages-shell');
      const rail = document.querySelector('.pages-rail');
      const list = document.querySelector('.pages-list');
      const content = document.querySelector('.pages-content');
      const row = document.querySelector('.page-tab-row.active');
      const rr = rail.getBoundingClientRect();
      const rowR = row ? row.getBoundingClientRect() : null;
      return {
        shellHeight: shell.getBoundingClientRect().height,
        railHeight: rail.getBoundingClientRect().height,
        contentHeight: content.getBoundingClientRect().height,
        listScrollHeight: list.scrollHeight,
        listClientHeight: list.clientHeight,
        rowBg: row ? getComputedStyle(row).backgroundColor : '',
        rowRadius: row ? getComputedStyle(row).borderRadius : '',
        rowFlushLeft: rowR ? Math.abs(rowR.left - rr.left) : 99,
        rowFlushRight: rowR ? Math.abs(rowR.right - rr.right) : 99,
      };
    });

    assert.ok(metrics.listScrollHeight > metrics.listClientHeight, 'page list must scroll internally');
    assert.ok(Math.abs(metrics.railHeight - metrics.contentHeight) <= 1, 'rail must match content height');
    assert.ok(metrics.shellHeight <= baseline + 2, `many pages must not stretch card (${metrics.shellHeight} > ${baseline})`);
    assert.ok(metrics.rowBg && metrics.rowBg !== 'rgba(0, 0, 0, 0)', 'active row must be highlighted');
    assert.equal(metrics.rowRadius, '0px');
    assert.ok(metrics.rowFlushLeft <= 1, `active row not flush left (${metrics.rowFlushLeft}px)`);
    assert.ok(metrics.rowFlushRight <= 1, `active row not flush right (${metrics.rowFlushRight}px)`);
  });
});

test('UI E2E: Project pages are read-only for viewers', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await srv.store.createUser({ username: 'carol', password: 'geheim', displayName: 'Carol' });
  const project = (await alice('POST', '/api/projects', { name: 'Geteilt', description: '<p>Basis</p>' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'carol', role: 'viewer' });
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Regeln', content: '<p>Nur lesen</p>' });
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Links', content: '<p>Zweite</p>' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'carol', password: 'geheim' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Geteilt' }).click();
    await page.locator('.pages-shell').waitFor();
    assert.equal(await page.locator('[data-testid="page-tab"]').count(), 2);
    assert.equal(await page.locator('[data-testid="page-add"]').isVisible(), false);
    assert.equal(await page.locator('[data-testid="page-delete"]').count(), 0);
    assert.equal(await page.locator('.page-tab-row[draggable="true"]').count(), 0);
    assert.equal(await page.locator('[data-testid="page-tab"][aria-describedby]').count(), 0);
    assert.equal(await page.locator('[data-testid="project-description-edit-toggle"]').isVisible(), false);
    assert.equal(await page.locator('[data-testid="page-title"]').getAttribute('readonly'), '');
    assert.equal(await page.locator('.pages-editor .editor').getAttribute('contenteditable'), 'false');
    assert.equal(await page.locator('.pages-editor .toolbar').isVisible(), true);
    assert.equal(await page.locator('.pages-editor .toolbar [data-menu="text"]').isVisible(), false);
    assert.equal(await page.locator('.pages-editor .editor-history-controls').isVisible(), false);
    assert.equal(await page.locator('.pages-editor .project-description-search-wrap input').isVisible(), true);
    assert.match(await page.locator('.pages-editor .editor').innerText(), /Nur lesen/);
    await page.locator('[data-testid="page-tab"]', { hasText: 'Links' }).click();
    await page.waitForFunction(() => /Zweite/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    await page.locator('[data-testid="page-title"]').focus();
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
  });
});

test('UI E2E: Editors can create project pages and edit the description', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
  const project = (await alice('POST', '/api/projects', { name: 'Editor pages', description: '<p>Start</p>' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'bob', password: 'geheim' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Editor pages' }).click();
    await page.locator('[data-testid="project-description"]').waitFor();
    assert.equal(await page.locator('[data-testid="project-description"] .editor').getAttribute('contenteditable'), 'false');
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    assert.equal(await page.locator('[data-testid="project-description"] .editor').getAttribute('contenteditable'), 'true');
    await page.locator('[data-testid="project-page-add"]').click();
    await page.locator('[data-testid="page-tab"]').waitFor();
    assert.equal(await page.locator('.pages-editor .editor').getAttribute('contenteditable'), 'true');
    assert.equal(await page.locator('.pages-editor .editor > *').first().evaluate((el) => getComputedStyle(el).maxWidth), 'none');
    assert.equal(await page.locator('.pages-editor .editor').evaluate((el) => {
      const image = document.createElement('img');
      el.appendChild(image);
      return getComputedStyle(image).maxWidth;
    }), '100%');
    assert.equal((await alice('GET', `/api/projects/${project.id}/pages`)).data.pages.length, 1);
  });
});

test('UI E2E: Project page revision conflict can be reloaded or overwritten explicitly', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Konflikt', description: '<p>Basis</p>' })).data;
  const pageRec = (await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Seite', content: '<p>Start</p>' })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Konflikt' }).click();
    await page.locator('.pages-shell').waitFor();
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    const editor = page.locator('.pages-editor .editor[contenteditable="true"]');
    await page.waitForFunction(() => /Start/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));

    // Local edit, then a concurrent server update before the debounced save lands -> 409 banner.
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' lokal');
    await alice('PATCH', `/api/project-pages/${pageRec.id}`, { content: '<p>Server</p>' });
    await page.locator('[data-testid="page-conflict"]').waitFor({ timeout: 5000 });
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    assert.equal(await page.locator('[data-testid="project-description-edit-toggle"]').innerText(), 'Bearbeiten');
    assert.equal(await page.locator('[data-testid="page-conflict"]').isVisible(), true,
      'locking the editor does not hide conflict recovery for an unsaved draft');
    await page.locator('[data-testid="project-description-edit-toggle"]').click();

    // Reload adopts the server version.
    await page.locator('[data-testid="page-conflict"] [data-act="reload"]').click();
    await page.waitForFunction(() => /Server/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    assert.equal(await page.locator('[data-testid="page-conflict"]').isVisible(), false);

    // Another conflict, this time explicitly overwriting with the local draft.
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' lokal2');
    const latest = (await alice('GET', `/api/project-pages/${pageRec.id}`)).data;
    await alice('PATCH', `/api/project-pages/${pageRec.id}`, { content: '<p>Server2</p>', expectedRevision: latest.revision });
    await page.locator('[data-testid="page-conflict"]').waitFor({ timeout: 5000 });
    await page.locator('[data-testid="page-conflict"] [data-act="overwrite"]').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="page-conflict"]')?.hidden === true);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', `/api/project-pages/${pageRec.id}`)).data;
    assert.match(saved.content, /Server lokal2/);
  }, { allowStatuses: [409] });
});

test('UI E2E: Tab in code blocks and Shift+Tab on a top-level list item', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'TabFälle',
    list: 'inbox',
    note: '<ul><li>Eins</li><li>Zwei</li></ul><pre>code</pre>',
  });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'TabFälle' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');

    await editor.locator('li', { hasText: 'Zwei' }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root && root.querySelectorAll('ul > li').length === 1 &&
        [...root.querySelectorAll('p')].some((p) => p.textContent === 'Zwei');
    });

    await editor.locator('pre').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => (document.querySelector('#editor-wrap .editor pre')?.textContent || '').endsWith('  '));
    assert.equal(await editor.locator('pre').textContent(), 'code  ');
  });
});

test('UI E2E: list mode keeps caret after conversion and exits via Enter or Backspace', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'ListExit', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'ListExit' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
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
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul > li').length === 3);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root.querySelectorAll('ul > li').length === 2 && root.querySelectorAll('p').length === 1;
    });
    await page.keyboard.type('Absatz');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor p')].some((p) => p.textContent === 'Absatz'));

    // Backspace at the start of a top-level item turns it into a paragraph.
    await page.keyboard.press('Enter');
    await page.keyboard.type('Dritter');
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="ul"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul > li').length === 3);
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul > li').length === 2);
    assert.match(await editor.innerText(), /Dritter/);
  });
});

test('UI E2E: Shift+Tab on a list item with nested items keeps lists outside the paragraph', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'NestedOutdent',
    list: 'inbox',
    note: '<ul><li>Eins<ul><li>Zwei</li></ul></li><li>Drei</li></ul>',
  });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'NestedOutdent' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await page.evaluate(() => {
      const root = document.querySelector('#editor-wrap .editor');
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) { if (n.textContent === 'Eins') break; }
      const r = document.createRange();
      r.setStart(n, 0);
      r.collapse(true);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    });
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root && root.querySelectorAll(':scope > p').length === 1 &&
        !root.querySelector('p ul, p ol') &&
        root.querySelectorAll('ul > li').length === 2;
    });
    assert.equal(await editor.locator('p').count(), 1);
    assert.equal(await editor.locator('p').innerText(), 'Eins');
    assert.equal(await editor.locator('p:empty').count(), 0);
  });
});
