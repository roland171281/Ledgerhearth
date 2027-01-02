'use strict';

/**
 * UI browser E2E (part 7/8).
 */
const test = require('node:test');
const {
  assert, startTestServer, createCookieClient, withPage, setupAlice, loginInBrowser,
  currentIsoWeekBounds, openTask, closeTask, setRangeByOffsets, selectText, clickInText,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
  EDITOR, PNG_BASE64,
} = require('./helpers/e2e-ui');

test('UI E2E: Projects — HEUTE tasks box, checkbox, existing picker, comments, history and transitions', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const umzug = (await alice('POST', '/api/projects', { name: 'Umzug' })).data;
  const zweites = (await alice('POST', '/api/projects', { name: 'Zweites' })).data;
  await alice('POST', '/api/tasks', { title: 'Anderes Projekt', projectId: zweites.id });
  const existing = (await alice('POST', '/api/tasks', { title: 'Bestehende Aufgabe', list: 'done', done: true })).data;
  await alice('POST', `/api/tasks/${existing.id}/comments`, { text: 'Kommentar der bestehenden Aufgabe' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Umzug' }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();

    // HEUTE-style box header and static group headings.
    assert.match((await page.locator('.project-tasks h3').textContent()) || '', /AUFGABEN/);
    assert.equal(await page.locator('[data-el="taskCommentsToggle"]').count(), 1);
    assert.equal(await page.locator('.project-progress').count(), 1);

    // Checkbox completes and reopens the task directly inside the project.
    await page.locator('[data-testid="project-quick-add"]').fill('Kartons kaufen');
    await page.locator('[data-testid="project-quick-add"]').press('Enter');
    const kartons = page.locator('.project-mini-task', { hasText: 'Kartons kaufen' });
    await kartons.waitFor();
    assert.equal(
      (await page.locator('.project-task-group[data-group="open"] .today-group-head').textContent()).replace(/\s+/g, ' ').trim(),
      'OFFEN (1)',
    );
    await kartons.locator('.check').click();
    await page.waitForTimeout(300);
    assert.equal(
      (await page.locator('.project-task-group[data-group="done"] .today-group-head').textContent()).replace(/\s+/g, ' ').trim(),
      'ERLEDIGT (1)',
    );
    let state = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'Kartons kaufen');
    assert.equal(state.done, true);
    assert.equal(state.list, 'done');
    await page.locator('.project-mini-task', { hasText: 'Kartons kaufen' }).locator('.check').click();
    await page.waitForTimeout(300);
    state = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'Kartons kaufen');
    assert.equal(state.done, false);

    // Existing picker excludes tasks that already belong to another project.
    await page.locator('[data-el="existingToggle"]').click();
    await page.locator('[data-el="existingSearch"]').fill('Projekt');
    assert.equal(await page.locator('[data-el="existingGroups"] .add-item', { hasText: 'Anderes Projekt' }).count(), 0);
    await page.locator('[data-el="existingSearch"]').fill('Bestehende');
    await page.locator('[data-el="existingGroups"] .add-item', { hasText: 'Bestehende Aufgabe' }).click();
    await page.locator('.project-mini-task', { hasText: 'Bestehende Aufgabe' }).waitFor();
    const assigned = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'Bestehende Aufgabe');
    assert.equal(assigned.projectId, umzug.id);

    // Task comments toggle in the HEUTE box and the project journal.
    await page.locator('[data-el="taskCommentsToggle"]').click();
    await page.locator('.mini-comments', { hasText: 'Kommentar der bestehenden Aufgabe' }).waitFor();
    await page.locator('#project-comments-toggle').click();
    await page.locator('#project-comments-input').fill('Mit dem Vermieter klären');
    await page.locator('#project-comments-input').press('Enter');
    await page.locator('#project-comments-list .c-item', { hasText: 'Mit dem Vermieter klären' }).waitFor();
    await page.locator('#project-history-toggle').click();
    await page.locator('#project-history-list .h-item').first().waitFor();

    // A task opens 20px inset on every side inside the project window.
    await page.waitForTimeout(250);
    const projectBox = await page.locator('[data-testid="project-overlay"]').boundingBox();
    await page.locator('.project-mini-task', { hasText: 'Kartons kaufen' }).locator('.t').click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    await page.waitForTimeout(250);
    const taskBox = await page.locator('[data-testid="task-overlay"]').boundingBox();
    assert.ok(Math.abs(taskBox.x - projectBox.x - 20) < 1.5, 'task is 20px inset left');
    assert.ok(Math.abs(taskBox.y - projectBox.y - 20) < 1.5, 'task is 20px inset top');
    assert.ok(Math.abs((projectBox.x + projectBox.width) - (taskBox.x + taskBox.width) - 20) < 1.5, 'task is 20px inset right');
    assert.ok(Math.abs((projectBox.y + projectBox.height) - (taskBox.y + taskBox.height) - 20) < 1.5, 'task is 20px inset bottom');

    // Closing the task returns to the still-open project window.
    await page.locator('[data-testid="overlay-close"]').click();
    await page.locator('[data-testid="task-overlay"]').waitFor({ state: 'detached' });
    await page.locator('[data-testid="project-overlay"]').waitFor();

    // Finish the remaining task, then exercise complete/reopen/archive.
    await page.locator('.project-mini-task', { hasText: 'Kartons kaufen' }).locator('.check').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="project-complete"]')?.disabled);
    const projectStatusButton = page.locator('[data-testid="project-complete"]');
    const projectStatusName = await projectStatusButton.getAttribute('aria-label');
    await projectStatusButton.click();
    await page.waitForTimeout(400);
    assert.equal((await alice('GET', '/api/projects')).data.projects.find((p) => p.id === umzug.id).status, 'completed');
    assert.equal(await projectStatusButton.getAttribute('aria-pressed'), 'true');
    assert.equal(await projectStatusButton.getAttribute('aria-label'), projectStatusName);
    assert.equal((await projectStatusButton.textContent()).trim(), '✓Done');
    await projectStatusButton.click();
    await page.waitForTimeout(400);
    assert.equal((await alice('GET', '/api/projects')).data.projects.find((p) => p.id === umzug.id).status, 'active');
    await page.locator('.project-more summary').click();
    await page.locator('[data-testid="project-archive"]').click();
    await page.waitForTimeout(400);
    assert.equal((await alice('GET', '/api/projects')).data.projects.find((p) => p.id === umzug.id).status, 'archived');
    const archivedButton = projectStatusButton;
    assert.equal((await archivedButton.textContent()).trim(), '✓Archiviert');
    assert.equal(await archivedButton.evaluate((element) => element.classList.contains('archived')), true);
    assert.match(await archivedButton.getAttribute('aria-label'), /archiviert.*wiederöffnen/i);
    assert.equal(await archivedButton.getAttribute('aria-pressed'), null);
    await archivedButton.click();
    await page.waitForTimeout(400);
    assert.equal((await alice('GET', '/api/projects')).data.projects.find((p) => p.id === umzug.id).status, 'active');
  });
});

test('UI E2E: project task picker and private project time', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const pad = (n) => String(n).padStart(2, '0');
  const localDate = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = localDate();
  await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
  const project = (await alice('POST', '/api/projects', { name: 'Umzug' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' });
  const bob = createCookieClient(srv.baseUrl);
  await bob('POST', '/api/auth/login', { username: 'bob', password: 'geheim' });
  const bobTask = (await bob('POST', '/api/tasks', { title: 'Wagen buchen', projectId: project.id, priority: 3 })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-nav="today"]').click();
    await page.locator('#add-toggle').click();
    await page.locator('.add-project-root-head').click();
    await page.locator('.add-project-head').click();
    await page.locator('.add-project-group .add-item', { hasText: 'Wagen buchen' }).click();
    await page.locator('#sec-worked .today-group-head', { hasText: 'PROJEKTARBEIT' }).waitFor();
    const row = page.locator('#sec-worked .mini-task', { hasText: 'Wagen buchen' });
    await row.waitFor();
    await row.locator('.hours-input').fill('1,5');
    await row.locator('.hours-input').blur();
    await page.waitForTimeout(300);
    const workState = (await alice('GET', '/api/state')).data.tasks.find((x) => x.id === bobTask.id);
    assert.deepEqual(workState.workHours, { [today]: 1.5 });

    await page.locator('#project-time-toggle').click();
    await page.locator('#project-time-list .add-item', { hasText: 'Umzug' }).click();
    const extraRow = page.locator('#sec-extras .extra-row', { hasText: 'Umzug' });
    await extraRow.waitFor();
    assert.equal((await extraRow.locator('.extra-project .project-chip').textContent()).trim(), 'Umzug');
    assert.equal(await extraRow.locator('.extra-project .project-chip .project-chip-icon').count(), 1);
    await extraRow.locator('.extra-hours').fill('2');
    await extraRow.locator('.extra-hours').blur();
    await page.waitForTimeout(300);
    const extra = (await alice('GET', '/api/state')).data.days[today].extras.find((x) => x.projectId === project.id);
    assert.equal(extra.projectId, project.id);
    assert.equal(extra.hours, 2);
    await extraRow.locator('.extra-project .project-chip').click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="project-title"]').inputValue(), 'Umzug');
    await page.locator('[data-testid="project-close"]').click();
  });
});

test('UI E2E: project viewer cannot complete a task via the checkbox', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await srv.store.createUser({ username: 'carol', password: 'geheim', displayName: 'Carol' });
  const project = (await alice('POST', '/api/projects', {
    name: 'Nur Lesen', description: '<p>Eine lange Vorschau im Beschreibungskopf bleibt für Viewer gut lesbar.</p>',
  })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'carol', role: 'viewer' });
  const task = (await alice('POST', '/api/tasks', { title: 'Nicht abhaken', projectId: project.id })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'carol', password: 'geheim' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Nur Lesen' }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    await page.locator('.project-desc-toggle').click();
    const previewWidth = await page.locator('.project-desc-head').evaluate((head) => {
      const headWidth = head.getBoundingClientRect().width;
      const toggleWidth = head.querySelector('.project-desc-toggle').getBoundingClientRect().width;
      return toggleWidth / headWidth;
    });
    assert.ok(previewWidth > 0.75, `read-only preview uses the available header width: ${previewWidth}`);
    assert.equal(await page.locator('.project-desc-edit').isVisible(), false);
    await page.locator('.project-mini-task .check').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 0);
    assert.equal((await alice('GET', `/api/tasks/${task.id}`)).data.done, false);
  });
});

test('UI E2E: Project description pages — opt-in, autosave, switch flush and back to single text', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', {
    name: 'Wiki', description: '<p>Basis-Text</p><ul class="checklist"><li>Kontrollpunkt</li></ul><pre><code class="language-mermaid">graph TD; A--&gt;B</code></pre>',
  })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Wiki' }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();

    // Without pages: exactly the single editor, no page widget.
    assert.equal(await page.locator('.pages-shell').count(), 0);
    await page.locator('[data-testid="project-description"] .editor').waitFor();
    assert.match(await page.locator('[data-testid="project-description"] .editor').innerText(), /Basis-Text/);
    const editToggle = page.locator('[data-testid="project-description-edit-toggle"]');
    const singleEditor = page.locator('[data-testid="project-description"] .editor');
    assert.equal(await editToggle.innerText(), 'Bearbeiten');
    assert.equal(await editToggle.getAttribute('aria-label'), 'Bearbeiten');
    assert.equal(await editToggle.evaluate((button) => button.firstElementChild?.tagName.toLowerCase()), 'svg',
      'the edit icon appears before its label');
    assert.equal(await singleEditor.getAttribute('contenteditable'), 'false');
    assert.equal(await page.locator('.project-description-editor-host .toolbar').isVisible(), true,
      'the locked project editor keeps its toolbar so search stays available');
    assert.equal(await page.locator('.project-description-editor-host .toolbar [data-menu="text"]').isVisible(), false);
    assert.equal(await page.locator('.project-description-editor-host .editor-history-controls').isVisible(), false);
    assert.equal(await page.locator('.project-description-editor-host .project-description-search-wrap input').isVisible(), true);
    assert.equal(await page.locator('[data-testid="project-page-add"]').isVisible(), false);
    const checklistItem = page.locator('.project-description-editor-host .checklist > li');
    assert.equal(await checklistItem.evaluate((item) => item.classList.contains('checked')), false);
    await checklistItem.click();
    assert.equal(await checklistItem.evaluate((item) => item.classList.contains('checked')), false,
      'locked checklist items cannot be toggled');
    let lockedAttachmentRequests = 0;
    await page.route('**/api/attachments', async (route) => {
      lockedAttachmentRequests += 1;
      await route.continue();
    });
    await singleEditor.evaluate((element) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['image'], 'locked.png', { type: 'image/png' }));
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
      element.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
    await page.waitForTimeout(100);
    assert.equal(lockedAttachmentRequests, 0, 'locked descriptions do not upload pasted or dropped images');
    const mermaidPreview = page.locator('.project-description-editor-host .mermaid-preview');
    await mermaidPreview.locator('svg').waitFor();
    assert.equal(await mermaidPreview.locator('.mermaid-preview-source').isVisible(), false,
      'locked project descriptions do not expose Mermaid source editing');
    await editToggle.click();
    assert.equal(await editToggle.innerText(), 'Sperren');
    assert.equal(await editToggle.getAttribute('aria-label'), 'Sperren');
    assert.equal(await editToggle.locator('svg').count(), 1);
    assert.equal(await singleEditor.getAttribute('contenteditable'), 'true');
    assert.equal(await page.locator('[data-testid="project-page-add"]').isVisible(), true);
    assert.equal(await page.locator('.project-description-editor-host .toolbar [data-menu="text"]').isVisible(), true);
    await mermaidPreview.locator('.mermaid-preview-source').click();
    assert.equal(await page.locator('.project-description-editor-host pre.mermaid-source-open').getAttribute('contenteditable'), 'true');
    await editToggle.click();
    assert.equal(await editToggle.innerText(), 'Bearbeiten');
    assert.equal(await singleEditor.getAttribute('contenteditable'), 'false');
    assert.equal(await page.locator('.project-description-editor-host pre.mermaid-source-open').count(), 0,
      'locking closes an already open Mermaid source editor');
    assert.equal(await mermaidPreview.locator('.mermaid-preview-source').isVisible(), false);
    await editToggle.click();
    // The opt-in button sits inside the editor toolbar; the three-dot menu is hidden in descriptions.
    assert.equal(await page.locator('[data-testid="project-description"] .toolbar [data-testid="project-page-add"]').count(), 1);
    assert.equal(await page.locator('[data-testid="project-description"] .toolbar [data-menu="more"]').count(), 0);

    // Opt in: the first page turns the card into page tabs; description stays.
    await page.locator('[data-testid="project-page-add"]').click();
    await page.locator('.pages-shell').waitFor();
    await page.locator('[data-testid="page-tab"]').waitFor();
    assert.equal(await page.locator('[data-testid="project-page-add"]').isVisible(), false);
    assert.equal(await page.locator('.pages-editor .editor').getAttribute('contenteditable'), 'true');
    await editToggle.click();
    assert.equal(await editToggle.innerText(), 'Bearbeiten');
    assert.equal(await page.locator('[data-testid="page-title"]').getAttribute('readonly'), '');
    assert.equal(await page.locator('.pages-editor .editor').getAttribute('contenteditable'), 'false');
    assert.equal(await page.locator('[data-testid="page-add"]').isVisible(), false);
    assert.equal(await page.locator('.pages-rail-title').evaluate((title) => title.hidden), false);
    assert.equal(await page.locator('[data-testid="page-delete"]').count(), 0);
    assert.equal(await page.locator('.page-tab-row[draggable="true"]').count(), 0);
    assert.equal(await page.locator('.pages-editor .project-description-search-wrap input').isVisible(), true);
    await editToggle.click();
    assert.equal(await page.locator('[data-testid="page-title"]').getAttribute('readonly'), null);
    assert.equal(await page.locator('.pages-editor .editor').getAttribute('contenteditable'), 'true');
    assert.equal(await page.locator('[data-testid="page-add"]').isVisible(), true);
    assert.equal(await page.locator('.pages-rail-title').evaluate((title) => title.hidden), true,
      'Neue Seite replaces the rail title while editing is enabled');
    // Creation replaces the rail label; collapse stays on the far edge.
    assert.equal(await page.locator('.pages-rail-head [data-testid="page-add"]').count(), 1);
    assert.equal(await page.locator('.pages-rail-head [data-el="railToggle"]').count(), 1);
    assert.equal(await page.locator('.pages-editor .toolbar [data-menu="more"]').count(), 0);
    const structure = await page.evaluate(() => {
      const toolbar = document.querySelector('.pages-editor .toolbar');
      const title = document.querySelector('.pages-title');
      const editor = document.querySelector('.pages-editor .editor');
      const rail = document.querySelector('.pages-rail');
      const railHead = document.querySelector('.pages-rail-head');
      const addButton = document.querySelector('.pages-add-head');
      const toggle = document.querySelector('.pages-rail-toggle');
      const tr = title.getBoundingClientRect();
      const er = editor.getBoundingClientRect();
      const tbr = toolbar.getBoundingClientRect();
      const rar = rail.getBoundingClientRect();
      const rhr = railHead.getBoundingClientRect();
      const abr = addButton.getBoundingClientRect();
      const tgl = toggle.getBoundingClientRect();
      const list = document.querySelector('.pages-list').getBoundingClientRect();
      const style = getComputedStyle(title);
      const toolbarStyle = getComputedStyle(toolbar);
      const railHeadStyle = getComputedStyle(railHead);
      return {
        afterToolbar: !!(toolbar.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING),
        beforeEditor: !!(title.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING),
        orderOk: tbr.top <= tr.top && tr.bottom <= er.top + 1,
        borderBottomWidth: style.borderBottomWidth,
        borderBottomStyle: style.borderBottomStyle,
        // Pages rail header and editor toolbar share the same top edge + height.
        railHeadHeight: rhr.height,
        toolbarHeight: tbr.height,
        railHeadTop: rhr.top,
        addInHeader: addButton.closest('.pages-rail-head') === railHead,
        addRight: abr.right,
        toggleLeft: tgl.left,
        railHeadBottom: rhr.bottom,
        listTop: list.top,
        toolbarTop: tbr.top,
        // Divider under "Seiten" spans the full rail width.
        railHeadWidth: rhr.width,
        railWidth: rar.width,
        railHeadBottomBorder: railHeadStyle.borderBottomWidth + ' ' + railHeadStyle.borderBottomStyle,
        toolbarBottomBorder: toolbarStyle.borderBottomWidth + ' ' + toolbarStyle.borderBottomStyle,
      };
    });
    assert.equal(structure.afterToolbar, true);
    assert.equal(structure.beforeEditor, true);
    assert.equal(structure.orderOk, true);
    assert.equal(structure.borderBottomWidth, '1px');
    assert.equal(structure.borderBottomStyle, 'solid');
    assert.ok(Math.abs(structure.railHeadTop - structure.toolbarTop) <= 1, 'rail header and toolbar must align vertically');
    assert.ok(Math.abs(structure.railHeadHeight - structure.toolbarHeight) <= 1, 'rail header and toolbar must have equal height');
    assert.equal(structure.addInHeader, true);
    assert.ok(structure.addRight <= structure.toggleLeft, 'collapse stays to the right of the add action');
    assert.ok(structure.listTop >= structure.railHeadBottom - 1, 'page list begins below the single rail header');
    assert.ok(Math.abs(structure.railHeadWidth - structure.railWidth) <= 1, 'divider under Seiten must span the full rail width');
    assert.equal(structure.railHeadBottomBorder, '1px solid');
    assert.equal(structure.toolbarBottomBorder, '1px solid');
    let state = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.equal(state.pages.length, 1);
    assert.equal(state.description, '<p>Basis-Text</p><ul class="checklist"><li>Kontrollpunkt</li></ul><pre><code class="language-mermaid">graph TD; A--&gt;B</code></pre>');

    // Rename + content autosave.
    await page.locator('[data-testid="page-title"]').fill('Anforderungen');
    await page.locator('.pages-editor .editor').click();
    await page.keyboard.type('Erste Seite');
    await page.waitForTimeout(800);
    state = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.equal(state.pages[0].title, 'Anforderungen');
    assert.match(state.pages[0].content, /Erste Seite/);

    // Second page; type and switch away before the debounce fires (flush).
    await page.locator('[data-testid="page-add"]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="page-tab"]').length === 2);
    await page.locator('[data-testid="page-title"]').fill('Entscheidungen');
    await page.locator('.pages-editor .editor').click();
    await page.keyboard.type('Zweiter Inhalt');
    await page.locator('[data-testid="page-tab"]', { hasText: 'Anforderungen' }).click();
    await page.waitForFunction(() => /Erste Seite/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    await page.waitForTimeout(800);
    state = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    const second = state.pages.find((p) => p.title === 'Entscheidungen');
    assert.ok(second);
    assert.match(second.content, /Zweiter Inhalt/);

    // Reload: pages and content survive.
    await page.locator('[data-testid="project-close"]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
    await page.reload();
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Wiki' }).click();
    await page.locator('.pages-shell').waitFor();
    assert.equal(await page.locator('[data-testid="project-description-edit-toggle"]').innerText(), 'Bearbeiten',
      'closing the project resets its page editing state');
    assert.equal(await page.locator('.pages-editor .editor').getAttribute('contenteditable'), 'false');
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    await page.locator('[data-testid="page-tab"]', { hasText: 'Entscheidungen' }).click();
    await page.waitForFunction(() => /Zweiter Inhalt/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));

    // Delete all pages -> back to the single text editor, description unchanged.
    await page.locator('.page-tab-row', { hasText: 'Entscheidungen' }).locator('[data-testid="page-delete"]').click();
    await page.locator('.confirm-dialog-backdrop .c-yes').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="page-tab"]').length === 1);
    await page.locator('.page-tab-row').first().locator('[data-testid="page-delete"]').click();
    await page.locator('.confirm-dialog-backdrop .c-yes').click();
    await page.locator('.pages-shell').waitFor({ state: 'detached' });
    const single = page.locator('[data-testid="project-description"] .editor');
    await single.waitFor();
    assert.match(await single.innerText(), /Basis-Text/);
    state = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.equal(state.pages.length, 0);
    assert.equal(state.description, '<p>Basis-Text</p><ul class="checklist"><li>Kontrollpunkt</li></ul><pre><code class="language-mermaid">graph TD; A--&gt;B</code></pre>');
  });
});
