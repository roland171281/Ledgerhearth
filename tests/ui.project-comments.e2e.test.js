'use strict';

/** Browser checks for project comment capabilities and failed deletes. */
const test = require('node:test');
const { assert, startTestServer, createCookieClient, withPage, loginInBrowser } = require('./helpers/e2e-ui');

test('UI E2E: project owner sees policy-gated task delete, comment and history controls', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await createOwner(srv);
  const editor = await srv.store.createUser({ username: 'editor', password: 'secret' });
  await srv.store.createUser({ username: 'viewer', password: 'secret' });
  const project = (await owner('POST', '/api/projects', { name: 'Task capabilities' })).data;
  await owner('POST', `/api/projects/${project.id}/members`, { username: editor.username, role: 'editor' });
  await owner('POST', `/api/projects/${project.id}/members`, { username: 'viewer', role: 'viewer' });
  const editorClient = createCookieClient(srv.baseUrl);
  await editorClient('POST', '/api/auth/login', { username: 'editor', password: 'secret' });
  const task = (await editorClient('POST', '/api/tasks', { title: 'Editors task', projectId: project.id })).data;
  await editorClient('PATCH', `/api/tasks/${task.id}`, { title: 'Editors task with history' });
  await editorClient('POST', `/api/tasks/${task.id}/comments`, { text: 'Editors comment' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'owner', password: 'secret' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Task capabilities' }).click();
    await page.locator('.project-mini-task .t', { hasText: 'Editors task' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="overlay-delete"]').isVisible(), false);
    await page.locator('#ov-comments #c-toggle').click();
    assert.equal(await page.locator('#ov-comments > #c-body > .c-input-row').isVisible(), true);
    assert.equal(await page.locator('.comment-edit-btn, .mini-x').count(), 0);
    await page.locator('#h-toggle').click();
    await page.locator('#h-list .h-item').first().waitFor();
    assert.equal(await page.locator('#h-list button', { hasText: 'Wiederherstellen' }).count(), 0);
    await page.locator('#h-list button', { hasText: 'Ansehen' }).last().click();
    await page.locator('#rev-restore').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#rev-restore').isHidden(), true);
  });
  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'viewer', password: 'secret' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Task capabilities' }).click();
    await page.locator('.project-mini-task .t', { hasText: 'Editors task' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="overlay-delete"]').isVisible(), false);
    await page.locator('#ov-comments #c-toggle').click();
    assert.equal(await page.locator('#ov-comments > #c-body > .c-input-row').isVisible(), false);
    assert.equal(await page.locator('.comment-edit-btn, .mini-x').count(), 0);
  });
});

test('UI E2E: only the task owner sees the detach option', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await createOwner(srv);
  await srv.store.createUser({ username: 'editor', password: 'secret' });
  const project = (await owner('POST', '/api/projects', { name: 'Detach controls' })).data;
  await owner('POST', `/api/projects/${project.id}/members`, { username: 'editor', role: 'editor' });
  await owner('POST', '/api/tasks', { title: 'Owned task', projectId: project.id });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'editor', password: 'secret' });
    await openProject(page, 'Detach controls');
    await page.locator('.project-mini-task .t', { hasText: 'Owned task' }).click();
    await page.locator('#f-project-trigger').click();
    const options = await page.locator('#f-project-menu .field-option-label').allTextContents();
    assert.equal(options.includes('Kein Projekt'), false);
    assert.equal(await page.locator('#f-owner-field').isVisible(), true);
  });
  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'owner', password: 'secret' });
    await openProject(page, 'Detach controls');
    await page.locator('.project-mini-task .t', { hasText: 'Owned task' }).click();
    await page.locator('#f-project-trigger').click();
    const options = await page.locator('#f-project-menu .field-option-label').allTextContents();
    assert.equal(options.includes('Kein Projekt'), true);
  });
});

test('UI E2E: task move options exclude viewer-only destination projects', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await createOwner(srv);
  await srv.store.createUser({ username: 'member', password: 'secret' });
  const source = (await owner('POST', '/api/projects', { name: 'Move source' })).data;
  const destination = (await owner('POST', '/api/projects', { name: 'Viewer destination' })).data;
  await owner('POST', `/api/projects/${source.id}/members`, { username: 'member', role: 'editor' });
  await owner('POST', `/api/projects/${destination.id}/members`, { username: 'member', role: 'viewer' });
  const member = createCookieClient(srv.baseUrl);
  await member('POST', '/api/auth/login', { username: 'member', password: 'secret' });
  await member('POST', '/api/tasks', { title: 'Movable task', projectId: source.id });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'member', password: 'secret' });
    await openProject(page, 'Move source');
    await page.locator('.project-mini-task .t', { hasText: 'Movable task' }).click();
    await page.locator('#f-project-trigger').click();
    const options = await page.locator('#f-project-menu .field-option-label').allTextContents();
    assert.equal(options.includes('Viewer destination'), false);
  });
});

test('UI E2E: viewers can add project comments without mutation controls', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await createOwner(srv);
  await srv.store.createUser({ username: 'viewer', password: 'secret' });
  const project = (await owner('POST', '/api/projects', { name: 'Viewer comments' })).data;
  await owner('POST', `/api/projects/${project.id}/members`, { username: 'viewer', role: 'viewer' });
  await owner('POST', `/api/projects/${project.id}/comments`, { text: 'Owner comment' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'viewer', password: 'secret' });
    await openProject(page, 'Viewer comments');
    await page.locator('#project-comments-toggle').click();
    assert.equal(await page.locator('#project-comments-input').isVisible(), true);
    assert.equal(await page.locator('#project-comments-add').isVisible(), true);
    assert.equal(await page.locator('.c-item .comment-edit-btn, .c-item .mini-x').count(), 0);
    await page.locator('#project-comments-input').fill('Viewer comment');
    await page.locator('#project-comments-input').press('Enter');
    await page.locator('#project-comments-list .c-item', { hasText: 'Viewer comment' }).waitFor();
    assert.equal(await page.locator('.c-item .comment-edit-btn, .c-item .mini-x').count(), 0);
  });
});

test('UI E2E: task author can immediately edit and delete an optimistic comment', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await createOwner(srv);
  const project = (await owner('POST', '/api/projects', { name: 'Optimistic task comment' })).data;
  const task = (await owner('POST', '/api/tasks', { title: 'Comment task', projectId: project.id })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'owner', password: 'secret' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Optimistic task comment' }).click();
    await page.locator('.project-mini-task .t', { hasText: 'Comment task' }).click();
    await page.locator('#ov-comments #c-toggle').click();
    await page.locator('#ov-comments #c-input').fill('New task comment');
    const created = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().includes(`/api/tasks/${task.id}/comments`) && response.status() === 201);
    await page.locator('#ov-comments #c-add').click();
    await created;
    const comment = page.locator('#ov-comments .c-item');
    await comment.locator('.comment-edit-btn').waitFor();
    await comment.locator('.comment-edit-btn').click();
    const input = comment.locator('.comment-edit-input');
    await input.fill('Edited task comment');
    const updated = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().includes('/api/comments/') && response.status() === 200);
    await input.press('Enter');
    await updated;
    const edited = page.locator('#ov-comments .c-item', { hasText: 'Edited task comment' });
    await edited.locator('.mini-x').waitFor();
    const deleted = page.waitForResponse((response) => response.request().method() === 'DELETE' && response.url().includes('/api/comments/') && response.status() === 200);
    await edited.locator('.mini-x').click();
    await deleted;
    await edited.waitFor({ state: 'detached' });
  });
  const comments = await srv.db.query('SELECT id FROM comments WHERE task_id = $1', [task.id]);
  assert.deepEqual(comments.rows, []);
});

test('UI E2E: new task draft stays editable before and after creation', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await createOwner(srv);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'owner', password: 'secret' });
    await page.locator('#new-task-btn').click();
    const title = page.locator('#detail-title');
    await title.waitFor();
    assert.equal(await title.isEditable(), true);
    await page.locator('#ov-comments #c-toggle').click();
    assert.equal(await page.locator('#ov-comments .c-input-row').isVisible(), true);
    const created = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/api/tasks') && response.status() === 201);
    await title.fill('Draft created locally');
    await created;
    assert.equal(await title.isEditable(), true);
    assert.equal(await page.locator('#ov-comments .c-input-row').isVisible(), true);
    assert.equal(await page.locator('[data-testid="overlay-delete"]').isVisible(), true);
  });
});

test('UI E2E: failed project comment deletion keeps the visible comment', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = await createOwner(srv);
  const project = (await owner('POST', '/api/projects', { name: 'Delete failure' })).data;
  await owner('POST', `/api/projects/${project.id}/comments`, { text: 'Still here' });

  await withPage(t, async (page) => {
    await page.route('**/api/project-comments/*', async (route) => {
      if (route.request().method() === 'DELETE') {
        await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'FORBIDDEN' }) });
      } else await route.continue();
    });
    await loginInBrowser(page, srv.baseUrl, { username: 'owner', password: 'secret' });
    await openProject(page, 'Delete failure');
    await page.locator('#project-comments-toggle').click();
    const comment = page.locator('.c-item', { hasText: 'Still here' });
    const failedDelete = page.waitForResponse((response) => response.request().method() === 'DELETE' && response.status() === 403);
    await comment.locator('.mini-x').click();
    await failedDelete;
    await comment.waitFor();
    assert.equal(await comment.locator('.mini-x').isEnabled(), true);
  }, { allowStatuses: [403] });
});

async function createOwner(srv) {
  const owner = createCookieClient(srv.baseUrl);
  await owner('POST', '/api/auth/setup', { username: 'owner', password: 'secret' });
  return owner;
}

async function openProject(page, name) {
  await page.locator('[data-testid="nav-projects"]').click();
  await page.locator('[data-testid="project-row"]', { hasText: name }).click();
  await page.locator('[data-testid="project-overlay"]').waitFor();
}
