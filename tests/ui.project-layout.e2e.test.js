'use strict';

/**
 * project layout browser E2E (part 1/2).
 */
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { createCookieClient } = require('./helpers/test-server');
const {
  assert, startTestServer, withPage, setupAlice, login, openProject, closeProject,
  longDescription, measureProject,
} = require('./helpers/project-layout-e2e');

test('UI E2E: Project layout — long description and tasks split height 50/50, inner scrollbars only', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Langprojekt', description: longDescription(24) })).data;
  for (let i = 1; i <= 20; i++) {
    await alice('POST', '/api/tasks', { title: `Aufgabe ${i}`, list: 'inbox', projectId: project.id });
  }
  await alice('POST', `/api/projects/${project.id}/comments`, { text: 'Projektnotiz' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, 'Langprojekt');
    await page.waitForFunction(() => document.querySelector('[data-el="descCard"]')?.classList.contains('is-long'));

    const initial = await measureProject(page);
    // Title pill stretches across the header right up to the members panel.
    const header = await page.evaluate(() => {
      const title = document.querySelector('.project-title-pill').getBoundingClientRect();
      const block = document.querySelector('.project-title-block').getBoundingClientRect();
      const members = document.querySelector('[data-el="membersPanel"]')?.getBoundingClientRect();
      return { title: { left: title.left, right: title.right, width: title.width }, blockWidth: block.width, members: members && { left: members.left, right: members.right } };
    });
    assert.ok(header.members, 'project header must contain a members panel');
    assert.ok(Math.abs(header.title.width - header.blockWidth) <= 1,
      `title pill should fill its block (${header.title.width} vs ${header.blockWidth})`);
    assert.ok(header.members.left - header.title.right >= 0 && header.members.left - header.title.right <= 12,
      `title pill should extend up to members panel (gap ${header.members.left - header.title.right})`);
    assert.equal(initial.desc.collapsed, false);
    assert.equal(initial.desc.isLong, true);
    const sectionHeaders = await page.evaluate(() => ({
      descriptionSurface: (() => {
        const existingHead = document.querySelector('.pages-rail-head');
        const head = existingHead || document.createElement('div');
        if (!existingHead) {
          head.className = 'pages-rail-head';
          document.body.append(head);
        }
        const color = getComputedStyle(head).backgroundColor;
        if (!existingHead) head.remove();
        return color;
      })(),
      description: document.querySelector('.project-desc-head').getBoundingClientRect().height,
      tasks: document.querySelector('[data-el="tasksHead"]').getBoundingClientRect().height,
      descriptionHeadBackground: getComputedStyle(document.querySelector('.project-desc-head')).backgroundColor,
      taskCountExists: !!document.querySelector('[data-el="taskCount"]'),
      tasksBackground: getComputedStyle(document.querySelector('[data-el="tasksHead"]')).backgroundColor,
      expectedTasksBackground: getComputedStyle(document.querySelector('[data-el="tasksCard"]')).backgroundColor,
      tasksBottomBorder: getComputedStyle(document.querySelector('[data-el="tasksHead"]')).borderBottomWidth,
      descriptionFontSize: getComputedStyle(document.querySelector('.project-desc-toggle')).fontSize,
      tasksFontSize: getComputedStyle(document.querySelector('[data-el="tasksHead"] h3')).fontSize,
      tasksTitleColor: getComputedStyle(document.querySelector('[data-el="tasksHead"] h3')).color,
      expectedTasksTitleColor: (() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--text)';
        document.querySelector('[data-el="tasksCard"]').append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      })(),
      tasksTitleHasIcon: !!document.querySelector('[data-el="tasksHead"] h3 .section-icon'),
      highContrastTheme: (() => {
        const wasDark = document.body.classList.contains('dark');
        const theme = document.body.dataset.theme;
        document.body.classList.remove('dark');
        document.body.dataset.theme = 'contrast';
        const head = document.querySelector('[data-el="tasksHead"]');
        const style = getComputedStyle(head);
        const result = {
          background: style.backgroundColor,
          title: getComputedStyle(head.querySelector('h3')).color,
          chevron: getComputedStyle(head.querySelector('.dc-chev')).color,
          progress: getComputedStyle(head.querySelector('.project-meta')).color,
          maximize: getComputedStyle(head.querySelector('.project-tasks-max')).color,
        };
        if (theme) document.body.dataset.theme = theme;
        else delete document.body.dataset.theme;
        document.body.classList.toggle('dark', wasDark);
        return result;
      })(),
      themeSurfaces: (() => {
        const body = document.body;
        const originalTheme = body.dataset.theme;
        const wasDark = body.classList.contains('dark');
        return ['light', 'warm', 'ozean', 'wald', 'rose', 'contrast', 'dark', 'nord', 'mitternacht'].map((theme) => {
          body.dataset.theme = theme;
          body.classList.toggle('dark', ['dark', 'nord', 'mitternacht'].includes(theme));
          const card = document.querySelector('[data-el="tasksCard"]');
          const head = document.querySelector('[data-el="tasksHead"]');
          const token = document.createElement('span');
          token.style.backgroundColor = 'var(--dc-work-bg)';
          card.append(token);
          const rawBackground = getComputedStyle(token).backgroundColor;
          token.remove();
          return {
            theme,
            rawBackground,
            cardBackground: getComputedStyle(card).backgroundColor,
            headBackground: getComputedStyle(head).backgroundColor,
            descriptionBackground: (() => {
              const existingHead = document.querySelector('.pages-rail-head');
              const railHead = existingHead || document.createElement('div');
              if (!existingHead) {
                railHead.className = 'pages-rail-head';
                document.body.append(railHead);
              }
              const color = getComputedStyle(railHead).backgroundColor;
              if (!existingHead) railHead.remove();
              return color;
            })(),
            descriptionHeadBackground: getComputedStyle(document.querySelector('.project-desc-head')).backgroundColor,
          };
        }).map((style) => {
          if (originalTheme) body.dataset.theme = originalTheme;
          else delete body.dataset.theme;
          body.classList.toggle('dark', wasDark);
          return style;
        });
      })(),
    }));
    assert.ok(Math.abs(sectionHeaders.description - sectionHeaders.tasks) <= 1,
      `description (${sectionHeaders.description}px) and tasks (${sectionHeaders.tasks}px) headers should match`);
    assert.equal(sectionHeaders.taskCountExists, false, 'the small total-task count is omitted from the header');
    assert.equal(sectionHeaders.descriptionHeadBackground, sectionHeaders.descriptionSurface,
      'description bar matches the description surface');
    assert.equal(sectionHeaders.tasksBackground, sectionHeaders.expectedTasksBackground,
      'the tasks header matches the task surface');
    assert.equal(sectionHeaders.tasksBottomBorder, '0px', 'the tasks header has no horizontal divider');
    assert.equal(sectionHeaders.tasksTitleColor, sectionHeaders.expectedTasksTitleColor,
      'the tasks title uses the existing theme foreground');
    assert.deepEqual(sectionHeaders.highContrastTheme, {
      background: 'rgb(255, 255, 255)', title: 'rgb(0, 0, 0)', chevron: 'rgb(34, 34, 34)',
      progress: 'rgb(34, 34, 34)', maximize: 'rgb(34, 34, 34)',
    }, 'the original high-contrast theme background and readable foregrounds remain intact');
    for (const style of sectionHeaders.themeSurfaces) {
      const lightTheme = ['light', 'warm', 'ozean', 'wald', 'rose'].includes(style.theme);
      assert.equal(style.cardBackground !== style.rawBackground, lightTheme,
        `${style.theme} background contrast adjustment matches its light/dark mode`);
      assert.equal(style.headBackground, style.cardBackground,
        `${style.theme} project task header remains continuous with the card`);
      assert.equal(style.descriptionHeadBackground, style.descriptionBackground,
        `${style.theme} description header matches the description surface`);
    }
    assert.equal(sectionHeaders.tasksTitleHasIcon, false, 'the tasks title has no leading icon');
    assert.equal(sectionHeaders.descriptionFontSize, sectionHeaders.tasksFontSize,
      'description title matches the tasks title size');
    await page.locator('.project-desc-toggle').hover();
    assert.equal(await page.locator('.project-desc-toggle').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)',
      'description bar has no hover highlight');
    await page.locator('[data-el="tasksHead"]').hover();
    assert.equal(await page.locator('[data-el="tasksHead"]').evaluate((el) => getComputedStyle(el).filter), 'none',
      'tasks bar has no hover highlight');
    assert.equal(initial.scroll.overflowY, 'auto');
    assert.ok(initial.scroll.scrollH <= initial.scroll.clientH + 1,
      `outer project scroll must not appear (scrollH ${initial.scroll.scrollH}, clientH ${initial.scroll.clientH})`);
    // Long descriptions split the available height evenly with the tasks card.
    assert.ok(initial.desc.rect.h > 150, `description card should be tall, got ${initial.desc.rect.h}`);
    assert.ok(initial.tasks.rect.h > 150, `tasks card should be tall, got ${initial.tasks.rect.h}`);
    assert.ok(initial.desc.rect.h >= initial.scroll.clientH / 3 - 1,
      `description should reserve one third (${initial.desc.rect.h} of ${initial.scroll.clientH})`);
    assert.ok(Math.abs(initial.desc.rect.h - initial.tasks.rect.h) <= 6,
      `description (${initial.desc.rect.h}) and tasks (${initial.tasks.rect.h}) should share height ~50/50`);
    // The 20 tasks overflow inside the tasks card (own scrollbar), not the page.
    assert.equal(initial.box.overflowY, 'auto');
    assert.ok(initial.box.clientH > 40, `tasks list must stay usable, got ${initial.box.clientH}`);
    assert.ok(initial.box.scrollH > initial.box.clientH, 'many tasks must scroll inside the tasks box');

    // Journal comments/history are collapsed by default and take no body height.
    assert.equal(initial.comments.collapsed, true);
    assert.equal(initial.comments.bodyDisplay, 'none');
    assert.equal(initial.history.collapsed, true);
    assert.equal(initial.history.bodyDisplay, 'none');

    // Maximize tasks: fixed overlay fills the viewport, body + list grow, label flips.
    const normalH = initial.tasks.rect.h;
    await page.locator('[data-el="tasksMax"]').click();
    await page.waitForFunction(() => document.querySelector('[data-el="tasksCard"]')?.classList.contains('maximized'));
    const maxed = await measureProject(page);
    assert.equal(maxed.tasks.maximized, true);
    assert.equal(maxed.tasks.collapsed, false);
    assert.equal(maxed.tasks.zIndex, '600');
    assert.ok(maxed.tasks.rect.x >= 39 && maxed.tasks.rect.x <= 41, `maximized x should be 40, got ${maxed.tasks.rect.x}`);
    assert.ok(maxed.tasks.rect.y >= 39 && maxed.tasks.rect.y <= 41, `maximized y should be 40, got ${maxed.tasks.rect.y}`);
    assert.ok(maxed.tasks.rect.w >= 1199 && maxed.tasks.rect.w <= 1201, `maximized width should be 1200, got ${maxed.tasks.rect.w}`);
    assert.ok(maxed.tasks.rect.h >= 719 && maxed.tasks.rect.h <= 721, `maximized height should be 720, got ${maxed.tasks.rect.h}`);
    assert.equal(maxed.tasks.bodyDisplay, 'flex');
    assert.equal(await page.locator('[data-el="tasksMax"]').getAttribute('aria-label'), 'Aufgaben verkleinern');
    assert.equal(maxed.box.overflowY, 'auto');
    assert.ok(maxed.box.scrollH > maxed.box.clientH, 'maximized tasks list still scrolls internally');

    // Restore: same geometry as before maximizing.
    await page.locator('[data-el="tasksMax"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-el="tasksCard"]')?.classList.contains('maximized'));
    const restored = await measureProject(page);
    assert.ok(Math.abs(restored.tasks.rect.h - normalH) <= 2,
      `restored tasks height ${restored.tasks.rect.h} should match ${normalH}`);
    assert.equal(await page.locator('[data-el="tasksMax"]').getAttribute('aria-label'), 'Aufgaben maximieren');

    // Collapsing hides the body (unlayered CSS regression guard).
    await page.locator('[data-el="tasksHead"] h3').click();
    await page.waitForFunction(() => document.querySelector('[data-el="tasksCard"]')?.classList.contains('collapsed'));
    const collapsed = await measureProject(page);
    assert.equal(collapsed.tasks.collapsed, true);
    assert.equal(collapsed.tasks.bodyDisplay, 'none');
    assert.equal(collapsed.tasks.ariaExpanded, 'false');
    assert.ok(collapsed.tasks.rect.h > 0 && collapsed.tasks.rect.h < 70,
      `collapsed tasks card should only show header, got ${collapsed.tasks.rect.h}`);
    assert.ok(collapsed.desc.rect.h > 0, 'description remains visible when tasks collapse');

    // Maximizing from collapsed auto-expands first, then restores to expanded.
    await page.locator('[data-el="tasksMax"]').click();
    const maxFromCollapsed = await measureProject(page);
    assert.equal(maxFromCollapsed.tasks.collapsed, false);
    assert.equal(maxFromCollapsed.tasks.maximized, true);
    assert.equal(maxFromCollapsed.tasks.bodyDisplay, 'flex');
    await page.locator('[data-el="tasksMax"]').click();
    const expandedAgain = await measureProject(page);
    assert.equal(expandedAgain.tasks.maximized, false);
    assert.equal(expandedAgain.tasks.collapsed, false);
    assert.equal(expandedAgain.tasks.bodyDisplay, 'flex');
    assert.ok(Math.abs(expandedAgain.tasks.rect.h - normalH) <= 2);
  });
});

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
