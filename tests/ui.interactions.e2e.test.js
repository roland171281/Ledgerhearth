'use strict';

/**
 * UI browser E2E (part 5/8).
 */
const test = require('node:test');
const {
  assert, startTestServer, createCookieClient, withPage, setupAlice, loginInBrowser,
  currentIsoWeekBounds, openTask, closeTask, setRangeByOffsets, selectText, clickInText,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
  EDITOR, PNG_BASE64,
} = require('./helpers/e2e-ui');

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

test('UI E2E: sidebar task drops persist work and completion transitions', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const workingTask = await alice('POST', '/api/tasks', { title: 'Drop-Working', list: 'inbox' });
  const doneTask = await alice('POST', '/api/tasks', { title: 'Drop-Done', list: 'inbox' });

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('[data-nav="inbox"]').click();
    await page.locator('.task[data-task-id="' + workingTask.data.id + '"] .work-btn').click();
    await page.locator('[data-nav="working"]').click();
    const workingRow = page.locator('.task[data-task-id="' + workingTask.data.id + '"]');
    const workingNav = page.locator('[data-nav="working"]');
    const from = await workingRow.boundingBox();
    const to = await workingNav.boundingBox();
    assert.ok(from && to);
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
    await page.mouse.up();

    await page.waitForFunction(async (id) => {
      const response = await fetch('/api/tasks/' + id);
      const task = await response.json();
      return task.list === 'working';
    }, workingTask.data.id);
    await page.locator('[data-nav="inbox"]').click();
    await page.locator('.task[data-task-id="' + doneTask.data.id + '"] .check').click();
    const done = await alice('GET', `/api/tasks/${doneTask.data.id}`);
    assert.equal(done.data.done, true);
    assert.ok(done.data.completedAt);

    await page.locator('[data-nav="done"]').click();
    const doneRow = page.locator('.task[data-task-id="' + doneTask.data.id + '"]');
    await doneRow.waitFor();
    const doneBox = await doneRow.boundingBox();
    const inboxBox = await page.locator('[data-nav="inbox"]').boundingBox();
    assert.ok(doneBox && inboxBox);
    await page.mouse.move(doneBox.x + doneBox.width / 2, doneBox.y + doneBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(doneBox.x + doneBox.width / 2 + 12, doneBox.y + doneBox.height / 2);
    await page.mouse.move(inboxBox.x + inboxBox.width / 2, inboxBox.y + inboxBox.height / 2, { steps: 5 });
    await page.mouse.up();

    await page.waitForFunction(async (id) => {
      const response = await fetch('/api/tasks/' + id);
      const task = await response.json();
      return task.list === 'inbox' && !task.done && task.completedAt === null;
    }, doneTask.data.id);
    await page.reload();
    const workingSaved = await alice('GET', `/api/tasks/${workingTask.data.id}`);
    const doneSaved = await alice('GET', `/api/tasks/${doneTask.data.id}`);
    assert.equal(workingSaved.data.list, 'working');
    assert.equal(workingSaved.data.prevList, 'inbox');
    assert.equal(doneSaved.data.list, 'inbox');
    assert.equal(doneSaved.data.done, false);
    assert.equal(doneSaved.data.completedAt, null);
  });
});

test('UI E2E: personal tag registry rename/merge leaves shared task labels unchanged', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);

  await alice('POST', '/api/tasks', { title: 'Bestand-Task', list: 'inbox', tags: ['alt-tag'] });
  await alice('POST', '/api/tags', { name: 'alt-tag' });
  await alice('POST', '/api/tags', { name: 'neu-tag' });
  const second = await alice('POST', '/api/tasks', { title: 'Tag-Ziel', list: 'inbox' });
  const secondId = second.data.id;

  await withPage(t, async (page) => {
    await loginInBrowser(page, srv.baseUrl);
    await page.locator('.task .title', { hasText: 'Tag-Ziel' }).click();
    await page.locator('[data-testid="task-overlay"]').waitFor();

    // Add tag chip "#neu-tag" via overlay tag input.
    const tagInp = page.locator('#f-tags-editor .tag-input');
    await tagInp.fill('neu');
    await page.locator('#f-tags-editor .tag-dd').waitFor({ state: 'visible' });
    await tagInp.press('Escape');
    await page.locator('#f-tags-editor .tag-dd').waitFor({ state: 'hidden' });
    assert.equal(await tagInp.inputValue(), '', 'Escape discards the unaccepted tag draft');
    assert.equal(await page.locator('#f-tags-editor .tag-chip').count(), 0,
      'Escape dismisses suggestions without accepting the typed tag');
    assert.equal(await page.locator('[data-testid="task-overlay"]').isVisible(), true,
      'Escape closes tag suggestions without closing the task overlay');
    await tagInp.evaluate((input) => input.blur());
    await page.waitForTimeout(160);
    const afterEscape = (await alice('GET', `/api/tasks/${secondId}`)).data;
    assert.deepEqual(afterEscape.tags || [], [], 'blur after Escape does not save the discarded draft');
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

    // The registry entry merges, while the independent task label remains.
    const remaining = page.locator('#tag-admin-list .tag-admin-row', { hasText: '#neu-tag' });
    await remaining.waitFor();
    assert.equal(await remaining.locator('.adm-register').count(), 1);
    assert.match(
      (await page.locator('#tag-admin-list .tag-admin-row', { hasText: '#alt-tag' }).textContent()) || '',
      /1 Task/
    );

    const savedSecond = await alice('GET', `/api/tasks/${secondId}`);
    assert.deepEqual(savedSecond.data.tags, ['neu-tag']);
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
