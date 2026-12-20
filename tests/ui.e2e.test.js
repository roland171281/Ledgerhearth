'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

/**
 * Browser E2E tests (Playwright, state of the art) against the real running app.
 *
 * - real myTODOs server (in-memory PGlite) on localhost
 * - echter Chromium/Chrome-Browser via Playwright (System-Chrome, headless)
 * - the UI runs as in real operation (index.html + js/main.js)
 *
 * The tests safeguard the most important user flows against refactoring breakage.
 */
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome-stable';

async function withPage(t, fn, { allow401 = false, allowStatuses = [] } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();

  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];

  page.on('pageerror', (err) => {
    pageErrors.push(String(err && err.stack ? err.stack : err));
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (allow401 && /status of 401\b/i.test(text)) return;
    if (allowStatuses.some((code) => new RegExp(`status of ${code}\\b`, 'i').test(text))) return;
    consoleErrors.push(text);
  });
  page.on('response', (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 500) {
      badResponses.push(`${status} ${url}`);
    } else if (status === 404 && !url.includes('/api/tasks/')) {
      badResponses.push(`${status} ${url}`);
    }
  });

  try {
    await fn(page);
    assert.deepEqual(pageErrors, [], `Unexpected uncaught pageerror(s): ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console.error(s): ${consoleErrors.join(' | ')}`);
    assert.deepEqual(badResponses, [], `Unexpected HTTP 404/5xx response(s): ${badResponses.join(' | ')}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function setupAlice(srv) {
  // Create user directly via API (faster/more robust than UI setup for each test).
  const alice = createCookieClient(srv.baseUrl);
  const res = await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim', displayName: 'Alice' });
  assert.equal(res.status, 201);
  return alice;
}

async function loginInBrowser(page, baseUrl, { username = 'alice', password = 'geheim' } = {}) {
  await page.goto(baseUrl + '/');
  await page.locator('.auth-card').waitFor();
  await page.locator('#auth-user').fill(username);
  await page.locator('#auth-pass').fill(password);
  await page.locator('.auth-submit').click();
  // After login the app shell must become visible; HEUTE is the default view.
  await page.locator('[data-nav="today"]').waitFor();
  await page.locator('#main').waitFor();
  // Most tests exercise the list views; start them from the inbox.
  await page.locator('[data-nav="inbox"]').click();
}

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

/**
 * Returns local YYYY-MM-DD strings for Monday and Saturday of the current ISO week.
 */
function currentIsoWeekBounds() {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const isoDay = (d.getDay() + 6) % 7; // Mon=0 .. Sun=6
  const mon = new Date(d.getTime() - isoDay * 864e5);
  const sat = new Date(mon.getTime() + 5 * 864e5);
  const fmt = (x) =>
    x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  return { monStr: fmt(mon), satStr: fmt(sat) };
}

test('UI E2E: Week view shows tasks without hours, toggles comments, collapses days and hides empty days', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  const { monStr, satStr } = currentIsoWeekBounds();
  const tMon = await alice('POST', '/api/tasks', { title: 'Montags-Aufgabe', list: 'working' });
  await alice('PUT', `/api/tasks/${tMon.data.id}/work/${monStr}`, { hours: 2 });
  await alice('POST', `/api/tasks/${tMon.data.id}/comments`, {
    text: 'Montag-Kommentar',
    createdAt: `${monStr}T10:00:00`,
  });
  const noHours = await alice('POST', '/api/tasks', { title: 'Ohne Stunden', list: 'backlog' });
  await alice('PUT', `/api/tasks/${noHours.data.id}/work/${monStr}`, { hours: 0 });
  const quoted = await alice('POST', '/api/tasks', { title: 'Zitat "Test" & <b>', list: 'working' });
  await alice('PUT', `/api/tasks/${quoted.data.id}/work/${monStr}`, { hours: 1 });
  const longWeek = await alice('POST', '/api/tasks', {
    title: 'Wochenaufgabe mit sehr langem Titel ' + 'Y'.repeat(120),
    list: 'working',
  });
  await alice('PUT', `/api/tasks/${longWeek.data.id}/work/${monStr}`, { hours: 1 });
  await alice('POST', `/api/days/${monStr}/extras`, { title: 'Extra ohne Stunden', hours: 0 });
  const doneNoHours = await alice('POST', '/api/tasks', { title: 'Erledigt ohne Stunden', list: 'working' });
  await alice('PATCH', `/api/tasks/${doneNoHours.data.id}`, {
    done: true,
    completedAt: `${monStr}T11:30:00`,
  });
  await alice('PUT', `/api/days/${monStr}/notes`, { notes: '<p>Geheime Tagesnotiz</p>' });
  for (let i = 1; i <= 10; i++) {
    const extraTask = await alice('POST', '/api/tasks', { title: `Viele Aufgaben ${i}`, list: 'backlog' });
    await alice('PUT', `/api/tasks/${extraTask.data.id}/work/${monStr}`, { hours: 1 });
    await alice('POST', `/api/tasks/${extraTask.data.id}/comments`, {
      text: `Viel Kommentar ${i}`,
      createdAt: `${monStr}T11:00:00`,
    });
  }
  const longNow = new Date();
  const longDate = new Date(longNow.getFullYear(), longNow.getMonth(), 20);
  while (longDate.getDay() === 0 || longDate.getDay() === 6) longDate.setDate(longDate.getDate() + 1);
  const longDateStr = longDate.getFullYear() + '-' + String(longDate.getMonth() + 1).padStart(2, '0') + '-' + String(longDate.getDate()).padStart(2, '0');
  const longTask = await alice('POST', '/api/tasks', {
    title: 'Sehr langer Aufgabentitel ' + 'X'.repeat(120),
    list: 'backlog',
  });
  await alice('PUT', `/api/tasks/${longTask.data.id}/work/${longDateStr}`, { hours: 1 });

  const zeroDate = new Date(longNow.getFullYear(), longNow.getMonth(), 22);
  while (zeroDate.getDay() === 0 || zeroDate.getDay() === 6) zeroDate.setDate(zeroDate.getDate() + 1);
  const zeroDateStr = zeroDate.getFullYear() + '-' + String(zeroDate.getMonth() + 1).padStart(2, '0') + '-' + String(zeroDate.getDate()).padStart(2, '0');
  for (let i = 1; i <= 4; i++) {
    const zeroTask = await alice('POST', '/api/tasks', { title: `Ohne Stunden ${i}`, list: 'working' });
    await alice('PUT', `/api/tasks/${zeroTask.data.id}/work/${zeroDateStr}`, { hours: 0 });
  }

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-nav="today"]').click();
    await page.locator('.day-total').waitFor();
    const dayTotalBox = await page.locator('.day-total').boundingBox();
    await page.locator('.nav-week-btn').click();
    await page.locator('.week-grid').waitFor();
    const weekCommentsBox = await page.locator('#week-comments-toggle').boundingBox();
    assert.equal(weekCommentsBox.width, dayTotalBox.width);
    assert.equal(weekCommentsBox.height, dayTotalBox.height);

    // Only days with entries; Monday has tasks, all other days are hidden.
    assert.equal(await page.locator('.week-day').count(), 1);
    const weekText = await page.locator('.week-grid').textContent();
    assert.match(weekText || '', /Montags-Aufgabe/);
    assert.match(weekText || '', /Ohne Stunden/);
    assert.match(weekText || '', /Erledigt ohne Stunden/);
    assert.doesNotMatch(weekText || '', /Montag-Kommentar/);
    assert.doesNotMatch(weekText || '', /Geheime Tagesnotiz/);
    assert.equal(await page.locator('.week-grid .week-hours.empty').count() >= 2, true);

    // Week rows use the compact month-style representation: no inner badges,
    // no per-day counters and no rounded cards around each entry.
    assert.equal(await page.locator('.week-day .day-count, .week-day .day-comments, .week-day .day-hours').count(), 0);
    assert.equal(await page.locator('.week-day-total').count(), 1);
    assert.equal(await page.locator('.week-hours .ui-icon').count(), 0);
    const weekRowStyle = await page.locator('.week-item').first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { borderTop: s.borderTopWidth, radius: s.borderRadius, background: s.backgroundColor };
    });
    assert.deepEqual(weekRowStyle, { borderTop: '0px', radius: '0px', background: 'rgba(0, 0, 0, 0)' });
    const weekHoursStyle = await page.locator('.week-hours').first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { background: s.backgroundColor, radius: s.borderRadius };
    });
    assert.deepEqual(weekHoursStyle, { background: 'rgba(0, 0, 0, 0)', radius: '0px' });
    const quotedTitle = page.locator('.week-item-title', { hasText: 'Zitat "Test" & <b>' });
    assert.equal(await quotedTitle.count(), 1);
    assert.equal(await quotedTitle.getAttribute('title'), 'Zitat "Test" & <b>');
    assert.equal(await quotedTitle.textContent(), 'Zitat "Test" & <b>');
    assert.equal(await quotedTitle.locator('b').count(), 0);
    const longWeekTitle = page.locator('.week-item-title', { hasText: 'Wochenaufgabe mit sehr langem Titel' });
    assert.equal(await longWeekTitle.evaluate((el) => getComputedStyle(el).textOverflow), 'ellipsis');
    assert.ok((await longWeekTitle.evaluate((el) => el.closest('.week-item').getBoundingClientRect().height)) < 24);
    assert.ok((await page.locator('.week-item-extra .week-hours.empty').count()) >= 1);
    assert.match((await page.locator('#week-comments-toggle').textContent()) || '', /11/);

    // Task rows alternate very subtly so hours are easier to follow.
    const weekRowBackgrounds = await page.locator('.week-item').evaluateAll((items) =>
      items.slice(0, 2).map((el) => getComputedStyle(el).backgroundColor)
    );
    assert.equal(weekRowBackgrounds[0], 'rgba(0, 0, 0, 0)');
    assert.notEqual(weekRowBackgrounds[1], 'rgba(0, 0, 0, 0)');

    // Comments are off by default and toggle like HEUTE.
    const commentsToggle = page.locator('#week-comments-toggle');
    assert.equal(await commentsToggle.getAttribute('aria-pressed'), 'false');
    await commentsToggle.click();
    assert.equal(await commentsToggle.getAttribute('aria-pressed'), 'true');
    assert.match((await page.locator('.week-grid').textContent()) || '', /Montag-Kommentar/);
    await commentsToggle.click();
    assert.doesNotMatch((await page.locator('.week-grid').textContent()) || '', /Montag-Kommentar/);

    // The top bar expands/collapses and must not navigate. Only the lower
    // body opens the day.
    const monday = page.locator('.week-day').first();
    const mondayHead = monday.locator('.week-day-head');
    await mondayHead.click();
    assert.equal(await mondayHead.getAttribute('aria-expanded'), 'false');
    assert.equal(await monday.locator('.week-day-body').isVisible(), false);
    assert.match((await page.locator('#main h1').textContent()) || '', /Wochenansicht|Week/i);
    await mondayHead.press('Enter');
    assert.equal(await mondayHead.getAttribute('aria-expanded'), 'true');
    assert.equal(await monday.locator('.week-day-body').isVisible(), true);

    await monday.locator('.week-day-body').click();
    await page.locator('.day-head').waitFor();
    assert.match((await page.locator('#main h1').textContent()) || '', /Montag|Monday/i);
    assert.equal(await page.locator('.calendar-mode-toggle [data-calendar-mode="day"]').getAttribute('aria-pressed'), 'true');

    // Day -> week -> day keeps the entered day, not "today".
    await page.locator('.calendar-mode-toggle [data-calendar-mode="week"]').click();
    await page.locator('.week-grid').waitFor();
    assert.equal(await page.locator('.calendar-mode-toggle [data-calendar-mode="week"]').getAttribute('aria-pressed'), 'true');
    await page.locator('.calendar-mode-toggle [data-calendar-mode="day"]').click();
    await page.locator('.day-head').waitFor();
    assert.match((await page.locator('#main h1').textContent()) || '', /Montag|Monday/i);
    await page.locator('.calendar-mode-toggle [data-calendar-mode="week"]').click();
    await page.locator('.week-grid').waitFor();

    // The same view has a month archive: all weekdays, compact cells, no comments.
    await page.locator('.calendar-mode-toggle [data-calendar-mode="month"]').click();
    await page.locator('.month-calendar').waitFor();
    const monthCommentsBox = await page.locator('#week-comments-toggle').boundingBox();
    assert.equal(monthCommentsBox.width, weekCommentsBox.width);
    assert.equal(monthCommentsBox.height, weekCommentsBox.height);
    assert.match((await page.locator('#main h1').textContent()) || '', /Monatsansicht|Month/i);
    assert.ok((await page.locator('.month-week-row').count()) >= 4);
    assert.ok((await page.locator('.month-cell[data-date]').count()) > 20, 'all workdays of the month must be visible');
    assert.ok((await page.locator('.month-cell.status-empty').count()) > 0, 'empty weekdays keep their calendar cell');
    assert.equal(await page.locator('#week-comments-toggle').isDisabled(), true);
    assert.equal(await page.locator('.month-cell .day-comments').count(), 0);
    assert.equal(await page.locator('.month-cell .day-count, .month-cell .week-hours').count(), 0);
    const hiddenWeekendCells = await page.locator('.month-cell[data-date]').evaluateAll((els) =>
      els.filter((e) => {
        const wd = new Date(e.dataset.date + 'T12:00:00').getDay();
        return wd === 0 || wd === 6;
      }).length
    );
    assert.equal(hiddenWeekendCells, 0, 'weekends without entries stay hidden');
    assert.equal(await page.locator('.month-cell input, .month-cell textarea, .month-cell [contenteditable="true"]').count(), 0);

    // Month navigation stays in month mode.
    const monthTitle = (await page.locator('#main h1').textContent()) || '';
    await page.locator('#w-prev').click();
    await page.locator('.month-calendar').waitFor();
    assert.notEqual((await page.locator('#main h1').textContent()) || '', monthTitle);
    assert.equal(await page.locator('.calendar-mode-toggle [data-calendar-mode="month"]').getAttribute('aria-pressed'), 'true');
    await page.locator('#w-next').click();
    await page.locator('.month-calendar').waitFor();
    assert.equal((await page.locator('#main h1').textContent()) || '', monthTitle);

    // Long days fill all available lines before showing "+N weitere".
    await page.waitForTimeout(300);
    const mondayCell = page.locator(`.month-cell[data-date="${monStr}"]`);
    assert.ok((await mondayCell.locator('.month-item:not([hidden])').count()) >= 2, 'month cells must show all lines that fit');
    assert.match((await mondayCell.locator('.month-more').textContent()) || '', /^\+\d+ weitere$/);
    const moreGap = await mondayCell.locator('.month-day-body').evaluate((el) => {
      const visible = [...el.querySelectorAll('.month-item')].filter((item) => !item.hidden);
      const more = el.querySelector('.month-more');
      if (!visible.length || !more || more.hidden) return 0;
      return more.getBoundingClientRect().top - visible[visible.length - 1].getBoundingClientRect().bottom;
    });
    assert.ok(moreGap < 40, 'hidden task rows must not leave a large gap before "+N weitere"');
    const hiddenItem = mondayCell.locator('.month-item[hidden]').first();
    if (await hiddenItem.count()) {
      assert.equal(await hiddenItem.evaluate((el) => getComputedStyle(el).display), 'none');
    }
    assert.equal(
      await mondayCell.locator('.month-item-title').first().evaluate((el) => getComputedStyle(el).textOverflow),
      'ellipsis'
    );
    const longRow = page.locator(`.month-cell[data-date="${longDateStr}"] .month-item`).first();
    assert.ok((await longRow.evaluate((el) => el.getBoundingClientRect().height)) < 24,
      'very long titles must stay on one compact line');
    assert.equal(
      await longRow.locator('.month-item-title').evaluate((el) => getComputedStyle(el).textOverflow),
      'ellipsis'
    );
    const zeroCell = page.locator(`.month-cell[data-date="${zeroDateStr}"]`);
    assert.equal(await zeroCell.locator('.month-item:not([hidden])').count(), 4,
      'tasks without hours must render as normal compact rows');
    assert.equal(await zeroCell.locator('.month-more').isVisible(), false,
      'four compact zero-hour rows fit without a "+N" line');
    assert.ok(await zeroCell.locator('.month-item').first().evaluate((el) => el.getBoundingClientRect().height) < 24,
      'the zero-hour dash must not get the global empty-state padding');

    // A month cell opens the day view.
    await page.locator(`.month-cell[data-date="${monStr}"]`).click();
    await page.locator('#main h1').waitFor();
    assert.match((await page.locator('#main h1').textContent()) || '', /Montag|Monday/i);
    await page.locator('.calendar-mode-toggle [data-calendar-mode="week"]').click();
    await page.locator('#main h1').waitFor();
    assert.match((await page.locator('#main h1').textContent()) || '', /Wochenansicht|Week/i);

    // Read-only contract: no inputs/editors inside the week grid.
    assert.equal(await page.locator('.week-grid input, .week-grid textarea, .week-grid [contenteditable="true"]').count(), 0);

    // Log Saturday work via API -> reload week view -> Saturday appears as a second card.
    const tSat = await alice('POST', '/api/tasks', { title: 'Samstags-Einsatz', list: 'backlog' });
    await alice('PUT', `/api/tasks/${tSat.data.id}/work/${satStr}`, { hours: 1.5 });
    await page.locator('#w-prev').click();
    await page.locator('#w-next').click();
    await page.locator('.week-day').nth(1).waitFor();
    assert.equal(await page.locator('.week-day').count(), 2);
    assert.match((await page.locator('.week-grid').textContent()) || '', /Samstags-Einsatz/);

    // Weekend entries appear in the month archive only when they exist.
    // Visibility is month-wide per weekday: an active Saturday shows ALL
    // Saturdays of the month, but the Sunday column stays hidden while no
    // Sunday in the month has activity. Cells are never stretched.
    await page.locator('.calendar-mode-toggle [data-calendar-mode="month"]').click();
    await page.locator(`.month-cell[data-date="${satStr}"]`).waitFor();
    assert.match((await page.locator('.month-calendar').textContent()) || '', /Samstags-Einsatz/);
    assert.equal(await page.locator(`.month-cell[data-date="${satStr}"]`).count(), 1);
    const monthWeekendDates = await page.locator('.month-cell[data-date]').evaluateAll((els) =>
      els.map((e) => e.dataset.date).filter((ds) => {
        const wd = new Date(ds + 'T12:00:00').getDay();
        return wd === 0 || wd === 6;
      }).sort()
    );
    const [satY, satM] = satStr.split('-').map(Number);
    const expectedWeekends = [];
    for (let day = 1; day <= 31; day++) {
      const dt = new Date(satY, satM - 1, day, 12);
      if (dt.getMonth() !== satM - 1) break;
      if (dt.getDay() === 6) {
        expectedWeekends.push(`${satY}-${String(satM).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
      }
    }
    assert.deepEqual(monthWeekendDates, expectedWeekends.sort(),
      'an active Saturday shows every Saturday, but no Sunday column without Sunday activity');
    const satBox = await page.locator(`.month-cell[data-date="${satStr}"]`).boundingBox();
    const satDate = new Date(satStr + 'T12:00:00');
    const friDate = new Date(satDate);
    friDate.setDate(friDate.getDate() - 1);
    const friStr = `${friDate.getFullYear()}-${String(friDate.getMonth() + 1).padStart(2, '0')}-${String(friDate.getDate()).padStart(2, '0')}`;
    const friBox = await page.locator(`.month-cell[data-date="${friStr}"]`).boundingBox();
    assert.ok(satBox.x > friBox.x, 'Saturday sits right of Friday in the same week row');
    assert.ok(Math.abs(satBox.y - friBox.y) < 2, 'Saturday shares the Friday week row');
    assert.ok(Math.abs(satBox.width - friBox.width) < 2,
      'Saturday has the same column width as Friday (not stretched)');

    // Sunday-only month: an active Sunday shows all seven days — the
    // Saturday column stays as a placeholder so Sunday keeps column 7.
    const nextMonthBase = new Date(satY, satM, 1, 12);
    const ny = nextMonthBase.getFullYear();
    const nm = nextMonthBase.getMonth();
    let nextSunDate = null;
    const expectedNextWeekends = [];
    for (let day = 1; day <= 31; day++) {
      const dt = new Date(ny, nm, day, 12);
      if (dt.getMonth() !== nm) break;
      const ds = `${ny}-${String(nm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (dt.getDay() === 0 && !nextSunDate) nextSunDate = dt;
      if (dt.getDay() === 0 || dt.getDay() === 6) expectedNextWeekends.push(ds);
    }
    assert.ok(nextSunDate, 'next month has a Sunday');
    const nextSunStr = `${nextSunDate.getFullYear()}-${String(nextSunDate.getMonth() + 1).padStart(2, '0')}-${String(nextSunDate.getDate()).padStart(2, '0')}`;
    const tSun = await alice('POST', '/api/tasks', { title: 'Sonntags-Einsatz', list: 'backlog' });
    await alice('PUT', `/api/tasks/${tSun.data.id}/work/${nextSunStr}`, { hours: 1 });
    await page.locator('#w-next').click();
    await page.locator(`.month-cell[data-date="${nextSunStr}"]`).waitFor();
    const nextMonthWeekendDates = await page.locator('.month-cell[data-date]').evaluateAll((els) =>
      els.map((e) => e.dataset.date).filter((ds) => {
        const wd = new Date(ds + 'T12:00:00').getDay();
        return wd === 0 || wd === 6;
      }).sort()
    );
    assert.deepEqual(nextMonthWeekendDates, expectedNextWeekends.sort(),
      'an active Sunday (without any Saturday) still shows all seven days');
    await page.locator('#w-prev').click();
    await page.locator(`.month-cell[data-date="${satStr}"]`).waitFor();
  });
});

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

    // Update task hours and verify day total recalculates.
    const hoursInp = page.locator('#sec-worked .hours-input').first();
    await hoursInp.fill('2,5');
    await hoursInp.dispatchEvent('change');
    await page.waitForTimeout(300);
    assert.match((await page.locator('#day-total').textContent()) || '', /2,5h/);

    // Add an extra ("work without a task") entry.
    await page.locator('#extra-input').fill('Team-Sync');
    await page.locator('#extra-add').click();
    await page.locator('#sec-extras .extra-row').waitFor();
    assert.match((await page.locator('#sec-extras').textContent()) || '', /Team-Sync/);

    // Add inline comment on worked task.
    await page.locator('#sec-worked .c-btn').first().click();
    await page.locator('.mini-comments input').fill('Fortschritt dokumentiert');
    await page.locator('.mini-comments input').press('Enter');
    await page.waitForTimeout(300);

    const state = await alice('GET', '/api/state');
    const savedTask = state.data.tasks.find((x) => x.id === task.data.id);
    assert.equal(savedTask.workHours[today], 2.5);
    assert.ok((savedTask.comments || []).some((c) => c.text === 'Fortschritt dokumentiert'));
    assert.ok((state.data.days[today]?.extras || []).some((e) => e.title === 'Team-Sync'));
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
    await page.locator('.trash-backdrop .tok-row button', { hasText: 'Wiederherstellen' }).click();
    await page.waitForTimeout(300);

    const restoredFromTrash = await alice('GET', `/api/tasks/${taskId}`);
    assert.equal(restoredFromTrash.status, 200);
    assert.equal(restoredFromTrash.data.title, 'Historie-Aufgabe');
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

test('UI E2E: editor toolbar menus, slash command, bubble and paste modes', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const created = await alice('POST', '/api/tasks', { title: 'Editor UX', list: 'inbox' });
  const taskId = created.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Editor UX' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await editor.click();

    // Divider works even when the editor started with a bare text line.
    await page.keyboard.type('Linie');
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="hr"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 1);
    assert.match(await editor.innerText(), /Linie/);
    await page.keyboard.type('Erster Absatz');

    // Toolbar menu converts the current block to a heading.
    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();
    await page.locator('#editor-wrap .editor-menu').waitFor();
    assert.equal(await page.locator('#editor-wrap .editor-menu .menu-item').count(), 4);
    assert.equal(await page.locator('#editor-wrap .editor-menu [data-cmd="h1"]').count(), 1);
    await page.locator('#editor-wrap .editor-menu [data-cmd="h2"]').click();
    await page.waitForFunction(() => /Erster Absatz/.test(document.querySelector('#editor-wrap .editor h2')?.textContent || ''));

    // Slash menu filters and converts the new block to a quote.
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/zit');
    await page.locator('#editor-wrap .editor-menu').waitFor();
    assert.match(await page.locator('#editor-wrap .editor-menu').innerText(), /Zitat/);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !!document.querySelector('#editor-wrap .editor blockquote'));
    assert.doesNotMatch(await page.locator('#editor-wrap .editor blockquote').innerText(), /\/zit/);

    // Paste demo opens the paste bar; modes switch between rich, structure and plain text.
    await page.keyboard.type('ZitatText');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Text ');
    await page.locator('#editor-wrap .tb-btn[data-menu="more"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="pasteDemo"]').click();
    await page.locator('#editor-wrap .paste-bar').waitFor();
    await page.waitForFunction(() => /Elafonisi-Strand/.test(document.querySelector('#editor-wrap .editor')?.textContent || ''));
    assert.equal(await page.locator('#editor-wrap .editor span[style]').count(), 1);
    assert.doesNotMatch(await page.locator('#editor-wrap .editor').innerHTML(), /background-color/i);

    await page.locator('#editor-wrap .paste-bar [data-paste="structure"]').click();
    assert.equal(await page.locator('#editor-wrap .editor span[style]').count(), 0);
    assert.equal(await page.locator('#editor-wrap .editor a').count(), 1);
    assert.equal(await page.locator('#editor-wrap .editor code').count(), 1);

    await page.locator('#editor-wrap .paste-bar [data-paste="text"]').click();
    assert.equal(await page.locator('#editor-wrap .editor a').count(), 0);
    assert.equal(await page.locator('#editor-wrap .editor code').count(), 0);
    assert.match(await page.locator('#editor-wrap .editor').textContent(), /Elafonisi-Strand/);

    // Selection bubble: bold the word, then clear its formatting via the bubble.
    const selectKreta = async () => {
      await page.evaluate(() => {
        const root = document.querySelector('#editor-wrap .editor');
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const i = node.textContent.indexOf('Kreta');
          if (i !== -1) {
            const r = document.createRange();
            r.setStart(node, i);
            r.setEnd(node, i + 5);
            const s = window.getSelection();
            s.removeAllRanges();
            s.addRange(r);
            break;
          }
        }
      });
    };
    await selectKreta();
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="bold"]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor b, #editor-wrap .editor strong')].some((el) => el.textContent.includes('Kreta')));

    await selectKreta();
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="clear"]').click();
    await page.waitForFunction(() => ![...document.querySelectorAll('#editor-wrap .editor b, #editor-wrap .editor strong')].some((el) => el.textContent.includes('Kreta')));

    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(300);
    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.match(saved.data.note || '', /Linie/);
    assert.match(saved.data.note || '', /<hr>/);
    assert.match(saved.data.note || '', /<blockquote>/);
    assert.doesNotMatch(saved.data.note || '', /\/zit/);
    assert.match(saved.data.note || '', /Elafonisi-Strand/);
  });
});

test('UI E2E: clear formatting keeps block structure and unselected inline styles', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const note = '<p>Ein <b>fetter Text</b> mit <span style="font-size:11px;color:#166534">kleinerem Text</span> und <a href="https://example.com">Link</a>.</p><p>Zweiter Absatz mit <strong>Bold</strong>.</p>';
  const created = await alice('POST', '/api/tasks', { title: 'ClearFormat', list: 'inbox', note });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'ClearFormat' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');

    const selectRange = async (startText, startOffset, endText, endOffset) => {
      await page.evaluate(({ startText, startOffset, endText, endOffset }) => {
        const root = document.querySelector('#editor-wrap .editor');
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let sn = null, en = null, n;
        while ((n = walker.nextNode())) {
          if (!sn && n.textContent.includes(startText)) sn = n;
          if (n.textContent.includes(endText)) { en = n; if (startText === endText) break; }
        }
        const r = document.createRange();
        r.setStart(sn, sn.textContent.indexOf(startText) + startOffset);
        r.setEnd(en, en.textContent.indexOf(endText) + endOffset);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
      }, { startText, startOffset, endText, endOffset });
    };

    // Partial selection inside a styled span keeps the style on the rest.
    await selectRange('kleinerem Text', 0, 'kleinerem Text', 9);
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="clear"]').click();
    await page.waitForFunction(() => {
      const html = document.querySelector('#editor-wrap .editor')?.innerHTML || '';
      return html.includes('kleinerem<span style=') || html.includes('kleinerem <span');
    });

    // Selection across two paragraphs must not nest paragraphs or add lines.
    await selectRange('fetter Text', 0, 'Zweiter Absatz', 7);
    await page.locator('#editor-wrap .editor-bubble').waitFor();
    await page.locator('#editor-wrap .editor-bubble [data-cmd="clear"]').click();
    const html = await editor.innerHTML();
    assert.equal(await editor.locator('p').count(), 2);
    assert.doesNotMatch(html, /<p>\s*<p/);
    assert.match(html, /<p>Ein fetter Text/);
    assert.match(html, /Zweiter Absatz mit <strong>Bold<\/strong>/);
    assert.match(html, /Dritter|Absatz/);
  });
});

test('UI E2E: editor undo/redo and screenshot insertion', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const created = await alice('POST', '/api/tasks', {
    title: 'UndoRedo',
    list: 'inbox',
    note: '<p>Ein <b>fetter</b> Text</p>',
  });
  const taskId = created.data.id;
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.evaluate((b64) => {
      let calls = 0;
      window.electronBridge = {
        launchScreenshot: async () => true,
        readClipboardImage: async () => {
          calls += 1;
          return calls === 1 ? null : { mime: 'image/png', base64: b64, filename: 'shot.png', sig: 'sig2' };
        },
      };
    }, pngBase64);
    await page.locator('.task .title', { hasText: 'UndoRedo' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await editor.click();

    // Clear formatting, undo, redo.
    await page.keyboard.press('End');
    await page.keyboard.press('Control+Space');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor b'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !!document.querySelector('#editor-wrap .editor b'));
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor b'));

    // Typing is undoable as its own step.
    await page.keyboard.type(' mehr');
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !/mehr/.test(document.querySelector('#editor-wrap .editor')?.textContent || ''));

    // Divider insertion can be undone.
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="hr"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 1);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor hr').length === 0);

    // Screenshot inserts a real attachment and can be undone.
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="screenshot"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor img').length === 1, null, { timeout: 5000 });
    const src = await editor.locator('img').first().getAttribute('src');
    assert.match(String(src), /^\/api\/attachments\/att/);

    // Double-click image -> alt text popover; applying is undoable.
    await editor.locator('img').first().dblclick();
    await page.locator('#editor-wrap .alt-pop input').waitFor();
    await page.locator('#editor-wrap .alt-pop input').fill('Screenshot der Ansicht');
    await page.locator('#editor-wrap .alt-pop .ok').click();
    assert.equal(await editor.locator('img').first().getAttribute('alt'), 'Screenshot der Ansicht');
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !document.querySelector('#editor-wrap .editor img')?.hasAttribute('alt'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor img').length === 0);

    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(300);
    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.match(saved.data.note || '', /Ein fetter Text/);
    assert.doesNotMatch(saved.data.note || '', /<hr>/);
  });
});

test('UI E2E: P0 editor H1, list indent/exit and link shortcut', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const created = await alice('POST', '/api/tasks', {
    title: 'P0 Editor',
    list: 'inbox',
    note: '<p>Titel</p><ul><li>Eins</li><li>Zwei</li></ul>',
  });
  const taskId = created.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'P0 Editor' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');

    // H1 via Text menu.
    await editor.locator('p', { hasText: 'Titel' }).click();
    await page.locator('#editor-wrap .tb-btn[data-menu="text"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="h1"]').click();
    await page.waitForFunction(() => /Titel/.test(document.querySelector('#editor-wrap .editor h1')?.textContent || ''));

    // Tab indents the second item under the first; Shift+Tab outdents again.
    await editor.locator('li', { hasText: 'Zwei' }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul ul li').length === 1);
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul ul li').length === 0);
    assert.equal(await editor.locator('ul > li').count(), 2);

    // Enter on an empty list item exits the list into a paragraph.
    await editor.locator('li', { hasText: 'Zwei' }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor li')].some((li) => !li.textContent.trim() && !li.querySelector('ul, ol')));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root && root.querySelectorAll('ul > li').length === 2 && root.querySelectorAll('h1, p').length >= 2;
    });

    // Ctrl+Shift+K inserts a link without a selection.
    await page.keyboard.type('Siehe ');
    await page.keyboard.press('Control+Shift+k');
    await page.locator('#editor-wrap .link-pop input').waitFor();
    await page.locator('#editor-wrap .link-pop input').fill('example.com');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor a').length === 1);
    const link = editor.locator('a').first();
    assert.equal(await link.getAttribute('href'), 'https://example.com');
    assert.equal(await link.textContent(), 'https://example.com');

    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(300);
    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.match(saved.data.note || '', /<h1[^>]*>Titel<\/h1>/);
    assert.match(saved.data.note || '', /href="https:\/\/example\.com"/);
  });
});

test('UI E2E: image resize persists in pixels and survives overlay changes', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  const created = await alice('POST', '/api/tasks', { title: 'Bild-Groesse', list: 'inbox' });
  const taskId = created.data.id;
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400" fill="#4a7dff"/><circle cx="600" cy="200" r="150" fill="#fff"/></svg>'
  );

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Bild-Groesse' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();

    await page.locator('#editor-wrap .editor[contenteditable="true"]').click();
    await page.locator('#editor-wrap .tb-btn[data-menu="insert"]').click();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('#editor-wrap .editor-menu [data-cmd="image"]').click(),
    ]);
    await chooser.setFiles({ name: 'large.svg', mimeType: 'image/svg+xml', buffer: svg });

    const img = page.locator('#editor-wrap .editor img').first();
    await img.waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector('#editor-wrap .editor img');
      return !!el && el.complete && el.naturalWidth > 0;
    });
    const before = await img.evaluate((el) => el.getBoundingClientRect().width);

    await img.click();
    const handle = page.locator('#editor-wrap .img-handle');
    await handle.waitFor();
    const layer = page.locator('#editor-wrap .img-frame-layer');
    const layerBox = await layer.boundingBox();
    const editorBox = await page.locator('#editor-wrap .editor').boundingBox();
    assert.ok(layerBox && editorBox);
    assert.equal(await layer.evaluate((el) => getComputedStyle(el).overflow), 'hidden');
    assert.ok(Math.abs(layerBox.x - editorBox.x) < 2 && Math.abs(layerBox.y - editorBox.y) < 2);
    assert.ok(Math.abs(layerBox.width - editorBox.width) < 2 && Math.abs(layerBox.height - editorBox.height) < 2);
    const hb = await handle.boundingBox();
    assert.ok(hb);
    assert.ok(hb.x >= editorBox.x && hb.y >= editorBox.y);
    assert.ok(hb.x + hb.width <= editorBox.x + editorBox.width + 1);
    assert.ok(hb.y + hb.height <= editorBox.y + editorBox.height + 1);
    await page.mouse.move(hb.x + 7, hb.y + 7);
    await page.mouse.down();
    await page.mouse.move(hb.x - 300, hb.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(250);

    const resized = await img.evaluate((el) => ({ style: el.style.width, width: el.getBoundingClientRect().width }));
    assert.match(resized.style, /^\d+px$/);
    assert.ok(resized.width < before - 20, 'image must actually shrink');

    // Match the reported sequence: press Enter a couple of times, then move the
    // image by dragging its body (not the resize handle).
    await page.locator('#editor-wrap .editor').click({ position: { x: 10, y: 10 } });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);

    const dragPrevented = await page.evaluate(() => {
      const image = document.querySelector('#editor-wrap .editor img');
      const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() });
      image.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    assert.equal(dragPrevented, true, 'native image drag must be disabled');

    const imageBox = await img.boundingBox();
    const moveEditorBox = await page.locator('#editor-wrap .editor').boundingBox();
    assert.ok(imageBox && moveEditorBox);
    await page.mouse.move(imageBox.x + imageBox.width / 2, imageBox.y + imageBox.height / 2);
    await page.mouse.down();
    const targetY = moveEditorBox.y + moveEditorBox.height - 20;
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(
        imageBox.x + imageBox.width / 2 + i * 5,
        imageBox.y + imageBox.height / 2 + (targetY - (imageBox.y + imageBox.height / 2)) * i / 12
      );
    }
    await page.mouse.up();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#editor-wrap .editor img').count(), 1, 'moving must not duplicate the image');
    assert.equal(await page.locator('#editor-wrap .editor').evaluate((el) => el.classList.contains('drop-active')), false);
    const movedStyle = await page.locator('#editor-wrap .editor img').first().getAttribute('style');
    assert.match(String(movedStyle), new RegExp('width: ' + parseInt(resized.style, 10) + 'px'));

    // Ctrl+X / Ctrl+V must work while the image has the blue selection frame.
    await page.locator('#editor-wrap .editor img').first().click();
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#editor-wrap .editor img').count(), 0, 'Ctrl+X must cut the selected image');
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(600);
    assert.equal(await page.locator('#editor-wrap .editor img').count(), 1, 'Ctrl+V must paste the image');
    const pastedStyle = await page.locator('#editor-wrap .editor img').first().getAttribute('style');
    assert.match(String(pastedStyle), new RegExp('width: ' + parseInt(resized.style, 10) + 'px'));

    // Reopen: the pixel width must come back unchanged.
    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(400);
    await page.locator('.task .title', { hasText: 'Bild-Groesse' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const reopened = page.locator('#editor-wrap .editor img').first();
    await reopened.waitFor();
    const reopenedStyle = await reopened.getAttribute('style');
    assert.match(String(reopenedStyle), new RegExp('width: ' + parseInt(resized.style, 10) + 'px'));

    // Notes overlay: resizing in the card must keep the same pixel width when maximized.
    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(250);
    await page.locator('[data-nav="today"]').click();
    await page.waitForTimeout(350);
    await page.locator('#day-editor .editor[contenteditable="true"]').click();
    await page.locator('#day-editor .tb-btn[data-menu="insert"]').click();
    const [notesChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('#day-editor .editor-menu [data-cmd="image"]').click(),
    ]);
    await notesChooser.setFiles({ name: 'notes-large.svg', mimeType: 'image/svg+xml', buffer: svg });
    const notesImg = page.locator('#day-editor .editor img').first();
    await notesImg.waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector('#day-editor .editor img');
      return !!el && el.complete && el.naturalWidth > 0;
    });
    await notesImg.click();
    const notesHandle = page.locator('#day-editor .img-handle');
    await notesHandle.waitFor();
    const nhb = await notesHandle.boundingBox();
    assert.ok(nhb);
    await page.mouse.move(nhb.x + 7, nhb.y + 7);
    await page.mouse.down();
    await page.mouse.move(nhb.x - 250, nhb.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    const cardWidth = await notesImg.evaluate((el) => el.getBoundingClientRect().width);

    await page.locator('[data-testid="notes-expand"]').click();
    await page.locator('[data-testid="notes-overlay"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(250); // overlay-in animation
    const overlayWidth = await page.locator('#day-notes-overlay .editor img').first().evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(Math.abs(overlayWidth - cardWidth) < 2, 'maximizing must not resize the image');

    await page.locator('[data-testid="notes-minimize"]').click();
    await page.locator('[data-testid="notes-overlay"]').waitFor({ state: 'hidden' });
    await page.waitForTimeout(100);
    const minimizedWidth = await page.locator('#day-editor .editor img').first().evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(Math.abs(minimizedWidth - cardWidth) < 2, 'minimizing must not resize the image');

    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.match(saved.data.note || '', /width: \d+px/);
    assert.match(saved.data.note || '', /width="\d+"/);
  });
});

test('UI E2E: Manual drag-and-drop moves Kanban card across columns and reload preserves state/prefs', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  const created = await alice('POST', '/api/tasks', { title: 'Drag-Me', list: 'inbox' });
  const taskId = created.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('#theme-btn').click();
    assert.ok(await page.evaluate(() => document.body.classList.contains('dark')));

    await page.locator('[data-nav="kanban"]').click();
    const card = page.locator('#kanban .kcol[data-list="inbox"] .kcard', { hasText: 'Drag-Me' });
    const targetCol = page.locator('#kanban .kcol[data-list="backlog"]');
    await card.waitFor();

    const cardBox = await card.boundingBox();
    const targetBox = await targetCol.boundingBox();
    assert.ok(cardBox && targetBox);

    // Trigger manual mouse drag (>4px threshold used by makeDraggable).
    await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(cardBox.x + cardBox.width / 2 + 12, cardBox.y + cardBox.height / 2);
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 80, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);

    // Card must now sit in backlog column; switch to list mode and reload page.
    await page.locator('#kanban .kcol[data-list="backlog"] .kcard', { hasText: 'Drag-Me' }).waitFor();
    await page.locator('#view-toggle button[data-mode="list"]').click();

    await page.reload();
    await page.locator('[data-nav="backlog"]').waitFor();
    assert.ok(await page.evaluate(() => document.body.classList.contains('dark')));

    const saved = await alice('GET', `/api/tasks/${taskId}`);
    assert.equal(saved.data.list, 'backlog');
  });
});

test('UI E2E: Overlay tag chips and TAGS admin rename/merge update tasks and registry', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  await alice('POST', '/api/tasks', { title: 'Bestand-Task', list: 'inbox', tags: ['alt-tag'] });
  const second = await alice('POST', '/api/tasks', { title: 'Tag-Ziel', list: 'inbox' });
  const secondId = second.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Tag-Ziel' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();

    // Add tag chip "#neu-tag" via overlay tag input.
    const tagInp = page.locator('#f-tags-editor .tag-input');
    await tagInp.fill('neu-tag');
    await tagInp.press('Enter');
    await page.locator('#f-tags-editor .tag-chip', { hasText: 'neu-tag' }).waitFor();

    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(200);

    // Open TAGS admin and rename "neu-tag" to existing "alt-tag" (triggers merge confirmation).
    await page.locator('[data-nav="tags"]').click();
    const row = page.locator('#tag-admin-list .tag-admin-row', { hasText: '#neu-tag' });
    await row.waitFor();
    await row.locator('.adm-rename').click();

    const renameInp = page.locator('#tag-admin-list .rename-input');
    await renameInp.fill('alt-tag');
    await renameInp.press('Enter');

    await page.locator('.confirm-backdrop .c-yes').waitFor();
    assert.equal(((await page.locator('.confirm-backdrop .c-yes').textContent()) || '').trim(), 'Zusammenführen');
    await page.locator('.confirm-backdrop .c-yes').click();
    await page.waitForTimeout(300);

    // "#neu-tag" must be gone and "#alt-tag" must show 2 tasks.
    assert.equal(await page.locator('#tag-admin-list .tag-admin-row', { hasText: '#neu-tag' }).count(), 0);
    assert.match(
      (await page.locator('#tag-admin-list .tag-admin-row', { hasText: '#alt-tag' }).textContent()) || '',
      /2 Tasks/
    );

    const savedSecond = await alice('GET', `/api/tasks/${secondId}`);
    assert.deepEqual(savedSecond.data.tags, ['alt-tag']);
  });
});

test('UI E2E: language switch de → en persists and updates the UI', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await setupAlice(srv);

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.waitForFunction(() => document.querySelector('#new-task-btn')?.textContent?.trim() === 'Neue Aufgabe');

    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('#acc-locale').selectOption('en');
    await page.waitForFunction(() => document.querySelector('#new-task-btn')?.textContent?.trim() === 'New task');

    assert.equal((await page.locator('#new-task-btn').textContent() || '').trim(), 'New task');
    assert.equal((await page.locator('[data-testid="account-btn"]').textContent() || '').trim(), 'Account');
    assert.match((await page.locator('.nav-diary-head').textContent()) || '', /Diary/);

    // Reload: locale is restored from localStorage and the server session.
    await page.reload();
    await page.locator('[data-nav="inbox"]').waitFor();
    await page.waitForFunction(() => document.querySelector('#new-task-btn')?.textContent?.trim() === 'New task');

    // Switch back and verify German is restored.
    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('#acc-locale').selectOption('de');
    await page.waitForFunction(() => document.querySelector('#new-task-btn')?.textContent?.trim() === 'Neue Aufgabe');
  });
});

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
    await page.locator('[data-testid="notes-minimize"]').click();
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

test('UI E2E: Projects — header, search, quick-create and description maximize', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const bob = await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
  await alice('POST', '/api/projects', { name: 'Zweites' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="projects-view"]').waitFor();

    // Full-width project header with create bar and search.
    assert.match((await page.locator('.list-bar-projects h1').textContent()) || '', /PROJEKTE/);
    await page.locator('[data-testid="project-create-name"]').fill('Umzug');
    await page.locator('[data-testid="project-create-submit"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Umzug' }).waitFor();
    await page.locator('[data-testid="projects-search"]').fill('Umz');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="project-row"]').length === 1);
    assert.match(await page.locator('[data-testid="project-row"]').textContent(), /Umzug/);
    await page.locator('[data-testid="projects-search"]').fill('');

    // Project window: task-style title pill, collapsible and maximizable description.
    await page.locator('[data-testid="project-row"]', { hasText: 'Umzug' }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
    assert.equal((await page.locator('.project-title-pill .field-label').textContent()).trim(), 'Titel');

    // Owner can share the project by username and role.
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

    await page.locator('[data-el="descToggle"]').click();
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
    assert.equal(await page.locator('[data-testid="project-complete"]').isDisabled(), true);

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
    await kartons.locator('.check').click();
    await page.waitForTimeout(300);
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
    await page.locator('[data-testid="project-complete"]').click();
    await page.waitForTimeout(400);
    assert.equal((await alice('GET', '/api/projects')).data.projects.find((p) => p.id === umzug.id).status, 'completed');
    await page.locator('[data-testid="project-reopen"]').click();
    await page.waitForTimeout(400);
    assert.equal((await alice('GET', '/api/projects')).data.projects.find((p) => p.id === umzug.id).status, 'active');
    await page.locator('.project-more summary').click();
    await page.locator('[data-testid="project-archive"]').click();
    await page.waitForTimeout(400);
    assert.equal((await alice('GET', '/api/projects')).data.projects.find((p) => p.id === umzug.id).status, 'archived');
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
    await extraRow.locator('.extra-hours').fill('2');
    await extraRow.locator('.extra-hours').blur();
    await page.waitForTimeout(300);
    const extra = (await alice('GET', '/api/state')).data.days[today].extras.find((x) => x.projectId === project.id);
    assert.equal(extra.projectId, project.id);
    assert.equal(extra.hours, 2);
  });
});


test('UI E2E: project viewer cannot complete a task via the checkbox', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await srv.store.createUser({ username: 'carol', password: 'geheim', displayName: 'Carol' });
  const project = (await alice('POST', '/api/projects', { name: 'Nur Lesen' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'carol', role: 'viewer' });
  const task = (await alice('POST', '/api/tasks', { title: 'Nicht abhaken', projectId: project.id })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'carol', password: 'geheim' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Nur Lesen' }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();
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
  const project = (await alice('POST', '/api/projects', { name: 'Wiki', description: '<p>Basis-Text</p>' })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Wiki' }).click();
    await page.locator('[data-testid="project-overlay"]').waitFor();

    // Without pages: exactly the single editor, no page widget.
    assert.equal(await page.locator('.pages-shell').count(), 0);
    await page.locator('[data-testid="project-description"] .editor').waitFor();
    assert.match(await page.locator('[data-testid="project-description"] .editor').innerText(), /Basis-Text/);
    assert.equal(await page.locator('[data-testid="project-page-add"]').isVisible(), true);
    // The opt-in button sits inside the editor toolbar (right next to Screenshot).
    assert.equal(await page.locator('[data-testid="project-description"] .toolbar [data-testid="project-page-add"]').count(), 1);

    // Opt in: the first page turns the card into page tabs; description stays.
    await page.locator('[data-testid="project-page-add"]').click();
    await page.locator('.pages-shell').waitFor();
    await page.locator('[data-testid="page-tab"]').waitFor();
    assert.equal(await page.locator('[data-testid="project-page-add"]').isVisible(), false);
    // Add + collapse live in the rail header; title sits under the toolbar, above the text area.
    assert.equal(await page.locator('.pages-rail-head [data-testid="page-add"]').count(), 1);
    assert.equal(await page.locator('.pages-rail-head [data-el="railToggle"]').count(), 1);
    const structure = await page.evaluate(() => {
      const toolbar = document.querySelector('.pages-editor .toolbar');
      const title = document.querySelector('.pages-title');
      const editor = document.querySelector('.pages-editor .editor');
      const rail = document.querySelector('.pages-rail');
      const railHead = document.querySelector('.pages-rail-head');
      const tr = title.getBoundingClientRect();
      const er = editor.getBoundingClientRect();
      const tbr = toolbar.getBoundingClientRect();
      const rar = rail.getBoundingClientRect();
      const rhr = railHead.getBoundingClientRect();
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
    assert.ok(Math.abs(structure.railHeadWidth - structure.railWidth) <= 1, 'divider under Seiten must span the full rail width');
    assert.equal(structure.railHeadBottomBorder, '1px solid');
    assert.equal(structure.toolbarBottomBorder, '1px solid');
    let state = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
    assert.equal(state.pages.length, 1);
    assert.equal(state.description, '<p>Basis-Text</p>');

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
    assert.equal(state.description, '<p>Basis-Text</p>');
  });
});

test('UI E2E: Project pages sidebar stays bounded with many pages and marks the active row square', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Viele Seiten', description: '<p>Basis</p>' })).data;
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Erste', content: '<p>Inhalt 1</p>' });
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Zweite', content: '<p>Inhalt 2</p>' });

  async function openProject(page) {
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Viele Seiten' }).click();
    await page.locator('.pages-shell').waitFor();
    await page.locator('[data-testid="page-tab"]').first().waitFor();
  }

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await openProject(page);
    const baseline = await page.evaluate(() => document.querySelector('.pages-shell').getBoundingClientRect().height);

    // Add many more pages through the API and reopen: the rail must scroll, not stretch the card.
    for (let i = 3; i <= 20; i++) {
      await alice('POST', `/api/projects/${project.id}/pages`, { title: `Seite ${i}`, content: `<p>Inhalt ${i}</p>` });
    }
    await page.reload();
    await page.locator('[data-nav="inbox"]').waitFor();
    await openProject(page);

    const metrics = await page.evaluate(() => {
      const shell = document.querySelector('.pages-shell');
      const rail = document.querySelector('.pages-rail');
      const list = document.querySelector('.pages-list');
      const content = document.querySelector('.pages-content');
      const row = document.querySelector('.page-tab-row.active');
      const rr = rail.getBoundingClientRect();
      const rowR = row ? row.getBoundingClientRect() : null;
      return {
        shellHeight: shell.getBoundingClientRect().height,
        railHeight: rail.getBoundingClientRect().height,
        contentHeight: content.getBoundingClientRect().height,
        listScrollHeight: list.scrollHeight,
        listClientHeight: list.clientHeight,
        rowBg: row ? getComputedStyle(row).backgroundColor : '',
        rowRadius: row ? getComputedStyle(row).borderRadius : '',
        rowFlushLeft: rowR ? Math.abs(rowR.left - rr.left) : 99,
        rowFlushRight: rowR ? Math.abs(rowR.right - rr.right) : 99,
      };
    });

    assert.ok(metrics.listScrollHeight > metrics.listClientHeight, 'page list must scroll internally');
    assert.ok(Math.abs(metrics.railHeight - metrics.contentHeight) <= 1, 'rail must match content height');
    assert.ok(metrics.shellHeight <= baseline + 2, `many pages must not stretch card (${metrics.shellHeight} > ${baseline})`);
    assert.ok(metrics.rowBg && metrics.rowBg !== 'rgba(0, 0, 0, 0)', 'active row must be highlighted');
    assert.equal(metrics.rowRadius, '0px');
    assert.ok(metrics.rowFlushLeft <= 1, `active row not flush left (${metrics.rowFlushLeft}px)`);
    assert.ok(metrics.rowFlushRight <= 1, `active row not flush right (${metrics.rowFlushRight}px)`);
  });
});

test('UI E2E: Project pages are read-only for viewers', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await srv.store.createUser({ username: 'carol', password: 'geheim', displayName: 'Carol' });
  const project = (await alice('POST', '/api/projects', { name: 'Geteilt', description: '<p>Basis</p>' })).data;
  await alice('POST', `/api/projects/${project.id}/members`, { username: 'carol', role: 'viewer' });
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Regeln', content: '<p>Nur lesen</p>' });
  await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Links', content: '<p>Zweite</p>' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl, { username: 'carol', password: 'geheim' });
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Geteilt' }).click();
    await page.locator('.pages-shell').waitFor();
    assert.equal(await page.locator('[data-testid="page-tab"]').count(), 2);
    assert.equal(await page.locator('[data-testid="page-add"]').count(), 0);
    assert.equal(await page.locator('[data-testid="page-delete"]').count(), 0);
    assert.equal(await page.locator('[data-testid="page-title"]').getAttribute('readonly'), '');
    assert.equal(await page.locator('.pages-editor .editor').getAttribute('contenteditable'), 'false');
    assert.equal(await page.locator('.pages-editor .toolbar').isVisible(), false);
    assert.match(await page.locator('.pages-editor .editor').innerText(), /Nur lesen/);
    await page.locator('[data-testid="page-tab"]', { hasText: 'Links' }).click();
    await page.waitForFunction(() => /Zweite/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
  });
});

test('UI E2E: Project page revision conflict can be reloaded or overwritten explicitly', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const project = (await alice('POST', '/api/projects', { name: 'Konflikt', description: '<p>Basis</p>' })).data;
  const pageRec = (await alice('POST', `/api/projects/${project.id}/pages`, { title: 'Seite', content: '<p>Start</p>' })).data;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-testid="nav-projects"]').click();
    await page.locator('[data-testid="project-row"]', { hasText: 'Konflikt' }).click();
    await page.locator('.pages-shell').waitFor();
    const editor = page.locator('.pages-editor .editor[contenteditable="true"]');
    await page.waitForFunction(() => /Start/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));

    // Local edit, then a concurrent server update before the debounced save lands -> 409 banner.
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' lokal');
    await alice('PATCH', `/api/project-pages/${pageRec.id}`, { content: '<p>Server</p>' });
    await page.locator('[data-testid="page-conflict"]').waitFor({ timeout: 5000 });

    // Reload adopts the server version.
    await page.locator('[data-testid="page-conflict"] [data-act="reload"]').click();
    await page.waitForFunction(() => /Server/.test(document.querySelector('.pages-editor .editor')?.innerText || ''));
    assert.equal(await page.locator('[data-testid="page-conflict"]').isVisible(), false);

    // Another conflict, this time explicitly overwriting with the local draft.
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' lokal2');
    const latest = (await alice('GET', `/api/project-pages/${pageRec.id}`)).data;
    await alice('PATCH', `/api/project-pages/${pageRec.id}`, { content: '<p>Server2</p>', expectedRevision: latest.revision });
    await page.locator('[data-testid="page-conflict"]').waitFor({ timeout: 5000 });
    await page.locator('[data-testid="page-conflict"] [data-act="overwrite"]').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="page-conflict"]')?.hidden === true);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', `/api/project-pages/${pageRec.id}`)).data;
    assert.match(saved.content, /Server lokal2/);
  }, { allowStatuses: [409] });
});

test('UI E2E: Tab in code blocks and Shift+Tab on a top-level list item', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'TabFälle',
    list: 'inbox',
    note: '<ul><li>Eins</li><li>Zwei</li></ul><pre>code</pre>',
  });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'TabFälle' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');

    await editor.locator('li', { hasText: 'Zwei' }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root && root.querySelectorAll('ul > li').length === 1 &&
        [...root.querySelectorAll('p')].some((p) => p.textContent === 'Zwei');
    });

    await editor.locator('pre').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => (document.querySelector('#editor-wrap .editor pre')?.textContent || '').endsWith('  '));
    assert.equal(await editor.locator('pre').textContent(), 'code  ');
  });
});

test('UI E2E: list mode keeps caret after conversion and exits via Enter or Backspace', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'ListExit', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'ListExit' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await editor.click();
    await page.keyboard.type('Erster Punkt');
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="ul"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul > li').length === 1);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Zweiter Punkt');
    await page.waitForFunction(() => {
      const lis = [...document.querySelectorAll('#editor-wrap .editor ul > li')];
      return lis.length === 2 && lis[0].textContent === 'Erster Punkt' && lis[1].textContent === 'Zweiter Punkt';
    });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul > li').length === 3);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root.querySelectorAll('ul > li').length === 2 && root.querySelectorAll('p').length === 1;
    });
    await page.keyboard.type('Absatz');
    await page.waitForFunction(() => [...document.querySelectorAll('#editor-wrap .editor p')].some((p) => p.textContent === 'Absatz'));

    // Backspace at the start of a top-level item turns it into a paragraph.
    await page.keyboard.press('Enter');
    await page.keyboard.type('Dritter');
    await page.locator('#editor-wrap .tb-btn[data-menu="list"]').click();
    await page.locator('#editor-wrap .editor-menu [data-cmd="ul"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul > li').length === 3);
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => document.querySelectorAll('#editor-wrap .editor ul > li').length === 2);
    assert.match(await editor.innerText(), /Dritter/);
  });
});

test('UI E2E: Shift+Tab on a list item with nested items keeps lists outside the paragraph', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', {
    title: 'NestedOutdent',
    list: 'inbox',
    note: '<ul><li>Eins<ul><li>Zwei</li></ul></li><li>Drei</li></ul>',
  });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'NestedOutdent' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await page.evaluate(() => {
      const root = document.querySelector('#editor-wrap .editor');
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) { if (n.textContent === 'Eins') break; }
      const r = document.createRange();
      r.setStart(n, 0);
      r.collapse(true);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    });
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => {
      const root = document.querySelector('#editor-wrap .editor');
      return root && root.querySelectorAll(':scope > p').length === 1 &&
        !root.querySelector('p ul, p ol') &&
        root.querySelectorAll('ul > li').length === 2;
    });
    assert.equal(await editor.locator('p').count(), 1);
    assert.equal(await editor.locator('p').innerText(), 'Eins');
    assert.equal(await editor.locator('p:empty').count(), 0);
  });
});
