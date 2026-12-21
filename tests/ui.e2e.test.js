'use strict';

/**
 * UI browser E2E (part 1/8).
 */
const test = require('node:test');
const {
  assert, startTestServer, createCookieClient, withPage, setupAlice, loginInBrowser,
  currentIsoWeekBounds, openTask, closeTask, setRangeByOffsets, selectText, clickInText,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
  EDITOR, PNG_BASE64,
} = require('./helpers/e2e-ui');

test('UI E2E: Login-Screen, erfolgreicher Login und leere Inbox', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await setupAlice(srv);

  await withPage(t, async (page) => {
    await page.goto(srv.baseUrl + '/');
    // Auth gate must appear (protected app).
    await page.locator('.auth-card').waitFor();
    await assert.doesNotReject(() => page.locator('#auth-user').waitFor({ timeout: 2000 }));
    await assert.doesNotReject(() => page.locator('#auth-pass').waitFor({ timeout: 2000 }));

    // Wrong password shows an error.
    await page.locator('#auth-user').fill('alice');
    await page.locator('#auth-pass').fill('falsch');
    await page.locator('.auth-submit').click();
    await page.locator('#auth-err').waitFor();
    await page.waitForFunction(() => (document.querySelector('#auth-err')?.textContent || '').trim().length > 0);
    const errText = await page.locator('#auth-err').textContent();
    assert.match(String(errText), /falsch|fehlgeschlagen|401|ungültig|Invalid|wrong|failed/i);

    // Correct login.
    await page.locator('#auth-pass').fill('geheim');
    await page.locator('.auth-submit').click();
    await page.locator('[data-nav="today"]').waitFor();
    await assert.doesNotReject(() => page.locator('#main').waitFor({ timeout: 2000 }));
    // HEUTE is the default landing view.
    const todayText = await page.locator('#main').textContent();
    assert.match(todayText || '', /Heute|Today/i);
    // The empty inbox still renders correctly.
    await page.locator('[data-nav="inbox"]').click();
    const mainText = await page.locator('#main').textContent();
    assert.match(mainText || '', /Inbox/i);
  }, { allow401: true });
});

test('UI E2E: Task anlegen, im Backend vorhanden, abhaken -> Done, re-open', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);

    // Create a new task via quick-add in the inbox.
    await page.locator('#qa').waitFor();
    await page.locator('#qa').fill('Mein erster Task');
    await page.locator('#qa-btn').click();

    // Task appears in the list.
    await page.locator('.task .title').waitFor();
    const titles = await page.locator('.task .title').allTextContents();
    assert.ok(titles.some((x) => x.includes('Mein erster Task')));

    // Backend persistence: the task really exists (real API state, not just DOM).
    const state = await alice('GET', '/api/state');
    assert.equal(state.status, 200);
    const created = (state.data.tasks || []).find((t) => t.title === 'Mein erster Task');
    assert.ok(created, 'Task muss im Snapshot existieren');
    assert.equal(created.list, 'inbox');
    assert.equal(created.done, false);

    // Check off.
    await page.locator('.task .check').first().click();
    // After checking off, the task disappears from the inbox view (open tasks only).
    await page.waitForTimeout(300);
    const inboxTitles = await page.locator('.task .title').allTextContents();
    assert.ok(!inboxTitles.some((x) => x.includes('Mein erster Task')));

    // It must be visible in Done.
    await page.locator('[data-nav="done"]').click();
    await page.locator('.task .title').first().waitFor();
    const doneTitles = await page.locator('.task .title').allTextContents();
    assert.ok(doneTitles.some((x) => x.includes('Mein erster Task')));

    // Re-open via the check in Done.
    await page.locator('.task .check').first().click();
    await page.waitForTimeout(300);
    await page.locator('[data-nav="inbox"]').click();
    await page.locator('.task .title').first().waitFor();
    const reopened = await page.locator('.task .title').allTextContents();
    assert.ok(reopened.some((x) => x.includes('Mein erster Task')));
  });
});

test('UI E2E: opening Account modal does not overwrite list search (autofill regression)', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const a = await alice('POST', '/api/tasks', { title: 'Alpha planen', list: 'inbox' });
  const b = await alice('POST', '/api/tasks', { title: 'Beta reviewen', list: 'inbox' });
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task').first().waitFor();

    // Filter the list so we can detect accidental overwrite/clear.
    await page.locator('#list-search').fill('Alpha');
    await page.waitForTimeout(200);
    let titles = await page.locator('.task .title').allTextContents();
    assert.deepEqual(titles, ['Alpha planen']);

    // Open Account/Settings modal (contains password fields that used to trigger autofill).
    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('[data-testid="account-title"]').waitFor();
    // Switch to Security tab where password fields live (fields exist in DOM either way).
    await page.locator('[data-settings-tab="security"]').click();
    await page.locator('#pw-old').waitFor({ state: 'attached' });

    // The hidden username field must exist so password managers have a correct target.
    const usernameField = page.locator('input[name="username"][autocomplete="username"]');
    await usernameField.waitFor({ state: 'attached' });
    assert.equal(await usernameField.getAttribute('value'), 'alice');

    // Search value and filtered results must remain unchanged.
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#list-search').inputValue(), 'Alpha');
    titles = await page.locator('.task .title').allTextContents();
    assert.deepEqual(titles, ['Alpha planen']);
  });
});

test('UI E2E: Suche filtert Tasks und leeren Zustand korrekt anzeigen', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  // Create two tasks via API (setup independent of quick-add).
  const a = await alice('POST', '/api/tasks', { title: 'Alpha planen', list: 'inbox' });
  const b = await alice('POST', '/api/tasks', { title: 'Beta reviewen', list: 'inbox' });
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task').first().waitFor();
    let titles = await page.locator('.task .title').allTextContents();
    assert.equal(titles.length, 2);

    // Searching for "Alpha" filters down to one hit.
    await page.locator('#list-search').fill('Alpha');
    await page.waitForTimeout(200);
    titles = await page.locator('.task .title').allTextContents();
    assert.deepEqual(titles, ['Alpha planen']);

    // A search without hits shows the empty state.
    await page.locator('#list-search').fill('zzzz-gibt-es-nicht');
    await page.waitForTimeout(200);
    const count = await page.locator('.task').count();
    assert.equal(count, 0);
    const mainText = await page.locator('#main').textContent();
    assert.match(mainText || '', /Nichts gefunden|Keine/i);
  });
});

test('UI E2E: open task overlay, change title, save note, close', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const created = await alice('POST', '/api/tasks', { title: 'Overlay-Test', list: 'inbox', notes: '' });
  assert.equal(created.status, 201);
  const taskId = created.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title').first().waitFor();

    // Open overlay by clicking the task title.
    await page.locator('.task .title', { hasText: 'Overlay-Test' }).first().click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    await page.locator('[data-testid="overlay-title"]').waitFor();

    // Field labels live inside the pill and are separated from the value.
    // (Liste, Priorität, Projekt, Tags, Fällig; Owner field is hidden without a shared project)
    assert.equal(await page.locator('.field-pill:not([hidden]) .field-label').count(), 5);
    assert.equal(await page.locator('.field-pill select').count(), 0);
    await page.locator('#f-prio-trigger').click();
    await page.locator('#f-prio-menu .field-option[data-value="1"]').click();
    await page.waitForTimeout(200);
    assert.match((await page.locator('#f-prio-value').textContent()) || '', /1 \(kritisch\)/);
    const priorityState = await alice('GET', '/api/state');
    const priorityTask = (priorityState.data.tasks || []).find((x) => x.id === taskId);
    assert.equal(priorityTask.priority, 1);
    await page.locator('#f-prio-trigger').click();
    await page.locator('#f-prio-menu').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#f-prio-menu').isVisible(), false);
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'f-prio-trigger');
    assert.equal(
      await page.locator('.field-pill .field-label').first().evaluate((el) => getComputedStyle(el).borderRightWidth),
      '1px'
    );
    const addSubColor = await page.locator('#ov-add-sub').evaluate((el) => getComputedStyle(el).color);
    const bodyColor = await page.evaluate(() => getComputedStyle(document.body).color);
    assert.equal(addSubColor, bodyColor);

    // Done and waiting controls share the same compact header geometry.
    const doneBox = await page.locator('#f-done-pill').boundingBox();
    const waitBox = await page.locator('#f-wait-btn').boundingBox();
    assert.ok(Math.abs(doneBox.height - waitBox.height) < 1);
    assert.ok(Math.abs(doneBox.width - waitBox.width) < 1);

    // Close sits at the far right, after the destructive delete action.
    const closeBox = await page.locator('#ov-close').boundingBox();
    const deleteBox = await page.locator('#ov-del').boundingBox();
    assert.ok(closeBox.x > deleteBox.x, 'close button must be right of delete');

    // Change title.
    const titleInput = page.locator('[data-testid="overlay-title"]');
    await titleInput.fill('Overlay-Test changed');
    // Trigger blur/commit (title commits on Tab/blur).
    await page.locator('[data-testid="overlay-title"]').press('Tab');
    await page.waitForTimeout(400);

    // Enter a note (contenteditable editor in the overlay).
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await editor.click();
    await page.keyboard.type('Notiz aus E2E');
    // Wait for autosave (debounced).
    await page.waitForTimeout(1200);

    // Close overlay.
    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 0);

    // Change must be persisted in backend.
    const state = await alice('GET', '/api/state');
    const task = (state.data.tasks || []).find((t) => t.id === taskId);
    assert.ok(task);
    assert.equal(task.title, 'Overlay-Test changed');
    // The backend stores the note in the `note` field (the editor's HTML string).
    assert.match(task.note || '', /Notiz aus E2E/);
  });
});

test('UI E2E: Tags-Ansicht rendert und zeigt vorhandene Tags', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Mit Tag', list: 'inbox', tags: ['arbeit', 'dringend'] });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-nav="tags"]').click();
    await page.waitForTimeout(300);
    const mainText = await page.locator('#main').textContent();
    assert.match(mainText || '', /arbeit/);
    assert.match(mainText || '', /dringend/);
  });
});
