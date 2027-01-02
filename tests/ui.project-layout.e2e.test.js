'use strict';

/**
 * Project rail and responsive layout browser E2E.
 */
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { createCookieClient } = require('./helpers/test-server');
const {
  assert, startTestServer, withPage, setupAlice, login, openProject, closeProject,
  measureProject,
} = require('./helpers/project-layout-e2e');

test('UI E2E: many page tabs scroll inside the reserved description height', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Viele Projektseiten' })).data;
  await alice('POST', '/api/tasks', { title: 'Eine Aufgabe', list: 'inbox', projectId: project.id });
  for (let index = 1; index <= 18; index++) {
    await alice('POST', `/api/projects/${project.id}/pages`, {
      title: `Längerer Seitentitel ${index}`, content: '',
    });
  }

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, project.name);
    const surfaces = await page.locator('.pages-shell').evaluate((shell) => {
      const read = () => ['.pages-rail', '.pages-title', '.pages-editor .editor'].map((selector) =>
        getComputedStyle(shell.querySelector(selector)).backgroundColor);
      const wasDark = document.body.classList.contains('dark'); document.body.classList.remove('dark'); const light = read();
      document.body.classList.add('dark'); const dark = read();
      document.body.classList.toggle('dark', wasDark); return [light, dark];
    });
    for (const [rail, title, editor] of surfaces) { assert.equal(rail, title); assert.notEqual(rail, editor); }
    assert.notEqual(surfaces[0][0], surfaces[1][0]);
    const sizes = await page.evaluate(() => {
      const scroll = document.querySelector('.project-scroll');
      const description = document.querySelector('[data-el="descCard"]');
      const railList = document.querySelector('.pages-list');
      return {
        available: scroll.clientHeight,
        description: description.getBoundingClientRect().height,
        railClient: railList.clientHeight,
        railContent: railList.scrollHeight,
      };
    });
    assert.ok(sizes.railContent > sizes.railClient, 'many pages scroll inside their rail');
    assert.ok(sizes.description >= sizes.available / 3 - 1,
      `page rail reserves at least one third for the description (${sizes.description}/${sizes.available})`);
  });
});

test('UI E2E: centered description edit action keeps clear space and the header still collapses', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', {
    name: 'Kompakter Beschreibungskopf', description: '<p>Eine kurze Beschreibung.</p>',
  })).data;

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, project.name);
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    await page.setViewportSize({ width: 600, height: 800 });
    const geometry = await page.locator('.project-desc-head').evaluate((head) => {
      const bounds = (selector) => {
        const { left, right } = head.querySelector(selector).getBoundingClientRect();
        return { left, right };
      };
      return { title: bounds('.project-desc-toggle'), edit: bounds('.project-desc-edit'), max: bounds('.project-desc-max') };
    });
    assert.ok(geometry.title.right <= geometry.edit.left + 1 && geometry.edit.right <= geometry.max.left + 1,
      `the centered action has its own column in a narrow header: ${JSON.stringify(geometry)}`);
    const head = page.locator('.project-desc-head');
    const headBox = await head.boundingBox();
    await head.click({ position: { x: headBox.width * 0.75, y: headBox.height / 2 } });
    assert.equal(await page.locator('.project-desc-card').evaluate((card) => card.classList.contains('collapsed')), true,
      'clicking header space beside Edit still collapses the description');
    await head.click({ position: { x: headBox.width * 0.75, y: headBox.height / 2 } });
    assert.equal(await page.locator('.project-desc-card').evaluate((card) => card.classList.contains('collapsed')), false);
  });
});

test('UI E2E: delayed page creation updates a reopened overlay without mounting into the old one', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Wieder geöffnet', description: '<p>Text</p>' })).data;

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, project.name);
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    let startRequest;
    let releaseRequest;
    const started = new Promise((resolve) => { startRequest = resolve; });
    const held = new Promise((resolve) => { releaseRequest = resolve; });
    await page.route(`**/api/projects/${project.id}/pages`, async (route) => {
      if (route.request().method() === 'POST') {
        startRequest();
        await held;
      }
      await route.continue();
    });
    await page.locator('[data-testid="project-page-add"]').click();
    await started;
    await page.locator('[data-testid="project-close"]').click();
    await openProject(page, project.name);
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    assert.equal(await page.locator('[data-testid="project-page-add"]').isDisabled(), true,
      'reopening the same project cannot start a second page create');
    const response = page.waitForResponse((result) =>
      result.url().includes(`/api/projects/${project.id}/pages`) && result.request().method() === 'POST');
    releaseRequest();
    await response;
    await page.locator('.pages-shell').waitFor();
    await page.unroute(`**/api/projects/${project.id}/pages`);
    assert.equal(await page.locator('.pages-shell').count(), 1);
    assert.equal(await page.locator('.pages-editor .project-description-search-wrap').count(), 1);
    assert.equal((await alice('GET', `/api/projects/${project.id}/pages`)).data.pages.length, 1);
  });
});

test('UI E2E: linked overlays share pending page creation state and refresh together', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Verknüpftes Projekt' })).data;
  await alice('PATCH', `/api/projects/${project.id}`, {
    description: `<p><a href="#project-${project.id}" data-project-id="${project.id}">Projekt erneut öffnen</a></p>`,
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, project.name);
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    await page.locator('.project-description-editor-host .editor a[data-project-id]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="project-overlay"]').length === 2);
    const base = page.locator('[data-testid="project-overlay"]').first();
    const top = page.locator('[data-testid="project-overlay"]').last();
    await top.locator('[data-testid="project-description-edit-toggle"]').click();
    assert.equal(await base.locator('[data-testid="project-page-add"]').isDisabled(), false,
      'the underlying linked overlay is editable before the request starts');
    let startRequest;
    let releaseRequest;
    const started = new Promise((resolve) => { startRequest = resolve; });
    const held = new Promise((resolve) => { releaseRequest = resolve; });
    await page.route(`**/api/projects/${project.id}/pages`, async (route) => {
      if (route.request().method() === 'POST') {
        startRequest();
        await held;
      }
      await route.continue();
    });
    await top.locator('[data-testid="project-page-add"]').click();
    await started;
    assert.equal(await base.locator('[data-testid="project-page-add"]').isDisabled(), true,
    'the underlying linked overlay sees the pending create');
    const response = page.waitForResponse((result) =>
      result.url().includes(`/api/projects/${project.id}/pages`) && result.request().method() === 'POST');
    releaseRequest();
    await response;
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="project-overlay"]')]
      .every((overlay) => overlay.querySelector('.pages-shell')));
    assert.equal(await page.locator('[data-testid="project-overlay"] .pages-shell').count(), 2);
    await page.unroute(`**/api/projects/${project.id}/pages`);
  });
});

test('UI E2E: a refreshed page is not duplicated when its create response arrives late', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Verspätete Seitenantwort', description: '<p>Text</p>' })).data;

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, project.name);
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    let serverCommitted;
    let releaseResponse;
    const committed = new Promise((resolve) => { serverCommitted = resolve; });
    const held = new Promise((resolve) => { releaseResponse = resolve; });
    await page.route(`**/api/projects/${project.id}/pages`, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await route.fetch();
      serverCommitted();
      await held;
      await route.fulfill({ response });
    });
    await page.locator('[data-testid="project-page-add"]').click();
    await committed;
    const refresh = page.waitForResponse((response) =>
      response.url().includes('/api/state') && response.request().method() === 'GET');
    await alice('PATCH', `/api/projects/${project.id}`, { name: 'Verspätete Seitenantwort aktualisiert' });
    await refresh;
    await page.locator('.pages-shell').waitFor();
    const pageId = await page.locator('.page-tab-row').getAttribute('data-page-id');
    releaseResponse();
    await page.waitForResponse((response) =>
      response.url().includes(`/api/projects/${project.id}/pages`) && response.request().method() === 'POST');
    await page.waitForTimeout(100);
    assert.deepEqual(await page.locator('.page-tab-row').evaluateAll((rows) => rows.map((row) => row.dataset.pageId)), [pageId]);
    await page.unroute(`**/api/projects/${project.id}/pages`);
  });
});

test('UI E2E: image-only legacy project descriptions load for non-owner members', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Bildbeschreibung' })).data;
  await srv.store.createUser({ username: 'roland', password: 'geheim' });
  assert.equal((await alice('POST', `/api/projects/${project.id}/members`, {
    username: 'roland', role: 'viewer',
  })).status, 201);
  const owner = await srv.store.getUserByUsername('alice');
  const attachmentId = 'legacy-project-description-image';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  await srv.db.query(
    'INSERT INTO attachments (id, user_id, filename, mime, data, created_at) VALUES ($1, $2, $3, $4, $5, NOW())',
    [attachmentId, owner.id, 'project.png', 'image/png', png]
  );
  await srv.db.query('UPDATE projects SET description = $1 WHERE id = $2', [
    `<p><img src="/api/attachments/${attachmentId}"></p>`, project.id,
  ]);
  const migrate = require('../server/db/migrations/024_project_description_attachments');
  await srv.db.transaction((tx) => migrate(tx));
  await srv.db.query('ALTER TABLE attachments DROP CONSTRAINT attachments_image_dimensions_check');
  await srv.db.query('ALTER TABLE attachments DROP COLUMN width, DROP COLUMN height');
  await srv.db.query("DELETE FROM schema_migrations WHERE id = '025_attachment_image_dimensions'");
  const dimensionsMigration = require('../server/db/migrations/025_attachment_image_dimensions');
  await srv.db.transaction((tx) => dimensionsMigration(tx));
  const migratedDescription = await srv.db.query('SELECT description FROM projects WHERE id = $1', [project.id]);
  assert.match(migratedDescription.rows[0].description, /width="1" height="1"/);
  assert.equal((await alice('GET', `/api/attachments/${attachmentId}`)).status, 404);

  const viewerClient = createCookieClient(srv.baseUrl);
  assert.equal((await viewerClient('POST', '/api/auth/login', { username: 'roland', password: 'geheim' })).status, 200);
  const viewerProjects = (await viewerClient('GET', '/api/projects')).data.projects;
  assert.equal(viewerProjects.find((item) => item.id === project.id)?.capabilities?.updateDescription, false);

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, project.name);
    const image = page.locator('[data-testid="project-description"] .editor img');
    assert.equal(await image.getAttribute('width'), '1');
    assert.equal(await image.getAttribute('height'), '1');
    await page.waitForFunction(() => {
      const card = document.querySelector('[data-el="descCard"]');
      const img = document.querySelector('[data-testid="project-description"] .editor img');
      return !!img && img.complete && img.naturalWidth > 0 && !card?.classList.contains('collapsed');
    });
    await page.locator('[data-testid="project-description"] .editor').evaluate((editor) => editor.blur());
    await page.waitForTimeout(700);
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((card) => card.classList.contains('collapsed')), false);
    await page.locator('[data-testid="project-close"]').click();
    await openProject(page, project.name);
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((card) => card.classList.contains('collapsed')), false);
    await page.waitForFunction(() => {
      const img = document.querySelector('[data-testid="project-description"] .editor img');
      return !!img && img.complete && img.naturalWidth > 0;
    });
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl, { username: 'roland', password: 'geheim' });
    await openProject(page, project.name);
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((card) => card.classList.contains('collapsed')), false);
    assert.equal(await page.locator('[data-testid="project-description"] .editor').getAttribute('contenteditable'), 'false');
    await page.waitForFunction(() => {
      const img = document.querySelector('[data-testid="project-description"] .editor img');
      return !!img && img.complete && img.naturalWidth > 0;
    });
    await page.locator('[data-testid="project-description"] .editor img').click();
    assert.equal(await page.locator('.img-handle').count(), 0);
    await page.locator('[data-testid="project-description"] .editor img').dblclick();
    assert.equal(await page.locator('.alt-pop').count(), 0);
  });
});

test('UI E2E: owner-only project actions disappear after ownership handoff', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Owner Übergabe' })).data;
  await srv.store.createUser({ username: 'roland', password: 'geheim' });
  const memberId = (await srv.store.getUserByUsername('roland')).id;
  const ownerId = (await srv.store.getUserByUsername('alice')).id;
  assert.equal((await alice('POST', `/api/projects/${project.id}/members`, {
    username: 'roland', role: 'viewer',
  })).status, 201);

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, project.name);
    await page.locator('.project-more summary').click();
    await page.locator('[data-testid="project-title"]').click();
    await page.waitForFunction(() => document.querySelector('.project-more')?.open === false);
    await page.locator('.project-more summary').click();
    for (const action of ['project-complete', 'project-share', 'project-archive', 'project-delete']) {
      assert.equal(await page.locator(`[data-testid="${action}"]`).isVisible(), true);
    }

    assert.equal((await alice('PATCH', `/api/projects/${project.id}/members/${memberId}`, { role: 'owner' })).status, 200);
    assert.equal((await alice('PATCH', `/api/projects/${project.id}/members/${ownerId}`, { role: 'viewer' })).status, 200);
    await page.waitForFunction(() => document.querySelector('.project-more')?.hidden);
    await page.waitForFunction(() => [
      'project-complete', 'project-share', 'project-archive', 'project-delete',
    ].every((name) => document.querySelector(`[data-testid="${name}"]`)?.hidden));
    assert.equal(await page.locator('[data-testid="project-content-search"]').isVisible(), true);
  });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl, { username: 'roland', password: 'geheim' });
    await openProject(page, project.name);
    await page.locator('.project-more summary').click();
    for (const action of ['project-share', 'project-archive', 'project-delete']) {
      assert.equal(await page.locator(`[data-testid="${action}"]`).isVisible(), true);
    }
    assert.equal(await page.locator('[data-testid="project-content-search"]').isVisible(), true);
  });
});

test('UI E2E: Project layout — short/empty description header toggle, single vs many tasks', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const kurz = (await alice('POST', '/api/projects', { name: 'Kurz', description: '<p>Kurze Beschreibung</p>' })).data;
  await alice('POST', '/api/tasks', { title: 'Einzige Aufgabe', list: 'inbox', projectId: kurz.id });
  const viele = (await alice('POST', '/api/projects', { name: 'KurzViele', description: '<p>Kurz</p>' })).data;
  for (let i = 1; i <= 20; i++) {
    await alice('POST', '/api/tasks', { title: `Kurzaufgabe ${i}`, list: 'inbox', projectId: viele.id });
  }
  await alice('POST', '/api/projects', { name: 'Leerprojekt' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);

    // Short description + single task: description stays compact, tasks take the
    // remaining space, and a single task needs no inner scrollbar.
    await openProject(page, 'Kurz');
    const one = await measureProject(page);
    assert.equal(one.desc.collapsed, false);
    assert.equal(one.desc.isLong, false);
    assert.ok(one.desc.rect.h >= one.scroll.clientH / 3 - 1 && one.desc.rect.h < 300,
      `short description should reserve a third without becoming long (${one.desc.rect.h} of ${one.scroll.clientH})`);
    assert.ok(one.tasks.rect.h > one.desc.rect.h + 80,
      `tasks should use remaining height (desc ${one.desc.rect.h}, tasks ${one.tasks.rect.h})`);
    assert.ok(one.scroll.scrollH <= one.scroll.clientH + 1, 'outer scroll must stay quiet with one task');
    assert.equal(one.box.overflowY, 'auto');
    assert.ok(one.box.scrollH <= one.box.clientH + 1,
      `one task must not show a tasks scrollbar (scrollH ${one.box.scrollH}, clientH ${one.box.clientH})`);

    // Project journal comments: collapsed by default, toggle expands/collapses.
    assert.equal(one.comments.collapsed, true);
    assert.equal(one.comments.bodyDisplay, 'none');
    await page.locator('#project-comments-toggle').click();
    assert.equal(await page.locator('[data-el="comments"]').evaluate((el) => el.classList.contains('collapsed')), false);
    assert.notEqual(
      await page.locator('[data-el="comments"] .c-body').evaluate((el) => getComputedStyle(el).display),
      'none'
    );
    await page.locator('#project-comments-toggle').click();
    assert.equal(await page.locator('[data-el="comments"]').evaluate((el) => el.classList.contains('collapsed')), true);
    await closeProject(page);

    // Short description + many tasks: still no outer scrollbar, tasks scroll inside.
    await openProject(page, 'KurzViele');
    const many = await measureProject(page);
    assert.equal(many.desc.isLong, false);
    assert.ok(many.scroll.scrollH <= many.scroll.clientH + 1, 'outer scroll must stay quiet with many tasks');
    assert.equal(many.box.overflowY, 'auto');
    assert.ok(many.box.scrollH > many.box.clientH, 'many tasks need their own internal scrollbar');
    await closeProject(page);

    // Only the header toggles the empty description; editor blur leaves it open.
    await openProject(page, 'Leerprojekt');
    const empty = await measureProject(page);
    assert.equal(empty.desc.collapsed, true);
    assert.equal(empty.desc.bodyDisplay, 'none');
    assert.equal(await page.locator('[data-el="descToggle"]').getAttribute('aria-expanded'), 'false');
    await page.locator('[data-el="descToggle"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-el="descCard"]')?.classList.contains('collapsed'));
    const editor = page.locator('[data-testid="project-description"] .editor');
    await editor.click();
    await page.locator('[data-el="descToggle"]').click();
    await page.waitForFunction(() => document.querySelector('[data-el="descCard"]')?.classList.contains('collapsed'));
    assert.equal(await page.locator('[data-el="descToggle"]').getAttribute('aria-expanded'), 'false');
    await page.locator('[data-el="descToggle"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-el="descCard"]')?.classList.contains('collapsed'));
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    await page.locator('[data-testid="project-quick-add"]').click();
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((el) => el.classList.contains('collapsed')), false);

    // Non-empty description stays open after blur (and saves).
    await editor.fill('Bleibt sichtbar');
    await page.locator('[data-testid="project-quick-add"]').click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((el) => el.classList.contains('collapsed')), false);
    await page.waitForTimeout(700);
    const saved = (await alice('GET', '/api/state')).data.projects.find((p) => p.name === 'Leerprojekt');
    assert.match(saved.description, /Bleibt sichtbar/);
  });
});
