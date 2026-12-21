'use strict';

/** rich editor E2E: quote and callout block commands. */

const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openTask, closeTask,
} = require('./helpers/e2e-ui');

const BLOCKS = [
  { cmd: 'quote', selector: 'blockquote', kind: null },
  { cmd: 'calloutInfo', selector: '[data-callout="info"]', kind: 'info' },
  { cmd: 'calloutWarn', selector: '[data-callout="warning"]', kind: 'warning' },
  { cmd: 'calloutDecision', selector: '[data-callout="decision"]', kind: 'decision' },
];

async function applyViaToolbar(page, cmd) {
  await page.locator('#editor-wrap .tb-btn[data-menu="codeblock"]').click();
  await page.locator('#editor-wrap .editor-menu [data-cmd="' + cmd + '"]').click();
}

test('editor: quote and callouts apply from the toolbar without focusing first and persist', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  for (const b of BLOCKS) {
    await alice('POST', '/api/tasks', {
      title: 'Block-' + b.cmd, list: 'inbox', note: '<p>Inhalt</p>',
    });
  }

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    for (const b of BLOCKS) {
      const title = 'Block-' + b.cmd;
      let editor = await openTask(page, title);
      // Deliberately click the toolbar without focusing/clicking inside the note.
      await applyViaToolbar(page, b.cmd);
      await page.waitForFunction(({ selector }) => {
        const root = document.querySelector('#editor-wrap .editor');
        return root && root.children.length === 1 && root.querySelector(selector);
      }, { selector: b.selector });
      assert.equal(await editor.locator(b.selector).textContent(), 'Inhalt');

      await closeTask(page);
      await page.waitForTimeout(250);
      const saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === title);
      const expected = b.kind
        ? '<div data-callout="' + b.kind + '">Inhalt</div>'
        : '<blockquote>Inhalt</blockquote>';
      assert.equal(saved.note, expected);

      editor = await openTask(page, title);
      assert.equal(await editor.locator(b.selector).textContent(), 'Inhalt');
      await closeTask(page);
    }
  });
});

test('editor: callouts work on an empty note and switch kinds in place', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  await alice('POST', '/api/tasks', { title: 'Leer', list: 'inbox', note: '' });

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    const editor = await openTask(page, 'Leer');

    await applyViaToolbar(page, 'calloutInfo');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor [data-callout="info"]'));
    assert.equal(await editor.locator('[data-callout="info"]').count(), 1);

    await applyViaToolbar(page, 'calloutWarn');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor [data-callout="warning"]'));
    assert.equal(await editor.locator('[data-callout="warning"]').count(), 1);
    assert.equal(await editor.locator('[data-callout]').count(), 1);

    await applyViaToolbar(page, 'calloutDecision');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor [data-callout="decision"]'));
    assert.equal(await editor.locator('[data-callout="decision"]').count(), 1);

    await applyViaToolbar(page, 'quote');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor blockquote'));
    await page.keyboard.type('Zitattext');
    await page.waitForFunction(() => document.querySelector('#editor-wrap .editor blockquote')?.textContent.includes('Zitattext'));

    await closeTask(page);
    await page.waitForTimeout(250);
    const saved = (await alice('GET', '/api/state')).data.tasks.find((x) => x.title === 'Leer');
    assert.match(saved.note, /<blockquote>Zitattext<\/blockquote>/);
  });
});

test('editor: slash commands create quote and callouts from the keyboard', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const cases = [
    { trigger: '/zit', ...BLOCKS[0] },
    { trigger: '/hin', ...BLOCKS[1] },
    { trigger: '/war', ...BLOCKS[2] },
    { trigger: '/ent', ...BLOCKS[3] },
  ];
  for (const b of cases) {
    await alice('POST', '/api/tasks', { title: b.trigger, list: 'inbox', note: '' });
  }

  await withPage(t, async (page) => {
    await login(page, srv.baseUrl);
    for (const b of cases) {
      const editor = await openTask(page, b.trigger);
      await editor.click();
      await page.keyboard.type(b.trigger);
      const row = page.locator('#editor-wrap .editor-menu [data-cmd="' + b.cmd + '"]');
      await row.waitFor();
      await page.keyboard.press('Enter');
      await page.waitForFunction(({ selector }) => !!document.querySelector('#editor-wrap .editor ' + selector), { selector: b.selector });
      await page.keyboard.type('Notiz');
      await page.waitForFunction(({ selector }) => {
        const el = document.querySelector('#editor-wrap .editor ' + selector);
        return el && el.textContent.includes('Notiz');
      }, { selector: b.selector });
      await closeTask(page);
    }
  });
});
