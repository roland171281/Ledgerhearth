'use strict';

/** Project description outline browser coverage. */
const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openProject, closeProject,
} = require('./helpers/project-layout-e2e');

async function assertPageHeaderGeometry(page, mode) {
  await page.mouse.move(4, 4);
  const geometry = await page.locator('.pages-shell').evaluate((shell) => {
    const railHeader = shell.querySelector('.pages-rail-head').getBoundingClientRect();
    const toolbarEl = shell.querySelector('.pages-editor .toolbar');
    const toolbar = toolbarEl.getBoundingClientRect();
    const searchWrap = shell.querySelector('.pages-editor .project-description-search-wrap');
    const search = searchWrap.getBoundingClientRect();
    const field = searchWrap.querySelector('.project-description-search').getBoundingClientRect();
    const icon = searchWrap.querySelector('.search-icon').getBoundingClientRect();
    const input = searchWrap.querySelector('input').getBoundingClientRect();
    const searchStyle = getComputedStyle(searchWrap.querySelector('.project-description-search'));
    const historyStyle = getComputedStyle(toolbarEl.querySelector('.editor-history-controls'));
    const dividerStyle = getComputedStyle(toolbarEl.querySelector('.editor-history-controls'), '::after');
    const editStyle = getComputedStyle(document.querySelector('.project-desc-edit'));
    return {
      dividerOffset: Math.abs(railHeader.bottom - toolbar.bottom), searchRightGap: toolbar.right - search.right,
      searchBorder: searchStyle.borderTopStyle, searchBorderWidth: searchStyle.borderTopWidth,
      searchBorderColor: searchStyle.borderTopColor, searchFill: searchStyle.backgroundColor,
      searchHeight: searchStyle.height, searchWeight: searchStyle.fontWeight,
      labelColor: searchStyle.color, placeholderColor: getComputedStyle(searchWrap.querySelector('input'), '::placeholder').color,
      historyDivider: historyStyle.borderLeftStyle,
      historyDividerWidth: historyStyle.borderLeftWidth,
      historyDisplay: historyStyle.display,
      dividerWidth: dividerStyle.width,
      dividerHeight: dividerStyle.height,
      dividerBackground: dividerStyle.backgroundColor,
      iconCenterOffset: Math.abs((icon.top + icon.bottom - field.top - field.bottom) / 2),
      inputCenterOffset: Math.abs((input.top + input.bottom - field.top - field.bottom) / 2),
      editButtonWeight: editStyle.fontWeight,
      searchStyle: {
        border: searchStyle.borderTopColor, fill: searchStyle.backgroundColor, radius: searchStyle.borderRadius,
        height: searchStyle.height, size: searchStyle.fontSize, weight: searchStyle.fontWeight, padding: searchStyle.padding,
      },
    };
  });
  assert.ok(geometry.dividerOffset <= 1, `${mode}: rail and editor dividers align: ${JSON.stringify(geometry)}`);
  assert.ok(geometry.searchRightGap >= 0 && geometry.searchRightGap <= 12,
    `${mode}: project search stays at the toolbar's right edge: ${JSON.stringify(geometry)}`);
  assert.equal(geometry.searchBorder, 'solid', `${mode}: search keeps its focus border geometry`);
  assert.equal(geometry.searchBorderWidth, '1px');
  assert.equal(geometry.searchBorderColor, 'rgba(0, 0, 0, 0)', `${mode}: resting search has no visible outline`);
  assert.equal(geometry.searchFill, 'rgba(0, 0, 0, 0)', `${mode}: resting search has no filled pill`);
  assert.equal(geometry.searchHeight, '30px', `${mode}: search aligns with the toolbar control row`);
  assert.equal(geometry.searchWeight, '400', `${mode}: placeholder uses regular weight`);
  assert.equal(geometry.placeholderColor, geometry.labelColor, `${mode}: placeholder uses the muted toolbar color`);
  assert.equal(geometry.historyDivider, 'none', `${mode}: divider is not attached to the history container`);
  assert.equal(geometry.historyDividerWidth, '0px');
  if (mode === 'editing') {
    assert.notEqual(geometry.historyDisplay, 'none', 'history controls and divider are visible while editing');
    assert.equal(geometry.dividerWidth, '1px');
    assert.equal(geometry.dividerHeight, '17px');
    assert.notEqual(geometry.dividerBackground, 'rgba(0, 0, 0, 0)');
  } else {
    assert.equal(geometry.historyDisplay, 'none', 'locked mode hides history controls and divider');
  }
  assert.ok(geometry.iconCenterOffset <= 1, `${mode}: search icon is vertically centered`);
  assert.ok(geometry.inputCenterOffset <= 1, `${mode}: search text field is vertically centered`);
  assert.notEqual(geometry.searchWeight, geometry.editButtonWeight,
    `${mode}: search stays quieter than the Edit button`);
}

test('UI E2E: project outline hierarchy, navigation and natural rail sizing', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const paragraphs = Array.from({ length: 16 }, (_, index) => `<p>Abschnitt ${index + 1} mit weiterem Inhalt.</p>`).join('');
  const single = (await alice('POST', '/api/projects', {
    name: 'Gliederung Beschreibung', description: `<h1>Überblick</h1><h2>Ziel</h2>${paragraphs}<h3>Etappe</h3>${paragraphs}`,
  })).data;
  const plain = (await alice('POST', '/api/projects', { name: 'Beschreibung ohne Gliederung', description: '<p>Nur Text.</p>' })).data;
  const fewPages = (await alice('POST', '/api/projects', { name: 'Kurze Seitenliste' })).data;
  await alice('POST', `/api/projects/${fewPages.id}/pages`, { title: 'Seite Eins', content: '<h2>Kurzer Plan</h2>' });
  await alice('POST', `/api/projects/${fewPages.id}/pages`, { title: 'Seite Zwei', content: '<p>Weiter.</p>' });
  const paged = (await alice('POST', '/api/projects', { name: 'Gliederung Seiten' })).data;
  await alice('POST', `/api/projects/${paged.id}/pages`, {
    title: 'Mit Gliederung', content: `<h1>Planung</h1>${paragraphs}<h2>Termin</h2><h3>Details</h3><pre><code class="language-python">import os</code></pre>`,
  });
  await alice('POST', `/api/projects/${paged.id}/pages`, { title: 'Ohne Gliederung', content: '<p>Nur Text</p>' });
  for (let index = 3; index <= 53; index++) {
    await alice('POST', `/api/projects/${paged.id}/pages`, { title: `Seite ${index}`, content: '<p>Inhalt</p>' });
  }

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    await openProject(page, single.name);
    const singleItems = page.locator('.project-description-outline-host [data-testid="project-outline-item"]');
    await page.locator('.project-description-outline-host .project-outline').waitFor({ state: 'visible' });
    assert.deepEqual(await singleItems.allTextContents(), ['Überblick', 'Ziel', 'Etappe']);
    const descriptionSearch = page.locator('.project-desc-body .project-description-search input');
    assert.equal(await page.locator('.project-desc-head .project-search-btn').count(), 0);
    assert.equal(await descriptionSearch.getAttribute('aria-label'), 'Inhalte suchen');
    assert.ok(await descriptionSearch.evaluate((input) => input.compareDocumentPosition(
      input.closest('.toolbar').querySelector('.editor-history-controls'),
    ) & Node.DOCUMENT_POSITION_PRECEDING));
    assert.ok(await descriptionSearch.evaluate((input) => {
      const toolbar = input.closest('.toolbar').getBoundingClientRect();
      return toolbar.right - input.closest('.project-description-search-wrap').getBoundingClientRect().right <= 12;
    }), 'single-description search stays at the toolbar right edge');
    await descriptionSearch.focus();
    assert.notEqual(await descriptionSearch.evaluate((input) =>
      getComputedStyle(input.closest('.project-description-search')).borderTopColor), 'rgba(0, 0, 0, 0)',
    'focus shows the accent outline while the resting field stays neutral');
    assert.equal(await descriptionSearch.evaluate((input) => getComputedStyle(input.closest('.toolbar').querySelector('.editor-history-controls')).borderLeftStyle), 'none');
    await descriptionSearch.fill('Ziel');
    await page.locator('[data-testid="description-search-result"]').waitFor();
    assert.equal(await page.locator('.project-description-search-group').count(), 1);
    assert.equal(await descriptionSearch.getAttribute('aria-expanded'), 'true');
    assert.match(await page.locator('.project-description-search-group').first().innerText(), /Beschreibung/);
    await descriptionSearch.evaluate((input) => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    assert.equal(await page.locator('[data-testid="description-search-results"]').isVisible(), false);
    assert.equal(await descriptionSearch.evaluate((input) => document.activeElement === input), true,
      'a non-focusable outside target can close results without blurring the field');
    await descriptionSearch.click();
    assert.equal(await page.locator('[data-testid="description-search-results"]').isVisible(), true,
      'clicking an already focused search field reopens existing results');
    await descriptionSearch.press('ArrowDown');
    assert.equal(await page.locator('[data-testid="description-search-result"]').evaluate((button) => document.activeElement === button), true,
      'ArrowDown focuses the first search result');
    assert.equal(await page.locator('[data-testid="description-search-result"]').evaluate((button) =>
      button.closest('.project-description-search-wrap') !== null), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-testid="description-search-results"]').isVisible(), false,
      'Escape from a focused result closes the result panel');
    assert.equal(await page.locator('[data-testid="project-overlay"]').isVisible(), true,
      'Escape from a result does not close the project');
    assert.equal(await descriptionSearch.evaluate((input) => document.activeElement === input), true,
      'Escape from a result returns focus to the search field');
    await descriptionSearch.fill('Ziel');
    await page.locator('[data-testid="description-search-result"]').waitFor();
    await page.locator('.project-desc-body .editor').click({ position: { x: 20, y: 80 } });
    assert.equal(await page.locator('[data-testid="description-search-results"]').isVisible(), false,
      'clicking outside the inline search closes its result menu');
    assert.equal(await descriptionSearch.inputValue(), 'Ziel', 'outside click preserves the search text');
    await descriptionSearch.focus();
    assert.equal(await page.locator('[data-testid="description-search-results"]').isVisible(), true,
      'focusing the search field reopens existing results');
    await descriptionSearch.press('ArrowDown');
    assert.equal(await page.locator('[data-testid="description-search-result"]').evaluate((button) => document.activeElement === button), true);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.classList.contains('editor'));
    await descriptionSearch.fill('nicht vorhanden');
    await page.getByText('Keine Inhaltstreffer gefunden.').waitFor();
    await descriptionSearch.press('Escape');
    assert.equal(await descriptionSearch.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('[data-testid="project-overlay"]').isVisible(), true,
      'Escape closes the search results without closing the project');
    const hierarchy = await singleItems.evaluateAll((items) => items.map((item) => {
      const style = getComputedStyle(item);
      return { size: parseFloat(style.fontSize), margin: parseFloat(style.marginLeft), padding: parseFloat(style.paddingLeft) };
    }));
    assert.ok(hierarchy[0].size > hierarchy[1].size && hierarchy[1].size > hierarchy[2].size);
    assert.ok(hierarchy[0].margin + hierarchy[0].padding < hierarchy[1].margin + hierarchy[1].padding);
    assert.ok(hierarchy[1].margin + hierarchy[1].padding < hierarchy[2].margin + hierarchy[2].padding);
    await page.locator('.project-desc-max:not(.project-tasks-max)').click();
    assert.equal(await page.locator('.project-desc-card').evaluate((card) => card.classList.contains('maximized')), true);
    assert.equal(await page.locator('.project-description-editor-host .editor').evaluate((editor) => getComputedStyle(editor).maxHeight), 'none');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.project-desc-card').evaluate((card) => card.classList.contains('maximized')), false,
      'Escape restores a maximized description first');
    assert.equal(await page.locator('[data-testid="project-overlay"]').isVisible(), true,
      'Escape keeps the project open after restoring its description');
    await page.locator('[data-el="tasksMax"]').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-el="tasksCard"]').evaluate((card) => card.classList.contains('maximized')), false,
      'Escape restores a maximized task card first');
    assert.equal(await page.locator('[data-testid="project-overlay"]').isVisible(), true,
      'Escape keeps the project open after restoring its task card');
    await singleItems.nth(2).click();
    await page.waitForFunction(() => document.querySelector('.project-description-editor-host .editor h3').getAnimations().length > 0);
    await page.waitForFunction(() => document.querySelector('.project-description-editor-host .editor').scrollTop > 0);
    assert.equal(await page.locator('.project-description-editor-host .editor h3').evaluate((heading) => heading.outerHTML.includes('project-outline-highlight')), false);
    await closeProject(page);
    await openProject(page, plain.name);
    await page.locator('.project-description-outline-host .project-outline').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.project-description-shell').evaluate((shell) => shell.classList.contains('has-project-outline')), false);
    await closeProject(page);

    await openProject(page, fewPages.name);
    await page.locator('.project-desc-max:not(.project-tasks-max)').click();
    const shortRailSizes = await page.locator('.pages-rail').evaluate((el) => ({
      rail: el.clientHeight,
      list: (() => {
        const list = el.querySelector('.pages-list');
        const style = getComputedStyle(list);
        const rowsHeight = [...list.children].reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
        return { actual: list.clientHeight, content: rowsHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) };
      })(),
      gap: el.querySelector('.project-outline').getBoundingClientRect().top -
        el.querySelector('.pages-list').lastElementChild.getBoundingClientRect().bottom,
    }));
    assert.ok(Math.abs(shortRailSizes.list.actual - shortRailSizes.list.content) <= 1,
      `short page lists keep content height instead of filling the rail: ${JSON.stringify(shortRailSizes)}`);
    assert.ok(shortRailSizes.gap >= 12, 'a one-line gap separates short page lists from the outline when room is available');
    assert.equal(await page.locator('.pages-rail .page-tab-ico').count(), 0, 'page tabs have no leading file icons');
    await page.locator('.project-desc-max:not(.project-tasks-max)').click();
    await closeProject(page);

    await openProject(page, paged.name);
    const rail = page.locator('.pages-rail');
    const pageOutline = rail.locator('.project-outline');
    await assertPageHeaderGeometry(page, 'locked');
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    await assertPageHeaderGeometry(page, 'editing');
    const originalViewport = page.viewportSize();
    await page.setViewportSize({ width: 600, height: 800 });
    const narrowToolbar = await page.locator('.pages-editor').evaluate((editor) => {
      const toolbarEl = editor.querySelector('.toolbar');
      const toolbar = toolbarEl.getBoundingClientRect();
      const title = editor.querySelector('.pages-title').getBoundingClientRect();
      const overflowingControls = [...toolbarEl.querySelectorAll('button, input, .project-description-search-wrap')]
        .filter((control) => !control.hidden && getComputedStyle(control).display !== 'none')
        .filter((control) => {
          const rect = control.getBoundingClientRect();
          return rect.top < toolbar.top - 1 || rect.bottom > toolbar.bottom + 1;
        }).length;
      return { toolbarHeight: toolbar.height, titleTop: title.top, toolbarBottom: toolbar.bottom, overflowingControls };
    });
    assert.ok(narrowToolbar.toolbarHeight >= 45 && narrowToolbar.titleTop >= narrowToolbar.toolbarBottom &&
      narrowToolbar.overflowingControls === 0,
      `wrapped page toolbar stays above the title: ${JSON.stringify(narrowToolbar)}`);
    await page.setViewportSize(originalViewport);
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    await pageOutline.waitFor({ state: 'visible' });
    assert.deepEqual(await rail.locator('[data-testid="project-outline-item"]').allTextContents(), ['Planung', 'Termin', 'Details']);
    await pageOutline.locator('[data-testid="project-outline-item"]').nth(1).click();
    assert.equal(await page.locator('.pages-editor .editor').getAttribute('contenteditable'), 'false',
      'outline navigation works while the page editor is locked');
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    const projectCode = page.locator('.pages-editor .editor pre');
    await projectCode.click({ position: { x: 120, y: 20 } });
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    assert.equal(await projectCode.evaluate((pre) => pre.contains(window.getSelection()?.anchorNode)), true,
      'Enter adds a blank line inside the Python block');
    assert.equal(await page.locator('.pages-editor .editor pre + p').count(), 0);
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('.pages-editor .editor pre + p').count(), 1,
      'ArrowDown creates a paragraph below the final blank code line');
    assert.equal(await page.locator('.pages-editor .editor').evaluate((editor) => {
      const selection = window.getSelection();
      return editor.querySelector('pre + p')?.contains(selection?.anchorNode);
    }), true, 'ArrowDown places the caret in the paragraph after the Python block');
    const pageSearch = page.locator('.pages-editor .project-description-search input');
    await pageSearch.fill('Termin');
    await page.locator('[data-testid="description-search-result"]').waitFor();
    assert.equal(await page.locator('.project-description-search-group').count(), 1);
    assert.match(await page.locator('.project-description-search-group').first().innerText(), /Mit Gliederung/);
    await page.locator('[data-testid="page-tab"]', { hasText: 'Ohne Gliederung' }).click();
    await pageSearch.fill('Nur Text');
    await page.locator('[data-testid="description-search-result"]').waitFor();
    await pageSearch.fill('');
    await pageSearch.fill('Inhalt');
    await page.locator('[data-testid="description-search-result"]').first().waitFor();
    assert.equal(await page.locator('.project-description-search-group').count(), 50);
    await page.locator('.project-description-search-more').click();
    assert.equal(await page.locator('.project-description-search-more').evaluate((button) => document.activeElement === button), true);
    await page.locator('.project-description-search-more').waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-testid="description-search-result"]').nth(50)
      .evaluate((button) => document.activeElement === button), true);
    assert.ok(await page.locator('.project-description-search-group').count() > 50);
    const secondPageResult = page.locator('.project-description-search-result[data-page-id]').nth(1);
    const secondPageId = await secondPageResult.getAttribute('data-page-id');
    await secondPageResult.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction((id) => document.querySelector(`.page-tab-row.active[data-page-id="${id}"]`), secondPageId);
    const pageThreeGroup = page.locator('.project-description-search-group').filter({
      has: page.locator('.project-description-search-page', { hasText: /^Seite 3$/ }),
    });
    await pageThreeGroup.locator('[data-testid="description-search-result"]').click();
    await page.waitForFunction(() => document.querySelector('.pages-editor [data-testid="page-title"]')?.value === 'Seite 3');
    await pageSearch.fill('');
    await page.locator('[data-testid="page-tab"]', { hasText: 'Mit Gliederung' }).click();
    await page.waitForFunction(() => document.querySelector('.pages-rail .project-outline')?.hidden === false);
    const railSizes = await rail.evaluate((el) => ({ rail: el.clientHeight, list: el.querySelector('.pages-list').clientHeight,
      scroll: el.querySelector('.pages-list').scrollHeight }));
    assert.ok(railSizes.list <= railSizes.rail / 2 + 1,
      `long page lists stop at half the shared rail: ${JSON.stringify(railSizes)}`);
    assert.ok(railSizes.scroll > railSizes.list, 'many pages scroll inside their available rail height');
    const scrollInsets = await rail.evaluate((el) => ({
      headerBottom: el.querySelector('.pages-rail-head').getBoundingClientRect().bottom,
      pageListTop: el.querySelector('.pages-list').getBoundingClientRect().top,
      pageListBottom: el.querySelector('.pages-list').getBoundingClientRect().bottom,
      outlineTop: el.querySelector('.project-outline').getBoundingClientRect().top,
      outlineTitleBottom: el.querySelector('.project-outline-title').getBoundingClientRect().bottom,
      outlineListTop: el.querySelector('.project-outline-list').getBoundingClientRect().top,
      outlineTitle: el.querySelector('.project-outline-title').getBoundingClientRect(),
      outlineLabel: el.querySelector('.project-outline-title span').getBoundingClientRect(),
      lowerRule: el.querySelector('.project-outline-title').getBoundingClientRect().bottom,
      titleAlignment: getComputedStyle(el.querySelector('.project-outline-title')).alignItems,
      titleBottomBorder: parseFloat(getComputedStyle(el.querySelector('.project-outline-title')).borderBottomWidth),
      outlineTopBorder: parseFloat(getComputedStyle(el.querySelector('.project-outline')).borderTopWidth),
    }));
    assert.ok(Math.abs(scrollInsets.pageListTop - scrollInsets.headerBottom) <= 1,
      `page scrollbar is inset below its header rule: ${JSON.stringify(scrollInsets)}`);
    assert.ok(Math.abs(scrollInsets.pageListBottom - scrollInsets.outlineTop) <= 1,
      `page scrollbar reaches the outline divider: ${JSON.stringify(scrollInsets)}`);
    assert.ok(Math.abs(scrollInsets.outlineListTop - scrollInsets.outlineTitleBottom - 1) <= 0.1,
      `outline scrollbar is inset below its section title: ${JSON.stringify(scrollInsets)}`);
    assert.equal(scrollInsets.titleAlignment, 'center');
    assert.ok(Math.abs((scrollInsets.outlineLabel.top + scrollInsets.outlineLabel.bottom) / 2 -
      (scrollInsets.outlineTitle.top + scrollInsets.outlineTitle.bottom) / 2) <= 1,
    `outline label is vertically centered between horizontal rules: ${JSON.stringify(scrollInsets)}`);
    assert.ok(Math.abs(scrollInsets.outlineLabel.left - scrollInsets.outlineTitle.left - 10) <= 1,
      `outline label remains left aligned: ${JSON.stringify(scrollInsets)}`);
    assert.equal(scrollInsets.outlineTopBorder, 1);
    assert.equal(scrollInsets.titleBottomBorder, 1);
    assert.ok(Math.abs((scrollInsets.outlineLabel.top + scrollInsets.outlineLabel.bottom) / 2 -
      (scrollInsets.outlineTop + scrollInsets.outlineTopBorder + scrollInsets.lowerRule) / 2) <= 1,
    `outline label is centered between the visible rules: ${JSON.stringify(scrollInsets)}`);
    await page.locator('[data-testid="page-tab"]', { hasText: 'Ohne Gliederung' }).click();
    await page.waitForFunction(() => document.querySelector('.pages-rail .project-outline')?.hidden === true);
    await page.locator('[data-testid="page-tab"]', { hasText: 'Mit Gliederung' }).click();
    await page.waitForFunction(() => document.querySelector('.pages-rail .project-outline')?.hidden === false);
    await rail.locator('[data-testid="project-outline-item"]').nth(2).click();
    await page.waitForFunction(() => document.querySelector('.pages-editor .editor h3').getAnimations().length > 0);
    const focusedItem = rail.locator('[data-testid="project-outline-item"]', { hasText: 'Details' });
    await focusedItem.focus();
    await page.locator('.pages-editor .editor h1').evaluate((heading) => {
      const inserted = document.createElement('h2');
      inserted.textContent = 'Neuer Abschnitt';
      heading.after(inserted);
    });
    await page.waitForFunction(() => document.querySelector('.pages-rail [data-testid="project-outline-item"]:nth-child(2)')?.textContent === 'Neuer Abschnitt');
    assert.equal(await focusedItem.evaluate((item) => item === document.activeElement), true);
    await page.locator('.pages-editor .editor').evaluate((editor) => {
      for (let index = 1; index <= 20; index++) {
        const heading = document.createElement('h2');
        heading.textContent = `Weiterer Abschnitt ${index}`;
        editor.append(heading);
      }
    });
    await page.waitForFunction(() => document.querySelectorAll('.pages-rail [data-testid="project-outline-item"]').length === 24);
    const outlineScroll = await rail.locator('.project-outline-list').evaluate((list) => ({
      viewport: list.clientHeight, content: list.scrollHeight,
    }));
    assert.ok(outlineScroll.content > outlineScroll.viewport,
      `a long outline gets its own scroll area: ${JSON.stringify(outlineScroll)}`);
    await page.setViewportSize({ width: 600, height: 800 });
    const expandedNarrowRail = await rail.evaluate((el) => ({
      rail: el.getBoundingClientRect(),
      add: el.querySelector('.pages-add-head').getBoundingClientRect(),
      toggle: el.querySelector('.pages-rail-toggle').getBoundingClientRect(),
      listTop: el.querySelector('.pages-list').getBoundingClientRect().top,
      headBottom: el.querySelector('.pages-rail-head').getBoundingClientRect().bottom,
    }));
    assert.ok(expandedNarrowRail.rail.width <= 170);
    assert.ok(expandedNarrowRail.add.left >= expandedNarrowRail.rail.left);
    assert.ok(expandedNarrowRail.add.right <= expandedNarrowRail.toggle.left);
    assert.ok(expandedNarrowRail.listTop >= expandedNarrowRail.headBottom - 1);
    await page.locator('.pages-rail-toggle').click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.pages-rail .project-outline')).display === 'none');
    assert.equal(await page.locator('.pages-rail .project-outline-spacer').count(), 0);
    assert.equal(await page.getByRole('tab', { name: 'Mit Gliederung' }).count(), 1);
    assert.equal(await page.locator('.pages-rail.collapsed .page-tab-title').first().evaluate((title) => getComputedStyle(title).display), 'block');
    assert.equal(await page.locator('.pages-rail.collapsed [data-testid="page-add"]').isVisible(), true);
    assert.equal(await page.locator('.pages-rail.collapsed .pages-add-label').evaluate((label) => getComputedStyle(label).display), 'none');
    assert.equal(await page.locator('.pages-rail-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(await rail.locator('.pages-list').evaluate((list) => getComputedStyle(list).maxHeight), 'none');
    await page.locator('.pages-rail-toggle').click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.pages-rail .project-outline')).display !== 'none');
    const reopenedScrollbars = await rail.evaluate((el) => ({
      headerGap: el.querySelector('.pages-list').getBoundingClientRect().top -
        el.querySelector('.pages-rail-head').getBoundingClientRect().bottom,
      outlineGap: el.querySelector('.project-outline-list').getBoundingClientRect().top -
        el.querySelector('.project-outline-title').getBoundingClientRect().bottom,
      pageList: { viewport: el.querySelector('.pages-list').clientHeight, content: el.querySelector('.pages-list').scrollHeight },
      outlineList: { viewport: el.querySelector('.project-outline-list').clientHeight, content: el.querySelector('.project-outline-list').scrollHeight },
    }));
    assert.ok(Math.abs(reopenedScrollbars.headerGap) <= 1 && Math.abs(reopenedScrollbars.outlineGap - 1) <= 0.1,
      `scrollbars return below their separators after reopening: ${JSON.stringify(reopenedScrollbars)}`);
    assert.ok(reopenedScrollbars.pageList.content > reopenedScrollbars.pageList.viewport);
    assert.ok(reopenedScrollbars.outlineList.content > reopenedScrollbars.outlineList.viewport);
    await page.locator('.pages-rail-toggle').click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.pages-rail .project-outline')).display === 'none');
    const narrowRail = await rail.evaluate((el) => ({
      rail: el.getBoundingClientRect(),
      header: el.querySelector('.pages-rail-head').getBoundingClientRect(),
      add: el.querySelector('.pages-add-head').getBoundingClientRect(),
      toggle: el.querySelector('.pages-rail-toggle').getBoundingClientRect(),
    }));
    assert.ok(narrowRail.rail.width <= 170 && narrowRail.add.right <= narrowRail.rail.right + 1);
    assert.ok(narrowRail.add.width >= 24 && narrowRail.add.height >= 24);
    assert.ok(narrowRail.toggle.width >= 24 && narrowRail.toggle.height >= 24);
    assert.ok(narrowRail.header.height >= 52 && narrowRail.add.bottom <= narrowRail.header.bottom &&
      narrowRail.toggle.bottom <= narrowRail.header.bottom,
    `collapsed rail controls fit inside the full header: ${JSON.stringify(narrowRail)}`);
    await page.locator('.pages-rail.collapsed [data-testid="page-add"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-rail [data-testid="page-tab"]').length === 54);
    await page.locator('.pages-rail-toggle').click();
    assert.equal(await page.locator('.pages-rail-toggle').getAttribute('aria-expanded'), 'true');
  });
});
