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
 * - die UI läuft wie im echten Betrieb (index.html + web-api.js + app.js)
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
  // Nutzer direkt per API anlegen (schneller/robuster als UI-Setup für jeden Test).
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
    // Auth-Gate muss erscheinen (geschützte App).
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
    assert.match(String(errText), /falsch|fehlgeschlagen|401|ungültig|Invalid/i);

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

    // Neue Aufgabe über Quick-Add in der Inbox anlegen.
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

    // Re-open über den Check in Done.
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
  // Zwei Tasks per API anlegen (Setup unabhängig von Quick-Add).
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

test('UI E2E: Task-Overlay öffnen, Titel ändern, Notiz speichern, schließen', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const created = await alice('POST', '/api/tasks', { title: 'Overlay-Test', list: 'inbox', notes: '' });
  assert.equal(created.status, 201);
  const taskId = created.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title').first().waitFor();

    // Overlay öffnen per Klick auf Task-Titel.
    await page.locator('.task .title', { hasText: 'Overlay-Test' }).first().click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    await page.locator('[data-testid="overlay-title"]').waitFor();

    // Titel ändern.
    const titleInput = page.locator('[data-testid="overlay-title"]');
    await titleInput.fill('Overlay-Test geändert');
    // Blur/Commit auslösen (Titel-Commit per Tab/Blur).
    await page.locator('[data-testid="overlay-title"]').press('Tab');
    await page.waitForTimeout(400);

    // Notiz eingeben (contenteditable-Editor im Overlay).
    const editor = page.locator('#editor-wrap .editor[contenteditable="true"]');
    await editor.click();
    await page.keyboard.type('Notiz aus E2E');
    // Autosave abwarten (debounced).
    await page.waitForTimeout(1200);

    // Overlay schließen.
    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-testid="task-overlay"]').count(), 0);

    // Änderung muss im Backend stehen.
    const state = await alice('GET', '/api/state');
    const task = (state.data.tasks || []).find((t) => t.id === taskId);
    assert.ok(task);
    assert.equal(task.title, 'Overlay-Test geändert');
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
