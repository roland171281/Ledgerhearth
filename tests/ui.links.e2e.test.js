'use strict';

/** Browser E2E for internal-link editing, backlinks and overlay stacking. */

const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
  selectText, clickInText, EDITOR,
} = require('./helpers/e2e-ui');

function taskLink(task, label) {
  return `<a href="#task-${task.id}" data-task-id="${task.id}">${label}</a>`;
}

test('internal link picker opens under Einfügen and uses the available space', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  for (let i = 1; i <= 11; i += 1) {
    await alice('POST', '/api/tasks', { title: `Picker-Ziel ${i}`, list: 'working' });
  }
  await alice('POST', '/api/tasks', { title: 'Picker-Quelle', note: '<p>Linktext</p>' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openTask(page, 'Picker-Quelle');
    await selectText(page, EDITOR, 'Linktext');
    const insert = page.locator('#editor-wrap .tb-btn[data-menu="insert"]');
    await insert.click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="link-internal"]').click();
    const popup = page.locator('.link-dialog');
    const anchor = await insert.boundingBox();
    const dialog = await popup.boundingBox();
    assert(dialog.y >= anchor.y + anchor.height);
    const results = popup.locator('.link-target-results');
    assert(await results.evaluate((list) => list.clientHeight > 250 && list.scrollHeight <= list.clientHeight + 1));
  }, { viewport: { width: 1280, height: 980 } });
});

test('internal links: picker, persistence, backlinks and return navigation', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const target = (await alice('POST', '/api/tasks', {
    title: 'Ziel B', list: 'working', priority: 3, note: '<p>Notiz zu Ziel B</p>',
  })).data;
  const otherTarget = (await alice('POST', '/api/tasks', { title: 'Ziel C', list: 'working', priority: 1 })).data;
  await alice('POST', `/api/tasks/${target.id}/subtasks`, { title: 'Schritt B' });
  await alice('POST', '/api/tasks', { title: 'Quelle A', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    let editor = await openTask(page, 'Quelle A');
    assert.equal(await page.locator('#ov-backlinks').isVisible(), false);
    await editor.click();
    await page.keyboard.type('Ziel B');
    await selectText(page, EDITOR, 'Ziel B');
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="link"]').click();
    await page.locator('.link-url-input').waitFor();
    assert.equal(await page.locator('.link-target-search').count(), 0);
    await page.locator('.link-dialog .link-dialog-header .cancel').click();
    assert.equal(await page.locator('.link-dialog').count(), 0);
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="link-internal"]').click();
    await page.locator('.link-target-search').waitFor();
    assert.equal(await page.locator('.link-url-input').count(), 0);
    const picker = page.locator('.link-target-results');
    const targetTitles = await picker.locator('button.link-target-option:visible').allTextContents();
    assert.deepEqual(targetTitles, ['Ziel CP1', 'Ziel BP3']);
    await picker.locator('.link-target-toggle[aria-label^="Ziel B "]').click();
    await picker.getByText('Schritt B').waitFor();
    assert.equal(await picker.getByText('Notiz zu Ziel B').count(), 0);
    assert.equal(await picker.getByRole('button', { name: 'Beschreibung ein-/ausklappen' }).count(), 0);
    await page.locator('.link-target-search').fill('Ziel');
    const option = page.locator('.link-target-option', { hasText: 'Ziel B' });
    await option.waitFor();
    await option.click();
    await page.locator('.link-dialog .ok').click();
    await page.locator(`#editor-wrap a[data-task-id="${target.id}"]`).waitFor();

    await closeTask(page);
    await page.waitForTimeout(300);
    const state = (await alice('GET', '/api/state')).data;
    const source = state.tasks.find((task) => task.title === 'Quelle A');
    assert.match(source.note, new RegExp(`href="#task-${target.id}"`));
    assert.match(source.note, new RegExp(`data-task-id="${target.id}"`));
    const backlinks = await alice('GET', `/api/links/backlinks?toType=task&toId=${target.id}`);
    assert.equal(backlinks.data.links.length, 1);
    assert.equal(backlinks.data.links[0].source.title, 'Quelle A');

    editor = await openTask(page, 'Quelle A');
    await page.waitForFunction(() => document.querySelector('#overlay-root #h-count')?.textContent !== '…');
    assert.notEqual(await page.locator('#overlay-root #h-count').textContent(), '0');

    // Edit the existing internal target without changing its label.
    await clickInText(page, EDITOR, 'Ziel B');
    await page.keyboard.press('Control+Shift+k');
    await page.locator('.link-dialog').waitFor();
    await page.locator('.link-target-search').fill('Ziel C');
    const otherOption = page.locator('.link-target-option', { hasText: 'Ziel C' });
    await otherOption.waitFor();
    await otherOption.dblclick();
    await editor.locator(`a[data-task-id="${otherTarget.id}"]`).waitFor();
    assert.equal(await editor.locator('a').textContent(), 'Ziel B');

    await editor.locator(`a[data-task-id="${otherTarget.id}"]`).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 2);
    const overlays = page.locator('[data-testid="task-overlay"]');
    assert.equal(await overlays.nth(0).locator('#detail-title').inputValue(), 'Quelle A');
    assert.equal(await overlays.nth(1).locator('#detail-title').inputValue(), 'Ziel C');
    assert.equal(await overlays.nth(0).evaluate((root) => root.parentElement.inert), true);
    assert.equal(await overlays.nth(1).locator('#ov-backlinks').evaluate((panel) => panel.previousElementSibling.id), 'ov-history');
    assert.ok(await overlays.nth(1).locator('#ov-backlinks').evaluate((panel) => panel.classList.contains('overlay-comments')));
    assert.ok(await overlays.nth(1).locator('#ov-comments, #ov-history, #ov-backlinks').evaluateAll((panels) => panels.every((panel) => panel.classList.contains('collapsed'))));

    const backlinkToggle = overlays.nth(1).locator('.backlinks-toggle');
    await overlays.nth(1).locator('#h-toggle').click();
    assert.equal(await overlays.nth(1).locator('#ov-history').evaluate((panel) => panel.classList.contains('collapsed')), false);
    await backlinkToggle.click();
    await overlays.nth(1).locator('.backlink-item', { hasText: 'Quelle A' }).waitFor();
    assert.equal(await overlays.nth(1).locator('#ov-history').evaluate((panel) => panel.classList.contains('collapsed')), true);
    await backlinkToggle.click();
    assert.equal(await overlays.nth(1).locator('#ov-backlinks').evaluate((panel) => panel.classList.contains('collapsed')), true);
    await backlinkToggle.click();
    await overlays.nth(1).locator('.backlink-item', { hasText: 'Quelle A' }).waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 1);
    assert.equal(await page.locator('#detail-title').inputValue(), 'Quelle A');

    // Remove the internal link through the same dialog and verify the index.
    await clickInText(page, EDITOR, 'Ziel B');
    await page.keyboard.press('Control+Shift+k');
    await page.locator('.link-dialog .link-remove').click();
    await page.waitForFunction(() => !document.querySelector('#editor-wrap a[data-task-id]'));
    await closeTask(page);
    await page.waitForTimeout(300);
    const removedBacklinks = await alice('GET', `/api/links/backlinks?toType=task&toId=${otherTarget.id}`);
    assert.equal(removedBacklinks.data.links.length, 0);
  });
});

test('internal links: A → B → C stack, Escape and close return one level', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const c = (await alice('POST', '/api/tasks', { title: 'Aufgabe C', note: '' })).data;
  const b = (await alice('POST', '/api/tasks', { title: 'Aufgabe B', note: `<p>${taskLink(c, 'Zu C')}</p>` })).data;
  const a = (await alice('POST', '/api/tasks', { title: 'Aufgabe A', note: `<p>${taskLink(b, 'Zu B')}</p>` })).data;
  await alice('PATCH', `/api/tasks/${c.id}`, { note: `<p>${taskLink(a, 'Zu A')}</p>` });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openTask(page, 'Aufgabe A');
    await page.locator('[data-testid="task-overlay"] a[data-task-id]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 2);
    await page.locator('[data-testid="task-overlay"]').last().locator('a[data-task-id]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 3);

    let overlays = page.locator('[data-testid="task-overlay"]');
    assert.equal(await overlays.nth(2).locator('#detail-title').inputValue(), 'Aufgabe C');
    assert.equal(await overlays.nth(0).evaluate((root) => root.parentElement.inert), true);
    assert.equal(await overlays.nth(1).evaluate((root) => root.parentElement.inert), true);
    assert.equal(await overlays.nth(2).evaluate((root) => root.parentElement.inert), false);

    // Cyclic navigation pushes a fresh A instance instead of replacing C.
    await overlays.nth(2).locator(`a[data-task-id="${a.id}"]`).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 4);
    assert.equal(await page.locator('[data-testid="task-overlay"]').last().locator('#detail-title').inputValue(), 'Aufgabe A');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 3);

    // A backlink opens another level and Escape returns to the same target.
    await overlays.nth(2).locator('.backlinks-toggle').click();
    await overlays.nth(2).locator('.backlink-item', { hasText: 'Aufgabe B' }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 4);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 3);

    // Backdrop close pops exactly one level as well.
    await overlays.nth(2).evaluate((root) => root.parentElement.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 2);
    overlays = page.locator('[data-testid="task-overlay"]');
    assert.equal(await overlays.last().locator('#detail-title').inputValue(), 'Aufgabe B');

    await overlays.last().locator('[data-testid="overlay-close"]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 1);
    assert.equal(await page.locator('#detail-title').inputValue(), 'Aufgabe A');
    assert.equal(await page.locator('#overlay-root').evaluate((root) => root.inert), false);
  });
});

test('Escape closes a linked task before restoring a maximized linked project', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const target = (await alice('POST', '/api/tasks', { title: 'Projekt-Linkziel' })).data;
  await alice('POST', `/api/tasks/${target.id}/subtasks`, { title: 'Projekt-Link-Unteraufgabe' });
  const project = (await alice('POST', '/api/projects', {
    name: 'Verlinktes Projekt mit Aufgabe', description: `<p>${taskLink(target, 'Ziel öffnen')}</p>`,
  })).data;
  await alice('POST', '/api/tasks', {
    title: 'Projekt-Quelle', note: `<p><a href="#project-${project.id}" data-project-id="${project.id}">Projekt öffnen</a></p>`,
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openTask(page, 'Projekt-Quelle');
    await page.locator('[data-testid="task-overlay"] a[data-project-id]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    await page.locator('[data-el="descMax"]').click();
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((card) => card.classList.contains('maximized')), true);

    await page.locator('.project-description-editor-host a[data-task-id]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 2);
    const linkedTask = page.locator('[data-testid="task-overlay"]').last();
    await linkedTask.locator('#ov-rail .rail-item[data-sub]').click();
    await linkedTask.locator('#sub-title').waitFor();
    await page.keyboard.press('Escape');
    await linkedTask.locator('#sub-title').waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 2,
      'Escape closes the linked subtask before the linked task');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 1);
    assert.equal(await page.locator('[data-testid="project-overlay"]').isVisible(), true);
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((card) => card.classList.contains('maximized')), true,
      'Escape closes the linked task without changing the maximized linked project');

    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((card) => card.classList.contains('maximized')), false);
    await page.locator('[data-el="tasksMax"]').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-el="tasksCard"]').evaluate((card) => card.classList.contains('maximized')), false,
      'Escape also restores the linked project task card before closing the project');
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#detail-title').inputValue(), 'Projekt-Quelle');
  });
});

test('internal links: project pages, page-editor picker and return to active page', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const target = (await alice('POST', '/api/tasks', { title: 'Seitenziel', note: '' })).data;
  const project = (await alice('POST', '/api/projects', { name: 'Projekt P' })).data;
  const projectPage = (await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Seite S', content: '' })).data;
  const note = `<p><a href="#project-${project.id}" data-project-id="${project.id}">Projekt P</a> ` +
    `<a href="#page-${projectPage.id}" data-page-id="${projectPage.id}">Seite S</a></p>`;
  await alice('POST', '/api/tasks', { title: 'Aufgabe A', note });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openTask(page, 'Aufgabe A');
    await page.locator('[data-testid="task-overlay"] a[data-project-id]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="project-title"]').inputValue(), 'Projekt P');
    await page.locator('.project-desc-max:not(.project-tasks-max)').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.project-desc-card').evaluate((card) => card.classList.contains('maximized')), false,
      'Escape restores the linked project description before closing the linked project');
    assert.equal(await page.locator('[data-testid="project-overlay"]').isVisible(), true);
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#detail-title').inputValue(), 'Aufgabe A');

    await page.locator('[data-testid="task-overlay"] a[data-page-id]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid="project-overlay"] #project-history-count')?.textContent !== '…');
    assert.notEqual(await page.locator('[data-testid="project-overlay"] #project-history-count').textContent(), '0');
    await page.locator('.page-tab-row.active .page-tab', { hasText: 'Seite S' }).waitFor();
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 1);
    assert.equal(await page.locator('#overlay-root').evaluate((root) => root.inert), true);

    const projectOverlay = page.locator('[data-testid="project-overlay"]');
    assert.equal(
      await projectOverlay.locator('[data-el="backlinks"]').evaluate((panel) => panel.previousElementSibling.dataset.el),
      'history',
    );
    await projectOverlay.locator('.backlinks-toggle').click();
    await projectOverlay.locator('.backlink-item', { hasText: 'Aufgabe A' }).waitFor();

    await projectOverlay.locator('[data-testid="project-description-edit-toggle"]').click();
    const editor = projectOverlay.locator('.editor[contenteditable="true"]');
    await editor.click();
    await page.keyboard.type('Seitenziel');
    await selectText(page, '[data-testid="project-overlay"] .editor[contenteditable="true"]', 'Seitenziel');
    await projectOverlay.locator('.tb-btn[data-menu="insert"]').click();
    await projectOverlay.locator('.editor-menu [data-cmd="link-internal"]').click();
    const projects = projectOverlay.locator('.link-target-toggle', { hasText: 'PROJEKTE' });
    await projects.click();
    const pageBranch = projectOverlay.locator('.link-target-toggle', { hasText: 'Seiten' });
    await projectOverlay.locator('.link-target-toggle[aria-label^="Projekt P "]').click();
    await pageBranch.click();
    await projectOverlay.locator('button.link-target-option', { hasText: 'Seite S' }).waitFor();
    await projectOverlay.locator('.link-target-search').fill('Seitenziel');
    const option = projectOverlay.locator('.link-target-option', { hasText: 'Seitenziel' });
    await option.waitFor();
    await option.click();
    await projectOverlay.locator('.link-dialog .ok').click();
    await editor.locator(`a[data-task-id="${target.id}"]`).waitFor();

    await projectOverlay.locator('[data-testid="project-close"]').click();
    await projectOverlay.waitFor({ state: 'detached' });
    await page.waitForTimeout(400);
    const savedPage = (await alice('GET', `/api/project-pages/${projectPage.id}`)).data;
    assert.match(savedPage.content, new RegExp(`data-task-id="${target.id}"`));
    const backlinks = await alice('GET', `/api/links/backlinks?toType=task&toId=${target.id}`);
    assert.equal(backlinks.data.links[0].source.type, 'project_page');
    assert.equal(backlinks.data.links[0].source.title, 'Seite S');

    // Reopen through the page link, follow the new task link, then return to S.
    await page.locator('[data-testid="task-overlay"] a[data-page-id]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    await page.locator('.page-tab-row.active .page-tab', { hasText: 'Seite S' }).waitFor();
    await page.locator('[data-testid="project-overlay"] .editor a[data-task-id]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 2);
    assert.equal(await page.locator('[data-testid="task-overlay"]').last().locator('#detail-title').inputValue(), 'Seitenziel');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="task-overlay"]').length === 1);
    await page.locator('.page-tab-row.active .page-tab', { hasText: 'Seite S' }).waitFor();
    await page.locator('[data-testid="project-close"]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#detail-title').inputValue(), 'Aufgabe A');
  });
});

test('internal links: viewers can follow links but receive no editing UI', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
  const project = (await alice('POST', '/api/projects', { name: 'Viewer Projekt' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'viewer' });
  const target = (await alice('POST', '/api/tasks', { title: 'Viewer Ziel', projectId: project.id })).data;
  const content = `<p><a href="#task-${target.id}" data-task-id="${target.id}">Viewer Ziel</a></p>`;
  const projectPage = (await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Read only', content })).data;

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl, { username: 'bob', password: 'geheim' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Viewer Projekt' }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    await page.locator(`[data-testid="page-tab"][data-page-id="${projectPage.id}"]`).click();
    const editor = page.locator('[data-testid="project-overlay"] .editor');
    assert.equal(await editor.getAttribute('contenteditable'), 'false');
    await editor.locator(`a[data-task-id="${target.id}"]`).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.locator('#detail-title').inputValue(), 'Viewer Ziel');
    assert.equal(await page.locator('[data-testid="task-overlay"]').evaluate((root) => root.parentElement.classList.contains('task-read-only')), true);
    assert.equal(await page.locator('#editor-wrap .editor').getAttribute('contenteditable'), 'false');
    await page.locator('[data-testid="overlay-close"]').click();
    await page.locator('[data-testid="task-overlay"]').waitFor({ state: 'detached' });
    await page.locator('[data-testid="project-overlay"]').waitFor();
  });
});
