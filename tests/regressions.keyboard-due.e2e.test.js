'use strict';

/**
 * regression browser E2E (part 2/3).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, pad, localDate, openToday,
  SVG, uploadImage, resizeImage,
} = require('./helpers/regressions-e2e');

test('regression: keyboard shortcuts and command palette stay context-safe', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Keyboard Alpha', list: 'inbox' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);

    // Sidebar help button opens the same shortcut overview and restores focus.
    const helpBtn = page.locator('#shortcut-help-btn');
    await helpBtn.waitFor();
    assert.equal(await helpBtn.locator('svg').count(), 1);
    await helpBtn.click();
    await page.locator('#shortcut-help').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#shortcut-help').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'shortcut-help-btn');

    await page.locator('#main h1').click();

    // N opens a new task only outside inputs.
    await page.keyboard.press('n');
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'detail-title');
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="task-overlay"]').waitFor({ state: 'detached' });

    // Slash focuses the current search; typing there must not trigger N.
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'list-search');
    await page.keyboard.type('n');
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 0);
    await page.keyboard.press('Control+k');
    await page.locator('#command-palette').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#command-palette').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'list-search');
    await page.locator('#list-search').press('Escape');

    // Help overlay opens with ? and closes with Escape.
    await page.keyboard.press('Shift+Slash');
    await page.locator('#shortcut-help').waitFor();
    assert.match((await page.locator('#shortcut-help').textContent()) || '', /Tastenkürzel|Keyboard shortcuts/);
    await page.keyboard.press('Escape');
    await page.locator('#shortcut-help').waitFor({ state: 'hidden' });

    // Search mode finds existing tasks; command mode remains separate.
    await page.keyboard.press('Control+k');
    await page.locator('#command-palette').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'palette-input');
    await page.locator('#palette-tab-search').click();
    await page.keyboard.type('Keyboard Alpha');
    await page.locator('.palette-item', { hasText: 'Keyboard Alpha' }).waitFor();
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="overlay-title"]').inputValue(), 'Keyboard Alpha');

    // Subtask shortcut works from the task dialog.
    await page.keyboard.press('Control+Shift+S');
    await page.locator('#sub-title').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'sub-title');
    await page.locator('#ov-close').click();
    await page.locator('[data-testid="task-overlay"]').waitFor({ state: 'detached' });

    // Typing a new title in the palette creates the task.
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Palette created task');
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="task-overlay"]').waitFor();
    assert.equal(await page.locator('[data-testid="overlay-title"]').inputValue(), 'Palette created task');
    await page.locator('#ov-close').click();
    await page.waitForTimeout(250);
    const state = await alice('GET', '/api/state');
    assert.ok((state.data.tasks || []).some((x) => x.title === 'Palette created task'));

    // G sequences navigate without modifiers.
    await page.keyboard.press('g');
    await page.keyboard.press('t');
    await page.waitForTimeout(200);
    assert.match((await page.locator('#main h1').textContent()) || '', /Heute|Today/i);

    // Esc closes the palette first, then the task overlay.
    await page.locator('[data-nav="inbox"]').click();
    await page.locator('.task .title', { hasText: 'Keyboard Alpha' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    await page.keyboard.press('Control+k');
    await page.locator('#command-palette').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#command-palette').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 1);
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="task-overlay"]').waitFor({ state: 'detached' });
  });
});

test('regression: due dates render overdue/today/later with accessible labels', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const today = localDate();
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  const later = new Date(); later.setDate(later.getDate() + 8);
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const nextWeek = new Date(); nextWeek.setDate(nextWeek.getDate() + 7);
  const overdueDate = localDate(yesterday);
  const laterDate = localDate(later);
  await alice('POST', '/api/tasks', { title: 'Due overdue regression', list: 'inbox', due: overdueDate });
  const todayTask = await alice('POST', '/api/tasks', { title: 'Due today regression', list: 'inbox', due: today });
  await alice('POST', `/api/tasks/${todayTask.data.id}/subtasks`, { title: 'Regression subtask' });
  await alice('POST', '/api/tasks', { title: 'Due later regression', list: 'inbox', due: laterDate });
  const overlayTask = await alice('POST', '/api/tasks', { title: 'Due overlay regression', list: 'inbox', due: today });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const overdueRow = page.locator('.task', { hasText: 'Due overdue regression' });
    const todayRow = page.locator('.task', { hasText: 'Due today regression' });
    const laterRow = page.locator('.task', { hasText: 'Due later regression' });
    await overdueRow.waitFor();
    await todayRow.waitFor();
    await laterRow.waitFor();

    assert.equal(await overdueRow.evaluate((el) => el.classList.contains('is-due-overdue')), true);
    assert.equal(await todayRow.evaluate((el) => el.classList.contains('is-due-today')), true);
    assert.equal(await laterRow.evaluate((el) => el.classList.contains('is-due-overdue')), false);
    assert.equal(await laterRow.evaluate((el) => el.classList.contains('is-due-today')), false);

    const overdueSlot = overdueRow.locator('.due-slot');
    const todaySlot = todayRow.locator('.due-slot');
    const laterSlot = laterRow.locator('.due-slot');
    assert.equal(await overdueSlot.evaluate((el) => el.classList.contains('due-overdue')), true);
    assert.match((await overdueSlot.textContent()) || '', /Überfällig|Overdue/);
    assert.match((await overdueSlot.getAttribute('title')) || '', /Überfällig|Overdue/);
    assert.match((await overdueSlot.getAttribute('title')) || '', /\d{2}\.\d{2}\.\d{4}/);
    assert.equal(await todaySlot.evaluate((el) => el.classList.contains('due-today')), true);
    assert.match((await todaySlot.textContent()) || '', /Heute|Today/);
    assert.match((await todaySlot.getAttribute('title')) || '', /\d{2}\.\d{2}\.\d{4}/);
    assert.equal(await laterSlot.evaluate((el) => el.classList.contains('due-later')), true);
    assert.doesNotMatch((await laterSlot.textContent()) || '', /Heute|Morgen|Überfällig|Today|Tomorrow|Overdue/);

    // Overlay: compact due button opens the editor popover.
    await page.locator('.task', { hasText: 'Due overlay regression' }).locator('.title').click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const dueTrigger = page.locator('#f-due-trigger');
    assert.match((await dueTrigger.textContent()) || '', /Heute|Today/);
    assert.equal(await dueTrigger.getAttribute('aria-expanded'), 'false');
    await dueTrigger.click();
    await page.locator('#f-due-popover').waitFor();
    assert.equal(await dueTrigger.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#f-due-hint').count(), 0);
    const dueFieldBox = await page.locator('.due-field').boundingBox();
    const duePopoverBox = await page.locator('#f-due-popover').boundingBox();
    assert.ok(Math.abs(duePopoverBox.x - dueFieldBox.x) < 2, 'due popover must align with the field pill, not the trigger');
    const clearDue = page.locator('#f-due-clear');
    assert.equal(await clearDue.isVisible(), true);
    assert.equal(await clearDue.getAttribute('aria-label'), 'Fälligkeit entfernen');
    const clearBox = await clearDue.boundingBox();
    const nextWeekBox = await page.locator('#f-due-quick button[data-due-days="7"]').boundingBox();
    assert.ok(clearBox.x > nextWeekBox.x, 'clear action must sit right of the quick actions');
    await page.locator('#f-due-quick button[data-due-days="1"]').click();
    await page.waitForTimeout(250);
    assert.match((await dueTrigger.textContent()) || '', /Morgen|Tomorrow/);
    let state = await alice('GET', '/api/state');
    let saved = (state.data.tasks || []).find((x) => x.id === overlayTask.data.id);
    assert.equal(saved.due, localDate(tomorrow));
    await page.locator('#f-due-quick button[data-due-days="7"]').click();
    await page.waitForTimeout(250);
    state = await alice('GET', '/api/state');
    saved = (state.data.tasks || []).find((x) => x.id === overlayTask.data.id);
    assert.equal(saved.due, localDate(nextWeek));
    await clearDue.click();
    await page.waitForTimeout(250);
    assert.match((await dueTrigger.textContent()) || '', /Kein Datum|No date/);
    assert.equal(await clearDue.isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'f-due');
    state = await alice('GET', '/api/state');
    saved = (state.data.tasks || []).find((x) => x.id === overlayTask.data.id);
    assert.equal(saved.due, '');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#f-due-popover').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'f-due-trigger');
    await page.locator('#ov-close').click();

    // The HEUTE cockpit keeps its dedicated groups for real deadlines.
    await page.locator('[data-nav="today"]').click();
    await page.locator('#sec-worked').waitFor();
    const todayOverdue = page.locator('[data-group="overdue"] .mini-task', { hasText: 'Due overdue regression' });
    const todayDue = page.locator('[data-group="due"] .mini-task', { hasText: 'Due today regression' });
    assert.equal(await todayOverdue.count(), 1);
    assert.equal(await todayDue.count(), 1);
    // HEUTE uses compact dates; the group supplies the relative context.
    assert.match((await todayOverdue.locator('.due-slot').textContent()) || '', /\d{2}\.\d{2}\./);
    assert.match((await todayOverdue.locator('.due-slot').getAttribute('title')) || '', /Überfällig|Overdue/);
    assert.match((await todayDue.locator('.due-slot').textContent()) || '', /\d{2}\.\d{2}\./);
    assert.match((await todayDue.locator('.due-slot').getAttribute('title')) || '', /Heute|Today/);
    // The date sits directly left of the hours input, not behind the subtask badge.
    assert.equal(await todayDue.locator('.due-slot + .hours-wrap').count(), 1);

    // OVERVIEW board cards use the same due badge as the list rows.
    await page.locator('[data-nav="kanban"]').click();
    await page.locator('.kcard').first().waitFor();
    const overdueCard = page.locator('.kcard', { hasText: 'Due overdue regression' });
    const todayCard = page.locator('.kcard', { hasText: 'Due today regression' });
    assert.equal(await overdueCard.locator('.kmeta .due-slot.due-overdue').count(), 1);
    assert.match((await overdueCard.locator('.kmeta .due-slot').textContent()) || '', /Überfällig|Overdue/);
    assert.match((await overdueCard.locator('.kmeta .due-slot').getAttribute('title')) || '', /\d{2}\.\d{2}\.\d{4}/);
    assert.equal(await todayCard.locator('.kmeta .due-slot.due-today').count(), 1);
    assert.match((await todayCard.locator('.kmeta .due-slot').textContent()) || '', /Heute|Today/);
  });
});

test('regression: global day comments toggle shows and hides panels in today and date views', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Comment regression', list: 'working' });
  await alice('POST', `/api/tasks/${task.data.id}/comments`, { text: 'Regression comment' });
  const yesterday = localDate(new Date(Date.now() - 864e5));
  const dateTask = await alice('POST', '/api/tasks', { title: 'Date view worked task', list: 'working' });
  await alice('PUT', `/api/tasks/${dateTask.data.id}/work/${yesterday}`, { hours: 1 });
  await alice('POST', `/api/tasks/${dateTask.data.id}/comments`, {
    text: 'Date view work comment', createdAt: `${yesterday}T10:00:00`,
  });
  const doneTask = await alice('POST', '/api/tasks', { title: 'Date view done task', list: 'working' });
  await alice('PATCH', `/api/tasks/${doneTask.data.id}`, { done: true, completedAt: `${yesterday}T11:00:00` });
  await alice('POST', `/api/tasks/${doneTask.data.id}/comments`, {
    text: 'Date view done comment', createdAt: `${yesterday}T11:30:00`,
  });

  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    const toggle = page.locator('#day-comments-toggle');
    await toggle.click();
    await page.waitForTimeout(150);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.match((await page.locator('#sec-worked .mini-comments').first().textContent()) || '', /Regression comment/);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#sec-worked .mini-comments').count(), 0);
    assert.equal(await page.locator('[data-card="done"]').count(), 0);

    await page.locator('#d-prev').click();
    await page.locator('#day-comments-toggle').waitFor();
    const dateToggle = page.locator('#day-comments-toggle');
    assert.equal(await dateToggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await dateToggle.locator('.comments-toggle-count').textContent(), '2');
    await dateToggle.click();
    assert.equal(await dateToggle.getAttribute('aria-pressed'), 'true');
    assert.match((await page.locator('#sec-worked').textContent()) || '', /Date view work comment/);
    assert.match((await page.locator('#sec-done').textContent()) || '', /Date view done comment/);
    await dateToggle.click();
    assert.equal(await dateToggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#sec-worked .mini-comments, #sec-done .mini-comments').count(), 0);
  });
});

test('regression: adding a comment does not shift the task row', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Comment shift regression', list: 'working' });

  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    const row = page.locator('[data-group="working"] .mini-task', { hasText: 'Comment shift regression' });
    const before = await row.locator('.stamp').boundingBox();
    await row.locator('.c-btn').click();
    const input = page.locator('.mini-comments input');
    await input.fill('Neuer Kommentar');
    await input.press('Enter');
    await page.waitForTimeout(250);
    const after = await row.locator('.stamp').boundingBox();
    assert.ok(before && after);
    assert.ok(Math.abs(before.x - after.x) < 1, 'comment count must not shift the row');
  });
});

test('regression: comments can be edited inline and in the task overlay', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Editable comment', list: 'working' });
  await alice('POST', `/api/tasks/${task.data.id}/comments`, { text: 'Erster Text' });

  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    await page.locator('#day-comments-toggle').click();
    const item = page.locator('#sec-worked .mc-item').first();
    await item.hover();
    await item.locator('.comment-edit-btn').click();
    const input = page.locator('#sec-worked .comment-edit-input');
    await input.fill('Inline korrigiert');
    await input.press('Enter');
    await page.waitForTimeout(250);
    assert.equal((await page.locator('#sec-worked .mc-item .t').first().textContent()) || '', 'Inline korrigiert');
    let state = await alice('GET', '/api/state');
    let saved = (state.data.tasks || []).find((x) => x.id === task.data.id);
    assert.equal(saved.comments[0].text, 'Inline korrigiert');

    // Edit the same comment from the task overlay.
    await page.locator('[data-group="working"] .mini-task .t', { hasText: 'Editable comment' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    // Task comments start collapsed; open the journal before editing.
    await page.locator('#c-toggle').click();
    const overlayItem = page.locator('#ov-comments .c-item').first();
    await overlayItem.hover();
    await overlayItem.locator('.comment-edit-btn').click();
    const overlayInput = page.locator('#ov-comments .comment-edit-input');
    await overlayInput.fill('Overlay korrigiert');
    await overlayInput.press('Enter');
    await page.waitForTimeout(250);
    assert.equal((await page.locator('#ov-comments .c-item .c-text').first().textContent()) || '', 'Overlay korrigiert');
    state = await alice('GET', '/api/state');
    saved = (state.data.tasks || []).find((x) => x.id === task.data.id);
    assert.equal(saved.comments[0].text, 'Overlay korrigiert');
  });
});

test('regression: comments can be deleted inline', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Deletable comment', list: 'working' });
  await alice('POST', `/api/tasks/${task.data.id}/comments`, { text: 'Weg damit' });

  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    await page.locator('#day-comments-toggle').click();
    const item = page.locator('#sec-worked .mc-item').first();
    await item.hover();
    await item.locator('.comment-delete-btn').click();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#sec-worked .mc-item').count(), 0);
    const state = await alice('GET', '/api/state');
    const saved = (state.data.tasks || []).find((x) => x.id === task.data.id);
    assert.deepEqual(saved.comments || [], []);
  });
});
