'use strict';

/**
 * regression browser E2E (part 1/3).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, pad, localDate, openToday,
  SVG, uploadImage, resizeImage,
} = require('./helpers/regressions-e2e');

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
    await page.locator('.account-backdrop').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.account-backdrop').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#main h1').isVisible(), true,
      'Escape closes account settings without dismissing the underlying app view');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.testid), 'account-btn',
      'Escape returns focus to the account trigger');
    await page.locator('[data-testid="account-btn"]').click();
    await page.locator('[data-testid="account-title"]').waitFor();
    assert.match((await page.locator('[data-testid="account-title"]').textContent()) || '', /alice/);

    for (const tab of ['appearance', 'security']) {
      await page.locator(`[data-settings-tab="${tab}"]`).click();
      assert.equal(await page.locator(`[data-settings-pane="${tab}"]`).isVisible(), true);
      await page.keyboard.press('Escape');
      await page.locator('.account-backdrop').waitFor({ state: 'detached' });
      assert.equal(await page.locator('#main h1').isVisible(), true,
        `Escape from the ${tab} settings pane closes settings, not the underlying view`);
      await page.locator('[data-testid="account-btn"]').click();
      await page.locator('[data-testid="account-title"]').waitFor();
    }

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

    await page.locator('[data-testid="system-upgrade-now"]').click();
    await page.locator('.admin-prompt-backdrop').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.admin-prompt-backdrop').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.account-backdrop').isVisible(), true,
      'Escape cancels the system password prompt but leaves settings open');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.testid), 'system-upgrade-now',
      'Escape returns focus to the system action that opened the password prompt');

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
    await page.locator('.confirm-dialog-backdrop').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.confirm-dialog-backdrop').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.account-backdrop').isVisible(), true,
      'Escape cancels an admin confirmation without closing settings');
    assert.equal(await page.locator('.admin-user', { hasText: '@carol' }).count(), 1,
      'Escape leaves the user unchanged');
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
