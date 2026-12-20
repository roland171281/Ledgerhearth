'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome-stable';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

async function setupAlice(srv) {
  const alice = createCookieClient(srv.baseUrl);
  const res = await alice('POST', '/api/auth/setup', {
    username: 'alice', password: 'geheim', displayName: 'Alice',
  });
  assert.equal(res.status, 201);
  return alice;
}

async function withPage(t, fn, { permissions = [] } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  if (permissions.length) await context.grantPermissions(permissions);
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];
  page.on('pageerror', (err) => pageErrors.push(String(err && err.stack ? err.stack : err)));
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('response', (res) => {
    if (res.status() >= 500) badResponses.push(`${res.status()} ${res.url()}`);
  });
  try {
    await fn(page);
    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console.error(s): ${consoleErrors.join(' | ')}`);
    assert.deepEqual(badResponses, [], `Unexpected HTTP 5xx response(s): ${badResponses.join(' | ')}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function login(page, baseUrl, { toInbox = true } = {}) {
  await page.goto(baseUrl + '/');
  await page.locator('.auth-card').waitFor();
  await page.locator('#auth-user').fill('alice');
  await page.locator('#auth-pass').fill('geheim');
  await page.locator('.auth-submit').click();
  await page.locator('[data-nav="today"]').waitFor();
  await page.locator('#main').waitFor();
  if (toInbox) await page.locator('[data-nav="inbox"]').click();
}

async function openToday(page, baseUrl) {
  await login(page, baseUrl);
  await page.locator('[data-nav="today"]').click();
  await page.locator('#main h1').waitFor();
}

const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400" fill="#4a7dff"/><circle cx="600" cy="200" r="150" fill="#fff"/></svg>'
);

async function uploadImage(page, editor, name = 'large.svg') {
  await page.locator(`${editor} .editor[contenteditable="true"]`).click();
  await page.locator(`${editor} .tb-btn[data-menu="insert"]`).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator(`${editor} .editor-menu [data-cmd="image"]`).click(),
  ]);
  await chooser.setFiles({ name, mimeType: 'image/svg+xml', buffer: SVG });
  const img = page.locator(`${editor} .editor img`).first();
  await img.waitFor();
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel + ' .editor img');
    return !!el && el.complete && el.naturalWidth > 0;
  }, editor);
  return img;
}

async function resizeImage(page, editor, img, dx = -300) {
  await img.click();
  const handle = page.locator(`${editor} .img-handle`);
  await handle.waitFor();
  const hb = await handle.boundingBox();
  assert.ok(hb);
  await page.mouse.move(hb.x + 7, hb.y + 7);
  await page.mouse.down();
  await page.mouse.move(hb.x + 7 + dx, hb.y + 7, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(250);
}

test('regression: HEUTE is the default landing view', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await setupAlice(srv);
  await withPage(t, async (page) => {
    await login(page, srv.baseUrl, { toInbox: false });
    assert.match((await page.locator('#main h1').textContent()) || '', /Heute|Today/i);
    assert.equal(await page.locator('[data-nav="today"]').evaluate((el) => el.classList.contains('active')), true);
  });
});

test('regression: admin UI creates users and forces the first password change', async (t) => {
  let cachedUpdate = null;
  const srv = await startTestServer({
    updateChecker: {
      peek: () => cachedUpdate,
      check: async () => {
        cachedUpdate = {
          enabled: true,
          checkedAt: '2026-12-10T12:00:00Z',
          latest: { version: '0.3.0', tag: 'v0.3.0', body: '- Upgrade UI', htmlUrl: null },
          updateAvailable: true,
          error: null,
        };
        return cachedUpdate;
      },
    },
  });
  t.after(() => srv.close());
  await setupAlice(srv);

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl, { toInbox: false });
    await page.locator('[data-testid="account-btn"]').click();
    assert.match((await page.locator('[data-testid="account-title"]').textContent()) || '', /alice/);

    // Phase 1 System tab: read-only version/schema contract.
    await page.locator('[data-settings-tab="system"]').click();
    await page.locator('[data-testid="system-app-version"]').waitFor();
    assert.match((await page.locator('[data-testid="system-app-version"]').textContent()) || '', /^v\d+\.\d+\.\d+/);
    assert.match((await page.locator('[data-testid="system-schema-version"]').textContent()) || '', /^\d{3} \/ \d{3}$/);
    assert.equal((await page.locator('[data-testid="system-compatible"]').textContent()) || '', 'Ja');
    assert.equal((await page.locator('[data-testid="system-database"]').textContent()) || '', 'PGlite');
    await page.locator('#system-update-check').click();
    await page.locator('[data-testid="system-latest-version"]').waitFor();
    assert.match((await page.locator('[data-testid="system-latest-version"]').textContent()) || '', /v0\.3\.0/);
    assert.match((await page.locator('[data-testid="system-upgrade-command"]').textContent()) || '', /--mode local.*v0\.3\.0/);
    assert.equal(await page.locator('[data-testid="system-upgrade-now"]').count(), 1);
    assert.equal(await page.locator('[data-testid="system-backup-dir"]').count(), 1);
    assert.equal(await page.locator('[data-testid="system-backup-now"]').count(), 1);

    await page.locator('[data-settings-tab="admin"]').click();
    await page.locator('.admin-pane').waitFor();

    await page.locator('#admin-new-username').fill('bob');
    await page.locator('#admin-new-display').fill('Bob');
    await page.locator('#admin-new-password').fill('temp1234');
    await page.locator('#admin-create button[type="submit"]').click();
    const bobRow = page.locator('.admin-user', { hasText: '@bob' });
    await bobRow.waitFor();
    assert.equal(await bobRow.locator('.admin-badge.status').textContent(), 'Aktiv');
    assert.equal(await bobRow.locator('.admin-badge.role').textContent(), 'Member');

    // Deactivate and reactivate through the admin UI.
    await bobRow.locator('[data-act="toggle"]').click();
    await page.waitForTimeout(250);
    const inactiveRow = page.locator('.admin-user', { hasText: '@bob' });
    assert.equal(await inactiveRow.locator('.admin-badge.status').textContent(), 'Deaktiviert');
    await inactiveRow.locator('[data-act="toggle"]').click();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.admin-user', { hasText: '@bob' }).locator('.admin-badge.status').textContent(), 'Aktiv');

    // Deleting a user must keep the settings menu open (the confirm dialog used
    // to remove the shared `.confirm-backdrop` account modal).
    await page.locator('#admin-new-username').fill('carol');
    await page.locator('#admin-new-display').fill('Carol');
    await page.locator('#admin-new-password').fill('temp1234');
    await page.locator('#admin-create button[type="submit"]').click();
    const carolRow = page.locator('.admin-user', { hasText: '@carol' });
    await carolRow.waitFor();
    await carolRow.locator('[data-act="delete"]').click();
    await page.locator('.confirm-dialog-backdrop .c-yes').click();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('.account-box').count(), 1);
    assert.equal(await page.locator('.admin-pane').isVisible(), true);
    assert.equal(await page.locator('.admin-user', { hasText: '@carol' }).count(), 0);

    // Leave the admin area and sign out.
    await page.locator('.account-box .acc-close').click();
    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('#acc-logout').click();
    await page.locator('.auth-card').waitFor();

    // Bob logs in with the temporary password; the gate forces a change first.
    await page.locator('#auth-user').fill('bob');
    await page.locator('#auth-pass').fill('temp1234');
    await page.locator('.auth-submit').click();
    await page.locator('#pc-old').waitFor();
    assert.equal(await page.locator('#pc-old').inputValue(), 'temp1234');
    await page.locator('#pc-new').fill('bobpass');
    await page.locator('#pc-repeat').fill('bobpass');
    await page.locator('.auth-submit').click();
    await page.locator('[data-nav="today"]').waitFor();
    await page.locator('#main h1').waitFor();

    // Member does not see the admin area, and the account title/tokens use the new user.
    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('.account-box').waitFor();
    const title = (await page.locator('[data-testid="account-title"]').textContent()) || '';
    assert.match(title, /bob/);
    assert.doesNotMatch(title, /alice/);
    assert.equal(await page.locator('[data-settings-tab="admin"]').count(), 0);
    assert.equal(await page.locator('[data-settings-tab="system"]').count(), 0);
    await page.locator('[data-settings-tab="security"]').click();
    await page.locator('#tok-label').fill('bob-token');
    await page.locator('#tok-add').click();
    await page.locator('#tok-created code').waitFor();
    assert.match((await page.locator('#tok-created code').textContent()) || '', /^mtd_/);
  });
});

test('regression: opening the account menu does not filter the current list', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Visible task', list: 'inbox' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    assert.equal(await page.locator('#list-search').inputValue(), '');
    assert.equal(await page.locator('.task').count(), 1);
    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('.account-box').waitFor();
    assert.equal(await page.locator('#list-search').inputValue(), '');
    assert.equal(await page.locator('.task').count(), 1);
    assert.equal(await page.locator('#acc-logout').count(), 1);
    assert.equal(await page.locator('#acc-close-footer').count(), 1);
    const footerLayout = await page.locator('.settings-footer').evaluate((el) => {
      const logout = el.querySelector('#acc-logout').getBoundingClientRect();
      const close = el.querySelector('#acc-close-footer').getBoundingClientRect();
      return { logoutLeft: logout.left, closeLeft: close.left, closeTop: close.top };
    });
    assert.ok(footerLayout.logoutLeft < footerLayout.closeLeft, 'logout sits left of close');
    assert.ok(footerLayout.closeTop > 0, 'close button is rendered in the footer');
  });
});

test('regression: WAITING button gets an active filled style', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Waiting style regression', list: 'inbox' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Waiting style regression' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    await page.locator('#f-wait-btn').click();
    await page.locator('#f-wait-input').fill('Alex');
    await page.locator('#f-wait-input').press('Enter');
    await page.waitForTimeout(300);
    const button = page.locator('#f-wait-btn');
    await button.waitFor();
    assert.equal(await button.evaluate((el) => el.classList.contains('on')), true);
    assert.match((await button.textContent()) || '', /Alex/);
    const styles = await button.evaluate((el) => {
      const s = getComputedStyle(el);
      return { background: s.backgroundColor, border: s.borderTopColor, color: s.color, cls: el.className, matches: el.matches('.overlay-head .wait-btn.on') };
    });
    assert.notEqual(styles.background, 'rgba(0, 0, 0, 0)');
    assert.equal(styles.background, styles.border, JSON.stringify(styles));
    assert.equal(await page.locator('#f-wait-clear').isVisible(), true);
  });
});

test('regression: waiting-for entry lifecycle is exact', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Waiting lifecycle regression', list: 'inbox' });
  const readTask = async () => {
    const state = await alice('GET', '/api/state');
    return (state.data.tasks || []).find((x) => x.id === task.data.id);
  };

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Waiting lifecycle regression' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const button = page.locator('#f-wait-btn');
    const clear = page.locator('#f-wait-clear');
    const input = page.locator('#f-wait-input');
    const list = page.locator('#f-list-value');
    const isActive = () => button.evaluate((el) => el.classList.contains('on'));

    // Inactive task: no clear action, no waiting editor.
    assert.equal(await isActive(), false);
    assert.equal(await clear.isVisible(), false);
    assert.equal(await input.isVisible(), false);

    // Setting a waiting-for entry remembers the previous list.
    await button.click();
    assert.equal(await input.isVisible(), true);
    await input.fill('Alex');
    await input.press('Enter');
    await page.waitForTimeout(250);
    assert.equal(await input.isVisible(), false);
    assert.equal(await isActive(), true);
    assert.equal(await clear.isVisible(), true);
    assert.match((await list.textContent()) || '', /WAITING/);
    let saved = await readTask();
    assert.equal(saved.list, 'waiting');
    assert.equal(saved.prevList, 'inbox');
    assert.equal(saved.waitingFor, 'Alex');

    // The small x clears the entry without opening the editor and returns to the previous list.
    await clear.click();
    await page.waitForTimeout(250);
    assert.equal(await input.isVisible(), false);
    assert.equal(await isActive(), false);
    assert.equal(await clear.isVisible(), false);
    assert.match((await list.textContent()) || '', /INBOX/);
    saved = await readTask();
    assert.equal(saved.list, 'inbox');
    assert.equal(saved.prevList || null, null);
    assert.equal(saved.waitingFor, '');

    // Selecting WAITING manually also remembers the previous list, and x returns there.
    await page.locator('#f-list-trigger').click();
    await page.locator('#f-list-menu .field-option[data-value="waiting"]').click();
    await page.waitForTimeout(250);
    assert.equal(await isActive(), true);
    assert.equal(await clear.isVisible(), true);
    saved = await readTask();
    assert.equal(saved.list, 'waiting');
    assert.equal(saved.prevList, 'inbox');
    assert.equal(saved.waitingFor, '');
    await clear.click();
    await page.waitForTimeout(250);
    assert.equal(await isActive(), false);
    assert.equal(await clear.isVisible(), false);
    assert.match((await list.textContent()) || '', /INBOX/);
    saved = await readTask();
    assert.equal(saved.list, 'inbox');
    assert.equal(saved.prevList || null, null);
    assert.equal(saved.waitingFor, '');

    // Changing the list away from WAITING clears the waiting-for entry and the previous list.
    await button.click();
    await input.fill('Bob');
    await input.press('Enter');
    await page.waitForTimeout(250);
    saved = await readTask();
    assert.equal(saved.list, 'waiting');
    assert.equal(saved.prevList, 'inbox');
    assert.equal(saved.waitingFor, 'Bob');
    await page.locator('#f-list-trigger').click();
    await page.locator('#f-list-menu .field-option[data-value="backlog"]').click();
    await page.waitForTimeout(250);
    assert.equal(await isActive(), false);
    assert.equal(await clear.isVisible(), false);
    assert.equal(await input.isVisible(), false);
    assert.match((await list.textContent()) || '', /BACKLOG/);
    saved = await readTask();
    assert.equal(saved.list, 'backlog');
    assert.equal(saved.prevList || null, null);
    assert.equal(saved.waitingFor, '');
  });
});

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

    // Palette opens from anywhere, filters tasks and restores focus after Esc.
    await page.keyboard.press('Control+k');
    await page.locator('#command-palette').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'palette-input');
    await page.keyboard.type('Keyboard Alpha');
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

test('regression: global HEUTE comments toggle shows and hides all panels', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Comment regression', list: 'working' });
  await alice('POST', `/api/tasks/${task.data.id}/comments`, { text: 'Regression comment' });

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

test('regression: HEUTE hours update the total and persist', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Hours regression', list: 'working' });

  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    const input = page.locator('[data-group="working"] .mini-task', { hasText: 'Hours regression' }).locator('.hours-input');
    await input.fill('1,5');
    await input.press('Enter');
    await page.waitForTimeout(400);
    assert.equal(await input.inputValue(), '1,5');
    assert.match((await page.locator('#worked-total').textContent()) || '', /1,5h/);
    const state = await alice('GET', '/api/state');
    const saved = (state.data.tasks || []).find((x) => x.id === task.data.id);
    assert.ok(saved && (saved.workDays || []).includes(localDate()));
    assert.equal(saved.workHours[localDate()], 1.5);
  });
});

test('regression: done tasks in HEUTE still accept hours', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Done hours regression', list: 'working' });
  await alice('POST', `/api/tasks/${task.data.id}/comments`, { text: 'Done comment regression' });
  assert.equal((await alice('PATCH', `/api/tasks/${task.data.id}`, { done: true, completedAt: new Date().toISOString() })).status, 200);

  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    const input = page.locator('[data-group="done"] .mini-task', { hasText: 'Done hours regression' }).locator('.hours-input');
    await input.waitFor();
    await input.fill('2,5');
    await input.press('Enter');
    await page.waitForTimeout(400);
    assert.equal(await input.inputValue(), '2,5');
    const doneRow = page.locator('[data-group="done"] .mini-task', { hasText: 'Done hours regression' });
    assert.equal(await doneRow.locator('.c-btn.has-comments').count(), 1);
    await doneRow.locator('.c-btn').click();
    await page.locator('#sec-worked .mini-comments .mc-item', { hasText: 'Done comment regression' }).waitFor();
    assert.match((await page.locator('#worked-total').textContent()) || '', /2,5h/);
    const state = await alice('GET', '/api/state');
    const saved = (state.data.tasks || []).find((x) => x.id === task.data.id);
    assert.equal(saved.workHours[localDate()], 2.5);
  });
});

test('regression: HEUTE picker excludes tasks already visible', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Visible regression', list: 'working' });
  await alice('POST', '/api/tasks', { title: 'Picker regression', list: 'inbox' });

  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    await page.locator('#add-toggle').click();
    assert.equal(await page.locator('#add-groups .add-item', { hasText: 'Visible regression' }).count(), 0);
    await page.locator('#add-groups .add-group-head', { hasText: 'INBOX' }).click();
    await page.locator('#add-groups .add-item', { hasText: 'Picker regression' }).waitFor();
  });
});

test('regression: notes overlay fills the viewport', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await setupAlice(srv);
  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    await page.locator('[data-testid="notes-expand"]').click();
    await page.locator('[data-testid="notes-overlay"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    const box = await page.locator('[data-testid="notes-overlay"] .overlay-card').boundingBox();
    const viewport = page.viewportSize();
    assert.ok(box && viewport && box.width > viewport.width * 0.9);
    await page.locator('[data-testid="notes-minimize"]').click();
    await page.locator('[data-testid="notes-overlay"]').waitFor({ state: 'hidden' });
  });
});

test('regression: image resize keeps pixel width and the frame stays in the editor', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const task = await alice('POST', '/api/tasks', { title: 'Resize regression', list: 'inbox' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Resize regression' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const img = await uploadImage(page, '#editor-wrap');
    await resizeImage(page, '#editor-wrap', img);

    const style = await img.getAttribute('style');
    assert.match(String(style), /width: \d+px/);
    const widthPx = parseInt((String(style).match(/(\d+)px/) || [])[1], 10);
    assert.ok(Number.isFinite(widthPx));
    const layer = await page.locator('#editor-wrap .img-frame-layer').boundingBox();
    const editor = await page.locator('#editor-wrap .editor').boundingBox();
    const handle = await page.locator('#editor-wrap .img-handle').boundingBox();
    assert.ok(layer && editor && handle);
    assert.ok(Math.abs(layer.width - editor.width) < 2 && Math.abs(layer.height - editor.height) < 2);
    assert.ok(handle.x >= editor.x && handle.y >= editor.y);
    assert.ok(handle.x + handle.width <= editor.x + editor.width + 1);
    assert.ok(handle.y + handle.height <= editor.y + editor.height + 1);

    // A layout change before a selected image (e.g. a new block from Enter)
    // moves the image and must move the floating frame with it.
    await img.click();
    const imageBefore = await img.boundingBox();
    const frameBefore = await page.locator('#editor-wrap .img-frame').boundingBox();
    await page.evaluate(() => {
      const image = document.querySelector('#editor-wrap .editor img');
      const ed = document.querySelector('#editor-wrap .editor');
      image.style.marginTop = '40px';
      ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertParagraph' }));
    });
    await page.waitForTimeout(250);
    const imageAfter = await img.boundingBox();
    const frameAfter = await page.locator('#editor-wrap .img-frame').boundingBox();
    assert.ok(imageBefore && frameBefore && imageAfter && frameAfter);
    assert.ok(imageAfter.y > imageBefore.y + 5, 'layout change must move the image down');
    assert.ok(frameAfter.y > frameBefore.y + 5, 'the frame must follow the image');
    assert.ok(Math.abs(frameAfter.y - (imageAfter.y - 3)) < 3, 'frame must stay aligned with the image');

    await page.locator('[data-testid="overlay-close"]').click();
    await page.waitForTimeout(350);
    await page.locator('.task .title', { hasText: 'Resize regression' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const reopened = page.locator('#editor-wrap .editor img').first();
    await reopened.waitFor();
    assert.match(String(await reopened.getAttribute('style')), new RegExp('width: ' + widthPx + 'px'));
    const saved = await alice('GET', `/api/tasks/${task.data.id}`);
    assert.match(saved.data.note || '', /width: \d+px/);
  });
});

test('regression: typing clears image selection before deleting text', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Image selection typing', list: 'inbox' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Image selection typing' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const img = await uploadImage(page, '#editor-wrap');
    await img.click();
    await page.locator('#editor-wrap .img-frame').waitFor();
    await page.keyboard.type('X');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#editor-wrap .img-frame').count(), 0);
    assert.equal(await page.locator('#editor-wrap .editor img').count(), 1);
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#editor-wrap .editor img').count(), 1);
  });
});

test('regression: moving a framed image keeps width and disables native drag', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Move regression', list: 'inbox' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Move regression' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const img = await uploadImage(page, '#editor-wrap');
    await resizeImage(page, '#editor-wrap', img);
    const width = await img.evaluate((el) => el.getBoundingClientRect().width);

    await page.locator('#editor-wrap .editor').click({ position: { x: 10, y: 10 } });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    const nativeDragPrevented = await page.evaluate(() => {
      const image = document.querySelector('#editor-wrap .editor img');
      const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() });
      image.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    assert.equal(nativeDragPrevented, true);

    const ib = await img.boundingBox();
    const eb = await page.locator('#editor-wrap .editor').boundingBox();
    assert.ok(ib && eb);
    await page.mouse.move(ib.x + ib.width / 2, ib.y + ib.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(ib.x + ib.width / 2 + i * 5, eb.y + eb.height - 20);
    }
    await page.mouse.up();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#editor-wrap .editor img').count(), 1);
    assert.equal(await page.locator('#editor-wrap .editor').evaluate((el) => el.classList.contains('drop-active')), false);
    const movedWidth = await page.locator('#editor-wrap .editor img').first().evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(Math.abs(movedWidth - width) < 2);
  });
});

test('regression: Ctrl+X / Ctrl+V work with a framed image', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Clipboard regression', list: 'inbox' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Clipboard regression' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();
    const img = await uploadImage(page, '#editor-wrap');
    await resizeImage(page, '#editor-wrap', img);
    const width = await img.evaluate((el) => el.getBoundingClientRect().width);

    await img.click();
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#editor-wrap .editor img').count(), 0);
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(600);
    assert.equal(await page.locator('#editor-wrap .editor img').count(), 1);
    const pastedWidth = await page.locator('#editor-wrap .editor img').first().evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(Math.abs(pastedWidth - width) < 2);
  }, { permissions: ['clipboard-read', 'clipboard-write'] });
});
