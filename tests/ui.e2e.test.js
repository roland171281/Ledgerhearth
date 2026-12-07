'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const { startTestServer, createCookieClient } = require('./helpers/test-server');

/**
 * Browser-E2E-Tests (Playwright, Stand der Technik) gegen die echte laufende App.
 *
 * - echter myTODOs-Server (In-Memory-PGlite) auf localhost
 * - echter Chromium/Chrome-Browser via Playwright (System-Chrome, headless)
 * - the UI runs as in real operation (index.html + web-api.js + app.js)
 *
 * Die Tests sichern die wichtigsten Nutzer-Flows refactor-sicher ab.
 */
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome-stable';

async function withPage(t, fn) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  try {
    await fn(page);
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
  // Nach Login muss die App-Shell sichtbar werden.
  await page.locator('[data-nav="inbox"]').waitFor();
  await page.locator('#main').waitFor();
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

    // Falsches Passwort zeigt Fehler.
    await page.locator('#auth-user').fill('alice');
    await page.locator('#auth-pass').fill('falsch');
    await page.locator('.auth-submit').click();
    await page.locator('#auth-err').waitFor();
    await page.waitForFunction(() => (document.querySelector('#auth-err')?.textContent || '').trim().length > 0);
    const errText = await page.locator('#auth-err').textContent();
    assert.match(String(errText), /falsch|fehlgeschlagen|401|ungültig|Invalid|wrong|failed/i);

    // Korrekter Login.
    await page.locator('#auth-pass').fill('geheim');
    await page.locator('.auth-submit').click();
    await page.locator('[data-nav="inbox"]').waitFor();
    await assert.doesNotReject(() => page.locator('#main').waitFor({ timeout: 2000 }));
    // Leere Inbox zeigt den Inbox-Kontext.
    const mainText = await page.locator('#main').textContent();
    assert.match(mainText || '', /Inbox/i);
  });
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

    // Task erscheint in der Liste.
    await page.locator('.task .title').waitFor();
    const titles = await page.locator('.task .title').allTextContents();
    assert.ok(titles.some((x) => x.includes('Mein erster Task')));

    // Backend-Persistenz: Task existiert wirklich (echter API-State, nicht nur DOM).
    const state = await alice('GET', '/api/state');
    assert.equal(state.status, 200);
    const created = (state.data.tasks || []).find((t) => t.title === 'Mein erster Task');
    assert.ok(created, 'Task muss im Snapshot existieren');
    assert.equal(created.list, 'inbox');
    assert.equal(created.done, false);

    // Abhaken.
    await page.locator('.task .check').first().click();
    // Nach dem Abhaken verschwindet der Task aus der Inbox-Ansicht (nur offene).
    await page.waitForTimeout(300);
    const inboxTitles = await page.locator('.task .title').allTextContents();
    assert.ok(!inboxTitles.some((x) => x.includes('Mein erster Task')));

    // In Done muss er sichtbar sein.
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

    // Suche nach "Alpha" filtert auf einen Treffer.
    await page.locator('#list-search').fill('Alpha');
    await page.waitForTimeout(200);
    titles = await page.locator('.task .title').allTextContents();
    assert.deepEqual(titles, ['Alpha planen']);

    // Suche ohne Treffer zeigt leeren Zustand.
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

    // Change title.
    const titleInput = page.locator('[data-testid="overlay-title"]');
    await titleInput.fill('Overlay-Test changed');
    // Trigger blur/commit (title commits on Tab/blur).
    await page.locator('[data-testid="overlay-title"]').press('Tab');
    await page.waitForTimeout(400);

    // Notiz eingeben (contenteditable-Editor im Overlay).
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await editor.click();
    await page.keyboard.type('Notiz aus E2E');
    // Autosave abwarten (debounced).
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
    // Backend speichert die Notiz im Feld `note` (HTML-String des Editors).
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

test('UI E2E: Week view shows Mon-Fri, hides quiet weekends, excludes day notes, and is read-only', async (t) => {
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
  await alice('PUT', `/api/days/${monStr}/notes`, { notes: '<p>Geheime Tagesnotiz</p>' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.nav-week-btn').click();
    await page.locator('.week-grid').waitFor();

    // Quiet Sat/Sun must be hidden -> only 5 weekday cards rendered.
    assert.equal(await page.locator('.week-day').count(), 5);
    const weekText = await page.locator('.week-grid').textContent();
    assert.match(weekText || '', /Montags-Aufgabe/);
    assert.match(weekText || '', /Montag-Kommentar/);
    assert.doesNotMatch(weekText || '', /Geheime Tagesnotiz/);

    // Read-only contract: no inputs/editors inside the week grid.
    assert.equal(await page.locator('.week-grid input, .week-grid textarea, .week-grid [contenteditable="true"]').count(), 0);

    // Log Saturday work via API -> reload week view -> Saturday appears (6 cards).
    const tSat = await alice('POST', '/api/tasks', { title: 'Samstags-Einsatz', list: 'backlog' });
    await alice('PUT', `/api/tasks/${tSat.data.id}/work/${satStr}`, { hours: 1.5 });
    await page.locator('#w-prev').click();
    await page.locator('#w-next').click();
    await page.locator('.week-day').nth(5).waitFor();
    assert.equal(await page.locator('.week-day').count(), 6);
    assert.match((await page.locator('.week-grid').textContent()) || '', /Samstags-Einsatz/);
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
    await page.locator('.day-row.today').click();
    await page.locator('#sec-worked .hours-input').waitFor();

    // Update task hours and verify day total recalculates.
    const hoursInp = page.locator('#sec-worked .hours-input').first();
    await hoursInp.fill('2,5');
    await hoursInp.dispatchEvent('change');
    await page.waitForTimeout(300);
    assert.match((await page.locator('#day-total').textContent()) || '', /2,5h/);

    // Add an extra ("Sonstiges ohne Task") entry.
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

    // Preview oldest revision (#1) and restore it.
    await page.locator('#h-list .h-item').last().locator('.h-btns button', { hasText: 'Ansehen' }).click();
    await page.locator('.rev-preview-box').waitFor();
    assert.match((await page.locator('.rev-preview-box').textContent()) || '', /Revision #1/);
    await page.locator('#rev-restore').click();
    await page.waitForTimeout(300);

    let afterRestore = await alice('GET', `/api/tasks/${taskId}`);
    assert.equal(afterRestore.data.list, 'inbox');
    assert.equal(afterRestore.data.priority, 4);

    // Delete task from overlay, then restore it from Done -> Papierkorb.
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
    await page.locator('#account-bar .acc-btn').click();
    await page.locator('.account-box').waitFor();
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
