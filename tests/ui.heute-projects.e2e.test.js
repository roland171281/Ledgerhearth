'use strict';

/**
 * UI browser E2E (part 6/8).
 */
const test = require('node:test');
const {
  assert, startTestServer, createCookieClient, withPage, setupAlice, loginInBrowser,
  currentIsoWeekBounds, openTask, closeTask, setRangeByOffsets, selectText, clickInText,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
  EDITOR, PNG_BASE64,
} = require('./helpers/e2e-ui');

test('UI E2E: color themes can be selected and persist', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await setupAlice(srv);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('[data-settings-tab="appearance"]').click();
    assert.equal(await page.locator('.theme-card').count(), 9);

    await page.locator('.theme-card[data-theme-id="nord"]').click();
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => document.body.dataset.theme), 'nord');
    assert.equal(await page.evaluate(() => document.body.classList.contains('dark')), true);
    assert.equal(await page.evaluate(() => localStorage.getItem('theme')), 'nord');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(30, 38, 51)');

    await page.locator('.theme-card[data-theme-id="warm"]').click();
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => document.body.dataset.theme), 'warm');
    assert.equal(await page.evaluate(() => document.body.classList.contains('dark')), false);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(243, 234, 217)');

    // New palettes also drive surfaces, calendar stripes and icon colors.
    const newThemes = [
      { id: 'ozean', bg: 'rgb(232, 245, 246)', dark: false },
      { id: 'wald', bg: 'rgb(237, 243, 232)', dark: false },
      { id: 'mitternacht', bg: 'rgb(23, 19, 38)', dark: true },
      { id: 'rose', bg: 'rgb(248, 238, 240)', dark: false },
    ];
    for (const theme of newThemes) {
      await page.locator(`.theme-card[data-theme-id="${theme.id}"]`).click();
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => document.body.dataset.theme), theme.id);
      assert.equal(await page.evaluate(() => document.body.classList.contains('dark')), theme.dark);
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), theme.bg);
    }
    await page.locator('.theme-card[data-theme-id="ozean"]').click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--calendar-week-1').trim()), '#67e8f9');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--icon-inbox').trim()), '#0f6f9a');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--dc-work-bg').trim()), '#eaf7f8');

    await page.locator('.theme-card[data-theme-id="warm"]').click();
    await page.waitForTimeout(250);

    // Font size is applied through the central --font-scale variable.
    await page.locator('[data-font-size="xlarge"]').click();
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.fontSize), 'xlarge');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-scale').trim()), '1.25');
    const largeText = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#new-task-btn')).fontSize));
    assert.ok(largeText > 16, `expected scaled font size, got ${largeText}`);

    // Server-synced preferences survive a reload.
    await page.reload();
    await page.locator('[data-nav="today"]').waitFor();
    assert.equal(await page.evaluate(() => document.body.dataset.theme), 'warm');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.fontSize), 'xlarge');

    // The sidebar quick toggle still switches between the default light/dark themes.
    await page.locator('#theme-btn').click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.body.dataset.theme), 'dark');
    assert.equal(await page.evaluate(() => document.body.classList.contains('dark')), true);
    await page.locator('#theme-btn').click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.body.dataset.theme), 'light');
    assert.equal(await page.evaluate(() => document.body.classList.contains('dark')), false);
  });
});

test('UI E2E: Diary sidebar section collapses and restores', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await setupAlice(srv);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    const toggle = page.locator('.nav-diary-head');
    const days = page.locator('#nav-diary-days');
    await toggle.waitFor();
    // Default: collapsed.
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await days.isVisible(), false);

    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await days.isVisible(), true);
    assert.equal(await page.evaluate(() => localStorage.getItem('mytodos.diaryCollapsed.v2')), '0');
    const weekBtn = page.locator('.nav-week-btn');
    assert.equal(((await weekBtn.textContent()) || '').trim(), '');
    assert.ok((await weekBtn.boundingBox()).width <= 30, 'week button should be icon-only');

    await page.reload();
    await page.locator('[data-nav="inbox"]').waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await days.isVisible(), true);

    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await days.isVisible(), false);
    assert.equal(await page.evaluate(() => localStorage.getItem('mytodos.diaryCollapsed.v2')), '1');

    await page.reload();
    await page.locator('[data-nav="inbox"]').waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await days.isVisible(), false);

    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await days.isVisible(), true);

    // Keyboard operation: Space collapses, Enter expands.
    await toggle.focus();
    await toggle.press('Space');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');

  });
});

test('UI E2E: HEUTE cockpit groups tasks, collapses done, maximizes notes and adds a worked task', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  const pad = (n) => String(n).padStart(2, '0');
  const localDate = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = localDate();
  const yesterday = localDate(new Date(Date.now() - 864e5));

  const mk = (body) => alice('POST', '/api/tasks', body);
  const overdue = await mk({ title: 'Overdue cockpit task', list: 'inbox', due: yesterday });
  assert.equal(overdue.status, 201);
  await alice('POST', `/api/tasks/${overdue.data.id}/comments`, { text: 'Kommentar im Test' });
  assert.equal((await mk({ title: 'Due today cockpit task', list: 'inbox', due: today })).status, 201);
  assert.equal((await mk({ title: 'Working cockpit task', list: 'working' })).status, 201);
  assert.equal((await mk({ title: 'Worked cockpit task', list: 'backlog', workDays: [today], workHours: { [today]: 1 } })).status, 201);
  assert.equal((await mk({ title: 'Loose cockpit task', list: 'inbox' })).status, 201);
  assert.equal((await mk({ title: 'Done cockpit task', list: 'done', done: true })).status, 201);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-nav="today"]').click();
    await page.locator('#main h1').waitFor();
    assert.match((await page.locator('#main').textContent()) || '', /Heute|Today/i);

    const groupTitles = async (group) =>
      page.locator(`[data-group="${group}"] .mini-task .t`).allTextContents();
    assert.ok((await groupTitles('overdue')).includes('Overdue cockpit task'));
    assert.ok((await groupTitles('due')).includes('Due today cockpit task'));
    assert.ok((await groupTitles('working')).includes('Working cockpit task'));
    assert.ok((await groupTitles('worked')).includes('Worked cockpit task'));

    // Every HEUTE group has a visible status stripe.
    for (const group of ['overdue', 'due', 'working', 'worked']) {
      const row = page.locator(`[data-group="${group}"] .mini-task`).first();
      assert.notEqual(await row.evaluate((el) => getComputedStyle(el).borderLeftColor), 'rgba(0, 0, 0, 0)',
        `${group} row needs a status stripe`);
    }

    // Hours entered on a planning task must update the day total and persist.
    const workingRow = page.locator('[data-group="working"] .mini-task', { hasText: 'Working cockpit task' });
    const hoursInput = workingRow.locator('.hours-input');
    await hoursInput.fill('1,5');
    await hoursInput.press('Enter');
    await page.waitForTimeout(400);
    assert.equal(await hoursInput.inputValue(), '1,5');
    assert.match((await page.locator('#worked-total').textContent()) || '', /2,5h/);
    const stateAfterHours = await alice('GET', '/api/state');
    const workedTask = (stateAfterHours.data.tasks || []).find((x) => x.title === 'Working cockpit task');
    assert.ok(workedTask && (workedTask.workDays || []).includes(today));

    // One toggle shows/hides all inline comment panels at once.
    const commentsToggle = page.locator('#day-comments-toggle');
    assert.equal(await commentsToggle.getAttribute('aria-pressed'), 'false');
    await commentsToggle.click();
    await page.waitForTimeout(150);
    assert.equal(await commentsToggle.getAttribute('aria-pressed'), 'true');
    assert.match((await page.locator('#sec-worked .mini-comments').first().textContent()) || '', /Kommentar im Test/);
    await commentsToggle.click();
    assert.equal(await commentsToggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#sec-worked .mini-comments').count(), 0);

    // Done is a normal group inside AUFGABEN, not a separate collapsible card.
    assert.equal(await page.locator('[data-card="done"]').count(), 0);
    const doneGroup = page.locator('[data-group="done"]');
    assert.ok((await doneGroup.locator('.mini-task .t').allTextContents()).includes('Done cockpit task'));
    const doneRow = doneGroup.locator('.mini-task', { hasText: 'Done cockpit task' });
    assert.equal(await doneRow.locator('.t').evaluate((el) => getComputedStyle(el).textDecorationLine), 'none');
    assert.notEqual(await doneRow.evaluate((el) => getComputedStyle(el).borderLeftColor), 'rgba(0, 0, 0, 0)');
    assert.notEqual(await workingRow.evaluate((el) => getComputedStyle(el).borderLeftColor), 'rgba(0, 0, 0, 0)');
    assert.equal(
      await page.locator('[data-group="working"] .today-dot').evaluate((el) => getComputedStyle(el).backgroundColor),
      await workingRow.evaluate((el) => getComputedStyle(el).borderLeftColor),
      'the IN ARBEIT dot and stripe must use the same working color'
    );
    assert.equal(await doneRow.locator('.c-btn').count(), 1, 'done tasks keep their comment action');
    const workingHoursBox = await workingRow.locator('.hours-input').boundingBox();
    const doneHoursBox = await doneRow.locator('.hours-input').boundingBox();
    assert.ok(workingHoursBox && doneHoursBox && Math.abs(workingHoursBox.x - doneHoursBox.x) < 2,
      'hours inputs must share the same column across HEUTE groups');

    // Notes maximize into an overlay and minimize back.
    await page.locator('[data-testid="notes-expand"]').click();
    await page.locator('[data-testid="notes-overlay"]').waitFor({ state: 'visible' });
    const notesBox = await page.locator('[data-testid="notes-overlay"] .overlay-card').boundingBox();
    const viewport = page.viewportSize();
    assert.ok(notesBox && viewport && notesBox.width > viewport.width * 0.9,
      'notes overlay should fill the screen like the task overlay');
    const notesEditor = page.locator('#day-editor .editor');
    await notesEditor.click();
    await page.keyboard.type('/');
    const notesMenu = page.locator('#day-editor .editor-menu');
    await notesMenu.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await notesMenu.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-testid="notes-overlay"]').isVisible(), true,
      'Escape closes the editor menu without minimizing day notes');
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="notes-overlay"]').waitFor({ state: 'hidden' });

    // Add a task to the day through the existing picker; it lands in WORKED TODAY.
    await page.locator('#add-toggle').click();
    assert.equal(await page.locator('#add-groups .add-item', { hasText: 'Working cockpit task' }).count(), 0,
      'tasks already visible in HEUTE must not be offered again');
    await page.locator('#add-groups .add-group-head', { hasText: 'INBOX' }).click();
    const loose = page.locator('#add-groups .add-item', { hasText: 'Loose cockpit task' }).first();
    await loose.waitFor();
    await loose.click();
    await page.waitForTimeout(250);
    assert.ok((await groupTitles('worked')).includes('Loose cockpit task'));

    // Comments remain available in the day cockpit.
    await page.locator('[data-group="overdue"] .c-btn').first().click();
    await page.locator('.mini-comments').waitFor();
  });
});

test('UI E2E: Projects — header, search, empty project window and description maximize', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const bob = await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
  await alice('POST', '/api/projects', { name: 'Zweites' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="projects-view"]').waitFor();

    // The header opens a new, empty project window; search remains below it.
    assert.match((await page.locator('.list-bar-projects h1').textContent()) || '', /PROJEKTE/);
    assert.equal((await page.locator('[data-testid="project-create-open"]').textContent()).trim(), 'Projekt hinzufügen');
    await page.locator('[data-testid="projects-search"]').fill('Zwei');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="project-row"]').length === 1);
    assert.match(await page.locator('[data-testid="project-row"]').textContent(), /Zweites/);
    await page.locator('[data-testid="projects-search"]').fill('');
    await page.locator('[data-testid="project-create-open"]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="project-title"]').inputValue(), 'Neues Projekt');
    assert.equal(await page.locator('[data-testid="project-title"]').evaluate((el) => el.selectionStart === 0 && el.selectionEnd === el.value.length), true);
    assert.equal(await page.locator('[data-el="taskCount"]').count(), 0);
    await page.locator('[data-testid="project-title"]').fill('Umzug');
    await page.locator('[data-testid="project-title"]').press('Enter');
    await page.locator('[data-testid="project-row"]', { hasText: 'Umzug' }).waitFor();

    // Project window: task-style title pill, collapsible and maximizable description.
    assert.equal((await page.locator('.project-title-pill .field-label').textContent()).trim(), 'Titel');

    // Owner can share the project by username and role.
    await page.locator('.project-more summary').click();
    await page.locator('[data-testid="project-share"]').click();
    await page.locator('.project-share-box').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.project-share-backdrop').waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-testid="project-overlay"]').isVisible(), true);
    assert.equal(await page.locator('.project-more summary').evaluate((button) => document.activeElement === button), true);
    await page.locator('.project-more summary').click();
    await page.locator('[data-testid="project-share"]').click();
    await page.locator('.project-share-box').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid="project-share-user"] option[value="bob"]'));
    await page.locator('[data-testid="project-share-user"]').selectOption('bob');
    await page.locator('[data-testid="project-share-role"]').selectOption('editor');
    await page.locator('[data-testid="project-share-submit"]').click();
    await page.locator('.project-share-row', { hasText: 'Bob' }).waitFor();
    const sharedProject = (await alice('GET', '/api/projects')).data.projects.find((p) => p.name === 'Umzug');
    assert.ok(sharedProject.members.some((m) => m.username === 'bob' && m.role === 'editor'));
    await page.locator('.project-share-box .c-no').click();
    await page.locator('[data-el="membersPanel"]').click();
    await page.locator('.project-share-box').waitFor();
    await page.locator('.project-share-row', { hasText: 'Bob' }).locator('select').selectOption('viewer');
    await page.waitForFunction(() => document.querySelector('.project-members-host [data-el="membersPanel"] .project-member-chip[title="Bob (Viewer)"]'));
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Escape');
    await page.locator('.project-share-backdrop').waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-testid="project-overlay"]').isVisible(), true);
    assert.equal(await page.locator('[data-el="membersPanel"]').evaluate((panel) => document.activeElement === panel), true);
    await page.locator('[data-el="membersPanel"]').click();
    await page.locator('.project-share-box').waitFor();
    await page.locator('.project-share-row', { hasText: 'Bob' }).locator('select').selectOption('editor');
    await page.waitForFunction(() => document.querySelector('.project-members-host [data-el="membersPanel"] .project-member-chip[title="Bob (Editor)"]'));
    await page.locator('.project-share-box .c-no').click();

    await page.locator('[data-el="descToggle"]').click();
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    await page.locator('[data-testid="project-description"] .editor').fill('Umzug-Basis');
    await page.locator('[data-el="descMax"]').click();
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((el) => el.classList.contains('maximized')), true);
    await page.locator('[data-el="descMax"]').click();
    assert.equal(await page.locator('[data-el="descCard"]').evaluate((el) => el.classList.contains('maximized')), false);

    // HEUTE-style blue tasks box with compact rows, priority and checkbox.
    await page.locator('[data-testid="project-quick-add"]').fill('Kartons kaufen');
    await page.locator('[data-testid="project-quick-add"]').press('Enter');
    const kartons = page.locator('.project-mini-task', { hasText: 'Kartons kaufen' });
    await kartons.waitFor();
    assert.equal(await page.locator('[data-testid="project-quick-add"]').inputValue(), '');
    assert.equal((await kartons.locator('.prio').textContent()).trim(), 'P5');
    assert.equal(await kartons.locator('.check').count(), 1);
    assert.equal(await kartons.locator('.project-task-owner').count(), 1);
    // A newly created project task is immediately owned by its creator.
    assert.equal((await kartons.locator('.project-task-owner-name').textContent()).trim(), 'Alice');
    assert.equal(await page.locator('.project-mini-task .project-chip').count(), 0);
    assert.match((await page.locator('.project-meta').textContent()) || '', /0 von 1 erledigt/);
    const projectStatus = page.locator('[data-testid="project-complete"]');
    assert.equal(await projectStatus.isDisabled(), true);
    assert.equal((await projectStatus.textContent()).trim(), '✓Open');
    assert.equal(await projectStatus.evaluate((element) => getComputedStyle(element).opacity), '0.45');

    // Shared projects expose an explicit task-owner transfer (no assigned_to).
    await kartons.locator('.t').click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.locator('#f-owner-field').isHidden(), false);
    await page.locator('#f-owner-trigger').click();
    await page.locator('#f-owner-menu .field-option', { hasText: 'Bob' }).click();
    await page.waitForTimeout(300);
    const ownedTask = (await alice('GET', '/api/state')).data.tasks.find((t) => t.title === 'Kartons kaufen');
    assert.equal(ownedTask.ownerId, bob.id);
    await page.locator('[data-testid="overlay-close"]').click();
    await page.locator('[data-testid="task-overlay"]').waitFor({ state: 'detached' });

    // After transfer, the task no longer leaks into Alice's personal list.
    await page.locator('[data-testid="project-close"]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
    await page.locator('[data-nav="inbox"]').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.task .title', { hasText: 'Kartons kaufen' }).count(), 0);
  });
});
