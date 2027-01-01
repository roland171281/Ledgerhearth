'use strict';

/**
 * regression browser E2E (part 3/3).
 */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, pad, localDate, openToday,
  SVG, uploadImage, resizeImage,
} = require('./helpers/regressions-e2e');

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
    assert.equal(await page.locator('#worked-total').getAttribute('role'), 'group');
    assert.match((await page.locator('#worked-total').getAttribute('aria-label')) || '', /Summe Aufgabenstunden/);
    await page.locator('#sec-worked .c-count').first().evaluate((el) => { el.textContent = '100'; });
    await input.press('Enter');
    const rowUnit = await input.locator('xpath=..').locator('.hours-unit').boundingBox();
    const totalUnit = await page.locator('#worked-total .hours-unit').boundingBox();
    assert.ok(rowUnit && totalUnit && Math.abs(rowUnit.x - totalUnit.x) <= 1, `task sum h aligns with row h (${rowUnit?.x} vs ${totalUnit?.x})`);
    const state = await alice('GET', '/api/state');
    const saved = (state.data.tasks || []).find((x) => x.id === task.data.id);
    assert.ok(saved && (saved.workDays || []).includes(localDate()));
    assert.equal(saved.workHours[localDate()], 1.5);
  });
});

test('regression: dated task and extras sums align with their row hour units', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const yesterday = localDate(new Date(Date.now() - 864e5));
  const task = await alice('POST', '/api/tasks', { title: 'Dated alignment task', list: 'working' });
  await alice('PUT', `/api/tasks/${task.data.id}/work/${yesterday}`, { hours: 1.5 });
  for (let index = 0; index < 99; index += 1) {
    await alice('POST', `/api/tasks/${task.data.id}/comments`, {
      text: `Comment ${index + 1}`, createdAt: `${yesterday}T10:00:00`,
    });
  }
  const doneTask = await alice('POST', '/api/tasks', { title: 'Dated done alignment task', list: 'working' });
  await alice('PATCH', `/api/tasks/${doneTask.data.id}`, { done: true, completedAt: `${yesterday}T11:00:00` });
  await alice('PUT', `/api/tasks/${doneTask.data.id}/work/${yesterday}`, { hours: 0.5 });
  await alice('POST', `/api/days/${yesterday}/extras`, { title: 'Dated alignment extra', hours: 0.5 });

  await withPage(t, async (page) => {
    await openToday(page, srv.baseUrl);
    await page.locator('#d-prev').click();
    const taskRow = page.locator('#sec-worked .mini-task', { hasText: 'Dated alignment task' });
    await taskRow.waitFor();
    assert.match((await page.locator('#worked-total').textContent()) || '', /2,0h/);
    assert.equal((await taskRow.locator('.c-count').textContent())?.trim(), '99');
    await taskRow.locator('.c-btn').click();
    const commentInput = page.locator('#sec-worked .mini-comments .mc-input-row input');
    await commentInput.fill('Comment 100');
    await commentInput.press('Enter');
    await page.waitForFunction((id) => document.querySelector(`[data-task-id="${id}"] .c-count`)?.textContent.trim() === '100', task.data.id);
    const taskUnit = await taskRow.locator('.hours-unit').boundingBox();
    const taskTotalUnit = await page.locator('#worked-total .hours-unit').boundingBox();
    assert.ok(taskUnit && taskTotalUnit && Math.abs(taskUnit.x - taskTotalUnit.x) <= 1, `dated task sum h aligns with row h (${taskUnit?.x} vs ${taskTotalUnit?.x})`);

    const doneRow = page.locator('#sec-done .mini-task', { hasText: 'Dated done alignment task' });
    await doneRow.waitFor();
    const doneUnit = await doneRow.locator('.hours-unit').boundingBox();
    assert.ok(doneUnit && taskTotalUnit && Math.abs(doneUnit.x - taskTotalUnit.x) <= 1, `dated completed task h aligns with task sum h (${doneUnit?.x} vs ${taskTotalUnit?.x})`);

    const extraRow = page.locator('#sec-extras .extra-row', { hasText: 'Dated alignment extra' });
    await extraRow.waitFor();
    assert.match((await page.locator('#extras-total').textContent()) || '', /0,5h/);
    const extraUnit = await extraRow.locator('.hours-unit').boundingBox();
    const extraTotalUnit = await page.locator('#extras-total .hours-unit').boundingBox();
    assert.ok(extraUnit && extraTotalUnit && Math.abs(extraUnit.x - extraTotalUnit.x) <= 1, `extras sum h aligns with row h (${extraUnit?.x} vs ${extraTotalUnit?.x})`);
    assert.equal(await page.locator('#extras-total').getAttribute('role'), 'group');
    assert.match((await page.locator('#extras-total').getAttribute('aria-label')) || '', /Summe Sonstigesstunden/);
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

    // A new block before a selected image moves it and must move its frame too.
    await img.click();
    const imageBefore = await img.boundingBox();
    const frameBefore = await page.locator('#editor-wrap .img-frame').boundingBox();
    await page.evaluate(() => {
      const image = document.querySelector('#editor-wrap .editor img');
      const ed = document.querySelector('#editor-wrap .editor');
      ed.style.overflowAnchor = 'none';
      const block = document.createElement('p');
      block.textContent = 'Layout change';
      const anchor = image.parentElement === ed ? image : image.parentElement;
      anchor.before(block);
      ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertParagraph' }));
    });
    await page.waitForTimeout(250);
    const imageAfter = await img.boundingBox();
    const frameAfter = await page.locator('#editor-wrap .img-frame').boundingBox();
    assert.ok(imageBefore && frameBefore && imageAfter && frameAfter);
    assert.ok(imageAfter.y > imageBefore.y + 5, `layout change must move the image down (${imageBefore.y} -> ${imageAfter.y})`);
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
