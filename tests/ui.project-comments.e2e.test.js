'use strict';

/** Browser checks for project comment capabilities and failed deletes. */
const test = require('node:test');
const { assert, startTestServer, createCookieClient, withPage, loginInBrowser } = require('./helpers/e2e-ui');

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
