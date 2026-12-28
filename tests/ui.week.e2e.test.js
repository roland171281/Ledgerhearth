'use strict';

/**
 * UI browser E2E (part 2/8).
 */
const test = require('node:test');
const {
  assert, startTestServer, createCookieClient, withPage, setupAlice, loginInBrowser,
  currentIsoWeekBounds, openTask, closeTask, setRangeByOffsets, selectText, clickInText,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
  EDITOR, PNG_BASE64,
} = require('./helpers/e2e-ui');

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
  const [year, month] = monStr.split('-').map(Number);
  const outsideWeek = Array.from({ length: new Date(year, month, 0).getDate() }, (_, i) => i + 1)
    .map((d) => `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
    .filter((ds) => new Date(`${ds}T12:00:00`).getDay() % 6 !== 0 && (ds < monStr || ds > satStr));
  const longDateStr = outsideWeek[0];
  const zeroDateStr = outsideWeek[outsideWeek.length - 1];
  const longTask = await alice('POST', '/api/tasks', {
    title: 'Sehr langer Aufgabentitel ' + 'X'.repeat(120),
    list: 'backlog',
  });
  await alice('PUT', `/api/tasks/${longTask.data.id}/work/${longDateStr}`, { hours: 1 });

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
    if (monStr.slice(0, 7) !== satStr.slice(0, 7)) {
      await page.locator('#w-next').click();
    }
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
    const friCell = page.locator(`.month-cell[data-date="${friStr}"]`);
    if (friDate.getMonth() === satDate.getMonth()) {
      const friBox = await friCell.boundingBox();
      assert.ok(satBox.x > friBox.x, 'Saturday sits right of Friday in the same week row');
      assert.ok(Math.abs(satBox.y - friBox.y) < 2, 'Saturday shares the Friday week row');
      assert.ok(Math.abs(satBox.width - friBox.width) < 2,
        'Saturday has the same column width as Friday (not stretched)');
    } else {
      assert.equal(await friCell.count(), 0, 'previous-month Friday has no dated cell');
      const outsideFriday = await page.locator(`.month-cell[data-date="${satStr}"]`)
        .locator('xpath=..').locator('.month-cell.outside').last().boundingBox();
      assert.ok(satBox.x > outsideFriday.x, 'Saturday sits right of the outside Friday placeholder');
      assert.ok(Math.abs(satBox.y - outsideFriday.y) < 2, 'Saturday shares the Friday week row');
      assert.ok(Math.abs(satBox.width - outsideFriday.width) < 2,
        'Saturday has the same column width as the outside Friday placeholder');
    }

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
