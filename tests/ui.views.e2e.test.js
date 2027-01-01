'use strict';

/**
 * UI browser E2E (part 3/8).
 */
const test = require('node:test');
const {
  assert, startTestServer, createCookieClient, withPage, setupAlice, loginInBrowser,
  currentIsoWeekBounds, openTask, closeTask, setRangeByOffsets, selectText, clickInText,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
  EDITOR, PNG_BASE64,
} = require('./helpers/e2e-ui');

test('UI E2E: Day view logs task hours, extras, and inline comments', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  const now = new Date();
  const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  const task = await alice('POST', '/api/tasks', { title: 'Diary-Task', list: 'working' });
  await alice('PUT', `/api/tasks/${task.data.id}/work/${today}`, { hours: 1 });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.nav-diary-head').click();
    await page.locator('#nav-diary-days .nav-day.today').click();
    await page.locator('#sec-worked .hours-input').waitFor();
    const headerHeights = await page.evaluate(() =>
      ['work', 'extras', 'notes'].map((section) => Math.round(
        document.querySelector(`.day-card[data-card="${section}"] .day-card-head`).getBoundingClientRect().height,
      )),
    );
    assert.deepEqual(headerHeights, [34, 34, 34]);
    assert.equal(
      (await page.locator('.day-card[data-card="work"] .day-card-head h3').textContent()).replace(/\s+/g, ' ').trim(),
      'AUFGABEN (1)',
    );
    assert.equal(
      (await page.locator('#sec-worked .today-group-head').first().textContent()).replace(/\s+/g, ' ').trim(),
      'IN ARBEIT (1)',
    );

    // Update task hours and verify day total recalculates.
    const hoursInp = page.locator('#sec-worked .hours-input').first();
    await hoursInp.fill('2,5');
    await hoursInp.dispatchEvent('change');
    await page.waitForTimeout(300);
    assert.match((await page.locator('#day-total').textContent()) || '', /2,5h/);

    // Add an extra ("work without a task") entry.
    assert.equal(await page.locator('#extra-hours, #extra-add').count(), 0);
    await page.locator('#extra-input').fill('   ');
    await page.locator('#extra-input').press('Enter');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#sec-extras .extra-row').count(), 0);

    await page.locator('#extra-input').fill('IME-Sync');
    await page.locator('#extra-input').evaluate((input) => input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
    await page.locator('#extra-input').press('Enter');
    assert.equal(await page.locator('#sec-extras .extra-row').count(), 0);
    assert.equal(await page.locator('#extra-input').inputValue(), 'IME-Sync');
    await page.locator('#extra-input').evaluate((input) => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    await page.locator('#extra-input').press('Enter');
    await page.locator('#sec-extras .extra-row', { hasText: 'IME-Sync' }).waitFor();
    assert.equal(await page.locator('#sec-extras .extra-row').count(), 1);

    await page.locator('#extra-input').fill('Team-Sync');
    await page.locator('#extra-input').press('Enter');
    await page.locator('#sec-extras .extra-row', { hasText: 'Team-Sync' }).waitFor();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#sec-extras .extra-row').count(), 2);
    assert.match((await page.locator('#sec-extras').textContent()) || '', /Team-Sync/);
    const extraHours = page.locator('#sec-extras .extra-row', { hasText: 'Team-Sync' }).locator('.extra-hours');
    assert.equal(await extraHours.inputValue(), '0,0');
    await extraHours.fill('0,5');
    await extraHours.blur();
    await page.waitForTimeout(250);
    assert.equal((await page.locator('#extras-count').textContent()).trim(), '(2)');
    assert.match((await page.locator('.day-card[data-card="extras"] .day-card-head h3').textContent()).replace(/\s+/g, ' ').trim(), /SONSTIGES \(2\)$/);

    await page.locator('body').evaluate((body) => {
      body.dataset.projectPickerClicked = 'false';
      body.addEventListener('click', (event) => {
        if (event.target.closest('#project-time-toggle')) body.dataset.projectPickerClicked = 'true';
      }, { once: true });
    });
    await page.locator('#extra-input').fill('Blur-Saved');
    await page.locator('#project-time-toggle').click();
    await page.locator('#sec-extras .extra-row', { hasText: 'Blur-Saved' }).waitFor();
    assert.equal(await page.locator('body').getAttribute('data-project-picker-clicked'), 'true');
    assert.equal(await page.locator('#extra-input').inputValue(), '');
    assert.equal((await page.locator('#extras-count').textContent()).trim(), '(3)');

    await page.locator('#extra-input').fill('Discarded draft');
    await page.locator('#extra-input').press('Escape');
    assert.equal(await page.locator('#extra-input').inputValue(), '');
    assert.equal(await page.locator('#sec-extras .extra-row', { hasText: 'Discarded draft' }).count(), 0);

    // Add inline comment on worked task.
    await page.locator('#sec-worked .c-btn').first().click();
    await page.locator('.mini-comments input').fill('Fortschritt dokumentiert');
    await page.locator('.mini-comments input').press('Enter');
    await page.waitForTimeout(300);

    const state = await alice('GET', '/api/state');
    const savedTask = state.data.tasks.find((x) => x.id === task.data.id);
    assert.equal(savedTask.workHours[today], 2.5);
    assert.ok((savedTask.comments || []).some((c) => c.text === 'Fortschritt dokumentiert'));
    const savedExtra = (state.data.days[today]?.extras || []).find((e) => e.title === 'Team-Sync');
    assert.ok(savedExtra);
    assert.equal(savedExtra.hours, 0.5);
    assert.ok((state.data.days[today]?.extras || []).some((e) => e.title === 'Blur-Saved' && e.hours === 0));
  });
});

test('UI E2E: Overview switches Board/List, filters by tag, and sorts', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  await alice('POST', '/api/tasks', { title: 'Alpha P5', list: 'inbox', priority: 5, tags: ['backend'] });
  await alice('POST', '/api/tasks', { title: 'Beta P1', list: 'backlog', priority: 1, tags: ['frontend'] });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-nav="kanban"]').click();
    await page.locator('#kanban .kcol').first().waitFor();
    assert.equal(await page.locator('#kanban .kcol').count(), 4);

    // Switch Overview from Board to List mode.
    await page.locator('#view-toggle button[data-mode="list"]').click();
    await page.locator('#task-list .task').first().waitFor();
    assert.equal(await page.locator('#task-list .task').count(), 2);

    // Filter by tag "frontend" via filter popover.
    await page.locator('#filter-btn').click();
    await page.locator('#filter-pop .filter-row[data-tag="frontend"]').click();
    await page.waitForTimeout(150);
    const filtered = await page.locator('#task-list .task .title').allTextContents();
    assert.deepEqual(filtered, ['Beta P1']);

    // Clear filter and sort by title ascending.
    await page.locator('#filter-pop .filter-row[data-tag="frontend"]').click();
    await page.locator('#sort-pills .pill', { hasText: 'Titel' }).click();
    await page.waitForTimeout(150);
    const sorted = await page.locator('#task-list .task .title').allTextContents();
    assert.deepEqual(sorted, ['Alpha P5', 'Beta P1']);

    // Category sorting was the blind spot: it reads KANBAN_COLS from core/sort.js.
    await page.locator('#sort-pills .pill', { hasText: 'Kategorie' }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#task-list .task').count(), 2);
  });
});

test('UI E2E: Task history preview/restore and trash recovery work end-to-end', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  const created = await alice('POST', '/api/tasks', { title: 'Historie-Aufgabe', list: 'inbox', priority: 4 });
  const taskId = created.data.id;
  await alice('PATCH', `/api/tasks/${taskId}`, { list: 'working', prevList: 'inbox', priority: 1 });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-nav="working"]').click();
    await page.locator('.task .title', { hasText: 'Historie-Aufgabe' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();

    // Open history section and preview revision #1 (original inbox / P4 state).
    await page.locator('#h-toggle').click();
    await page.locator('#h-list .h-item').first().waitFor();
    assert.ok((await page.locator('#h-list .h-item').count()) >= 2);

    // Restoring a revision must not reuse the destructive "Delete" label.
    await page.locator('#h-list .h-item').last().locator('.h-btns button', { hasText: 'Wiederherstellen' }).click();
    await page.locator('.confirm-backdrop .c-yes').waitFor();
    assert.equal(((await page.locator('.confirm-backdrop .c-yes').textContent()) || '').trim(), 'Wiederherstellen');
    assert.equal(((await page.locator('.confirm-backdrop .c-no').textContent()) || '').trim(), 'Abbrechen');
    await page.locator('.confirm-backdrop .c-no').click();

    // Preview oldest revision (#1) and restore it.
    await page.locator('#h-list .h-item').last().locator('.h-btns button', { hasText: 'Ansehen' }).click();
    await page.locator('.rev-preview-box').waitFor();
    assert.match((await page.locator('.rev-preview-box').textContent()) || '', /Revision #1/);
    await page.keyboard.press('Escape');
    await page.locator('.rev-preview-backdrop').waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-testid="task-overlay"]').isVisible(), true,
      'Escape closes revision preview without closing its task overlay');
    assert.match((await page.evaluate(() => document.activeElement?.textContent?.trim())) || '', /Ansehen/,
      'Escape returns focus to the revision preview trigger');
    await page.locator('#h-list .h-item').last().locator('.h-btns button', { hasText: 'Ansehen' }).click();
    await page.locator('.rev-preview-box').waitFor();
    await page.locator('#rev-restore').click();
    await page.waitForTimeout(300);

    let afterRestore = await alice('GET', `/api/tasks/${taskId}`);
    assert.equal(afterRestore.data.list, 'inbox');
    assert.equal(afterRestore.data.priority, 4);

    // Delete task from overlay, then restore it from Done -> trash.
    await page.locator('#ov-del').click();
    await page.locator('.confirm-backdrop .c-yes').click();
    await page.waitForTimeout(300);

    await page.locator('[data-nav="done"]').click();
    await page.locator('#open-trash-btn').click();
    await page.locator('.trash-backdrop').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.trash-backdrop').waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-nav="done"]').isVisible(), true,
      'Escape closes the trash window without leaving the Done view');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'open-trash-btn',
      'Escape returns focus to the trash trigger');
    await page.locator('#open-trash-btn').click();
    await page.locator('.trash-backdrop .tok-row button', { hasText: 'Wiederherstellen' }).click();
    await page.waitForTimeout(300);

    const restoredFromTrash = await alice('GET', `/api/tasks/${taskId}`);
    assert.equal(restoredFromTrash.status, 200);
    assert.equal(restoredFromTrash.data.title, 'Historie-Aufgabe');
  });
});

test('UI E2E: deleting actor can permanently purge a trash task', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Purge from trash' });
  assert.equal((await alice('DELETE', `/api/tasks/${task.data.id}`)).status, 200);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-nav="done"]').click();
    await page.locator('#open-trash-btn').click();
    const row = page.locator('.trash-backdrop .tok-row');
    await row.waitFor();
    const purge = row.locator('button', { hasText: 'Endgültig löschen' });
    await purge.click();
    assert.equal((await page.locator('.confirm-dialog-backdrop .msg').textContent()).trim(),
      'Aufgabe und alle zugehörigen Arbeitszeiten und Anhänge endgültig löschen?');
    await page.keyboard.press('Escape');
    await page.locator('.confirm-dialog-backdrop').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.trash-backdrop').isVisible(), true,
      'Escape cancels a confirmation nested in the trash window without closing the trash window');
    assert.equal(await row.count(), 1, 'Escape leaves the trash item unchanged');
    await purge.click();
    await page.locator('.confirm-dialog-backdrop .c-no').click();
    await purge.click();
    await page.locator('.confirm-dialog-backdrop .c-yes').click();
    await page.locator('.trash-backdrop .c-empty').waitFor();
    assert.equal((await alice('POST', `/api/tasks/${task.data.id}/restore`, { historyId: 'stale' })).status, 404);
  });
});

test('UI E2E: Account modal creates API token and SSE syncs external changes live', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);

    // Create an API token via Account modal.
    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('.account-box').waitFor();
    await page.locator('[data-settings-tab="security"]').click();
    await page.locator('#tok-label').fill('Laptop-MCP');
    await page.locator('#tok-add').click();
    await page.locator('#tok-created code').waitFor();
    const token = (await page.locator('#tok-created code').textContent()) || '';
    assert.match(token, /^mtd_/);
    await page.locator('.account-box .acc-close').click();

    // External creation via Bearer token must appear in open Inbox via SSE without reload.
    const apiRes = await fetch(srv.baseUrl + '/api/tasks', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Live via SSE', list: 'inbox' }),
    });
    assert.equal(apiRes.status, 201);

    await page.locator('.task .title', { hasText: 'Live via SSE' }).waitFor({ timeout: 5000 });
  });
});

test('UI E2E: Subtasks, overlay comments, and Esc staircase persist cleanly', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  const created = await alice('POST', '/api/tasks', { title: 'Subtask-Master', list: 'inbox' });
  const taskId = created.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Subtask-Master' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();

    // Add first subtask, type title and note.
    await page.locator('#ov-add-sub').click();
    await page.locator('#sub-title').waitFor();
    await page.locator('#sub-title').fill('Schritt 1');
    const subEditor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await subEditor.click();
    await page.keyboard.type('Detailnotiz Unteraufgabe');
    await page.waitForTimeout(450);

    // Add second subtask and toggle first subtask done.
    await page.locator('#ov-add-sub').click();
    await page.locator('#sub-title').fill('Schritt 2');
    await page.waitForTimeout(450);
    await page.locator('#ov-rail .rail-item[data-sub] .cb').first().click();

    // Add a journal comment in overlay (comments are collapsed by default).
    await page.locator('#c-toggle').click();
    await page.locator('#c-input').fill('Overlay-Kommentar');
    await page.locator('#c-add').click();
    await page.locator('#c-list .c-item').waitFor();

    // Esc staircase: first Esc returns from active subtask to main task overview; second Esc closes overlay.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 1);
    assert.equal(await page.locator('#sub-title').count(), 0);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 0);

    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.equal((saved.data.subtasks || []).length, 2);
    const s1 = saved.data.subtasks.find((s) => s.title === 'Schritt 1');
    assert.ok(s1 && s1.done === true);
    assert.match(s1.note || '', /Detailnotiz Unteraufgabe/);
    assert.ok((saved.data.comments || []).some((c) => c.text === 'Overlay-Kommentar'));
  });
});

test('UI E2E: Image upload stores attachment, renders decoded image, and persists in task note', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  const created = await alice('POST', '/api/tasks', { title: 'Bild-Aufgabe', list: 'inbox' });
  const taskId = created.data.id;
  // Valid 1x1 transparent PNG.
  const pngBuffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Bild-Aufgabe' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();

    // Focus editor so cursor selection is ready before file upload.
    await page.locator('#editor-wrap .editor[contenteditable="true"]').click();

    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('#editor-wrap .editor-menu [data-cmd="image"]').click(),
    ]);
    await chooser.setFiles({ name: 'tiny.png', mimeType: 'image/png', buffer: pngBuffer });

    const img = page.locator('#editor-wrap .editor img').first();
    await img.waitFor({ timeout: 5000 });
    await page.waitForFunction(() => {
      const el = document.querySelector('#editor-wrap .editor img');
      return !!el && el.complete && el.naturalWidth > 0;
    });
    const src = await img.getAttribute('src');
    assert.match(String(src), /^\/api\/attachments\/att/);

    // Close overlay (flushes debounced note save) and verify persistence in backend.
    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(300);

    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.match(saved.data.note || '', /\/api\/attachments\/att/);
  });
});
