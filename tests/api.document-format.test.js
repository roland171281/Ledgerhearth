'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Document format API: legacy HTML compatibility, canonical blocks, OCC and conversion', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' })).status, 201);
  await srv.store.createUser({ username: 'bob', password: 'geheim', displayName: 'Bob' });
  await srv.store.createUser({ username: 'dave', password: 'geheim', displayName: 'Dave' });
  const login = async (username) => {
    const c = createCookieClient(srv.baseUrl);
    assert.equal((await c('POST', '/api/auth/login', { username, password: 'geheim' })).status, 200);
    return c;
  };
  const bob = await login('bob');
  const dave = await login('dave');

  const project = (await alice('POST', '/api/projects', { name: 'Doku', description: '<p>Basis</p>' })).data;
  assert.equal((await alice('POST', `/api/projects/${project.id}/members`, { username: 'bob', role: 'editor' })).status, 201);

  // Legacy create/update stays HTML and keeps the single description untouched.
  const legacy = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Legacy',
    content: '<p>Alt <strong>fett</strong></p>',
  });
  assert.equal(legacy.status, 201);
  assert.equal(legacy.data.contentFormat, 'html');
  assert.equal(legacy.data.content, '<p>Alt <strong>fett</strong></p>');
  assert.equal(legacy.data.doc, null);
  assert.equal(legacy.data.revision, 1);

  const legacyPatched = await alice('PATCH', `/api/project-pages/${legacy.data.id}`, {
    content: '<p>Neu</p>',
    expectedRevision: 1,
  });
  assert.equal(legacyPatched.status, 200);
  assert.equal(legacyPatched.data.content, '<p>Neu</p>');
  assert.equal(legacyPatched.data.contentFormat, 'html');
  assert.equal(legacyPatched.data.revision, 2);

  // Single-page GET is available for MCP and clients.
  const got = await alice('GET', `/api/project-pages/${legacy.data.id}`);
  assert.equal(got.status, 200);
  assert.equal(got.data.content, '<p>Neu</p>');
  assert.equal(got.data.revision, 2);

  // Wrong expectedRevision -> 409 with current revision.
  const legacyConflict = await alice('PATCH', `/api/project-pages/${legacy.data.id}`, {
    title: 'Konflikt',
    expectedRevision: 1,
  });
  assert.equal(legacyConflict.status, 409);
  assert.equal(legacyConflict.data.code, 'REVISION_CONFLICT');
  assert.equal(legacyConflict.data.currentRevision, 2);

  // Create a blocks page from Markdown; server derives HTML and block IDs.
  const created = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Blocks',
    markdown: '# Überblick\n\nHallo **Welt**\n\n- Eins\n- Zwei',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.contentFormat, 'blocks');
  assert.equal(created.data.revision, 1);
  assert.equal(created.data.doc.version, 1);
  assert.equal(created.data.doc.blocks.length, 3);
  assert.ok(created.data.doc.blocks.every((b) => /^blk_/.test(b.id)));
  assert.ok(created.data.content.includes('<h1 data-block-id="'));
  assert.ok(created.data.content.includes('<strong>Welt</strong>'));

  // Direct content writes on a blocks page are invalid.
  const directContent = await alice('PATCH', `/api/project-pages/${created.data.id}`, {
    content: '<p>Direkt</p>',
    expectedRevision: 1,
  });
  assert.equal(directContent.status, 400);
  assert.equal(directContent.data.code, 'VALIDATION_ERROR');

  // Update the block AST: existing IDs are preserved, new blocks get fresh IDs.
  const firstId = created.data.doc.blocks[0].id;
  const editedDoc = {
    version: 1,
    blocks: [
      { id: firstId, type: 'heading', level: 1, content: [{ text: 'Überblick neu' }] },
      { type: 'paragraph', content: [{ text: 'Neu', marks: [{ type: 'bold' }] }, { text: ' Welt' }] },
    ],
  };
  const edited = await alice('PATCH', `/api/project-pages/${created.data.id}`, {
    doc: editedDoc,
    expectedRevision: 1,
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.revision, 2);
  assert.equal(edited.data.doc.blocks[0].id, firstId);
  assert.equal(edited.data.doc.blocks[0].content[0].text, 'Überblick neu');
  assert.match(edited.data.doc.blocks[1].id, /^blk_/);
  assert.notEqual(edited.data.doc.blocks[1].id, firstId);
  assert.equal(edited.data.content, '<h1 data-block-id="' + firstId + '">Überblick neu</h1>\n<p data-block-id="' + edited.data.doc.blocks[1].id + '"><strong>Neu</strong> Welt</p>');

  // Stale revision -> 409, no write.
  const stale = await alice('PATCH', `/api/project-pages/${created.data.id}`, {
    doc: editedDoc,
    expectedRevision: 1,
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'REVISION_CONFLICT');
  assert.equal(stale.data.currentRevision, 2);
  const still = await alice('GET', `/api/project-pages/${created.data.id}`);
  assert.equal(still.data.revision, 2);

  // Without expectedRevision the HTTP API remains backwards compatible.
  const noOcc = await alice('PATCH', `/api/project-pages/${created.data.id}`, {
    markdown: 'Nur Text',
  });
  assert.equal(noOcc.status, 200);
  assert.equal(noOcc.data.revision, 3);
  assert.equal(noOcc.data.doc.blocks[0].type, 'paragraph');

  // Legacy HTML page converts opt-in to blocks (also via doc on HTML page).
  const converted = await alice('PATCH', `/api/project-pages/${legacy.data.id}`, {
    contentFormat: 'blocks',
    expectedRevision: 2,
  });
  assert.equal(converted.status, 200);
  assert.equal(converted.data.contentFormat, 'blocks');
  assert.equal(converted.data.revision, 3);
  assert.ok(converted.data.doc.blocks.length >= 1);
  assert.ok(converted.data.content.includes('Neu'));

  const legacyViaDoc = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Doc direkt',
    content: '<p>wird ersetzt</p>',
  });
  assert.equal(legacyViaDoc.data.contentFormat, 'html');
  const viaDoc = await alice('PATCH', `/api/project-pages/${legacyViaDoc.data.id}`, {
    doc: { version: 1, blocks: [{ type: 'paragraph', content: [{ text: 'aus Doc' }] }] },
    expectedRevision: 1,
  });
  assert.equal(viaDoc.status, 200);
  assert.equal(viaDoc.data.contentFormat, 'blocks');
  assert.equal(viaDoc.data.content.includes('aus Doc'), true);

  // Validation errors.
  const badCreate = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Falsch',
    content: '<p>x</p>',
    contentFormat: 'blocks',
  });
  assert.equal(badCreate.status, 400);
  assert.equal(badCreate.data.code, 'VALIDATION_ERROR');
  const badDoc = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Falsch',
    doc: { version: 99, blocks: [] },
  });
  assert.equal(badDoc.status, 400);
  assert.equal(badDoc.data.code, 'VALIDATION_ERROR');
  const mixed = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Falsch',
    content: '<p>x</p>',
    markdown: 'x',
  });
  assert.equal(mixed.status, 400);

  // /api/state keeps content for old UI plus format/revision metadata.
  const state = (await alice('GET', '/api/state')).data.projects.find((p) => p.id === project.id);
  assert.equal(state.description, '<p>Basis</p>');
  const stateBlocks = state.pages.find((p) => p.id === created.data.id);
  assert.equal(stateBlocks.contentFormat, 'blocks');
  assert.equal(stateBlocks.revision, 3);
  assert.ok(stateBlocks.content.includes('Nur Text'));
  const stateLegacy = state.pages.find((p) => p.id === legacy.data.id);
  assert.equal(stateLegacy.contentFormat, 'blocks');

  // Access control: members read, only owner writes, non-members get 404.
  assert.equal((await bob('GET', `/api/project-pages/${created.data.id}`)).status, 200);
  assert.equal((await bob('PATCH', `/api/project-pages/${created.data.id}`, { markdown: 'x' })).status, 403);
  assert.equal((await dave('GET', `/api/project-pages/${created.data.id}`)).status, 404);
  assert.equal((await dave('PATCH', `/api/project-pages/${created.data.id}`, { markdown: 'x' })).status, 404);
});

test('Document format API: formulas in Markdown, AST, HTML cache and invalid TeX source', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' })).status, 201);
  const project = (await alice('POST', '/api/projects', { name: 'Formeln' })).data;

  const created = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Formelwissen',
    markdown: [
      '# Formeln',
      '',
      'Inline $E = mc^2$ und Preis 5 $ bleiben Text.',
      '',
      '$$',
      '\\frac{1}{2}',
      '$$',
    ].join('\n'),
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.contentFormat, 'blocks');
  const blocks = created.data.doc.blocks;
  assert.equal(blocks[0].type, 'heading');
  assert.deepEqual(blocks[1].content.find((r) => r.type === 'math'), { type: 'math', tex: 'E = mc^2' });
  assert.ok(blocks[1].content.some((r) => r.text && r.text.includes('Preis 5 $')));
  assert.equal(blocks[2].type, 'math');
  assert.equal(blocks[2].display, true);
  assert.equal(blocks[2].tex, '\\frac{1}{2}');
  assert.match(blocks[2].id, /^blk_/);
  assert.match(created.data.content, /data-math="inline" data-tex="E = mc\^2"/);
  assert.match(created.data.content, /data-math="block" data-tex="\\frac\{1\}\{2\}"/);
  assert.doesNotMatch(created.data.content, /class="katex|katex-html|<math/);

  // Alias input \(...\)/\[...\] is accepted and normalized to $/$$ in the AST.
  const aliased = await alice('PATCH', `/api/project-pages/${created.data.id}`, {
    markdown: 'Alias \\(a + b\\) Ende.\n\n\\[ y = \\sqrt{x} \\]',
    expectedRevision: 1,
  });
  assert.equal(aliased.status, 200);
  assert.equal(aliased.data.revision, 2);
  assert.deepEqual(aliased.data.doc.blocks[0].content.find((r) => r.type === 'math'), { type: 'math', tex: 'a + b' });
  assert.equal(aliased.data.doc.blocks[1].type, 'math');
  assert.equal(aliased.data.doc.blocks[1].tex, 'y = \\sqrt{x}');
  assert.match(aliased.data.content, /data-math="block" data-tex="y = \\sqrt\{x\}"/);

  // Invalid TeX is accepted as source and stored/rendered as a canonical node.
  const invalidDoc = {
    version: 1,
    blocks: [
      { type: 'paragraph', content: [{ text: 'Kaputt: ' }, { type: 'math', tex: '\\frac{' }] },
      { type: 'math', display: true, tex: '\\href{javascript:alert(1)}{x}' },
    ],
  };
  const invalid = await alice('PATCH', `/api/project-pages/${created.data.id}`, {
    doc: invalidDoc,
    expectedRevision: 2,
  });
  assert.equal(invalid.status, 200);
  assert.equal(invalid.data.revision, 3);
  assert.equal(invalid.data.doc.blocks[0].content[1].tex, '\\frac{');
  assert.equal(invalid.data.doc.blocks[1].tex, '\\href{javascript:alert(1)}{x}');
  assert.match(invalid.data.content, /data-tex="\\frac\{"/);
  assert.doesNotMatch(invalid.data.content, /class="katex|katex-html|<math|<script/);

  // Legacy HTML pages keep canonical formula nodes untouched.
  const legacy = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Legacy',
    content: '<p>Inline <span data-math="inline" data-tex="x^2">x^2</span> Ende.</p>',
  });
  assert.equal(legacy.status, 201);
  assert.equal(legacy.data.contentFormat, 'html');
  assert.match(legacy.data.content, /data-math="inline" data-tex="x\^2"/);
});

test('Document format API: tables through Markdown, HTML conversion, AST and canonical cache', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const alice = createCookieClient(srv.baseUrl);
  assert.equal((await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim' })).status, 201);
  const project = (await alice('POST', '/api/projects', { name: 'Tabellen' })).data;

  const created = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Messwerte',
    markdown: [
      '| Größe | Wert |',
      '| :--- | ---: |',
      '| Länge | $l$ |',
      '| Breite | 2 |',
      '',
      ': Messwerte',
    ].join('\n'),
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.contentFormat, 'blocks');
  const table = created.data.doc.blocks[0];
  assert.equal(table.type, 'table');
  assert.equal(table.header, true);
  assert.equal(table.caption, 'Messwerte');
  assert.deepEqual(table.align, ['left', 'right']);
  assert.equal(table.rows.length, 3);
  assert.equal(table.rows[1][1].content[0].tex, 'l');
  assert.match(created.data.content, /<table data-block-id="blk_[a-z0-9]+">/);
  assert.match(created.data.content, /<caption>Messwerte<\/caption>/);
  assert.match(created.data.content, /<th data-align="left">Größe<\/th>/);
  assert.match(created.data.content, /<th data-align="right">Wert<\/th>/);
  assert.match(created.data.content, /<td data-align="right">2<\/td>/);
  assert.match(created.data.content, /data-math="inline" data-tex="l"/);

  // Legacy HTML table converts to the canonical table block on opt-in.
  const legacy = await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'HTML Tabelle',
    content: '<table><caption>Alt</caption><tr><th align="right">A</th></tr><tr><td>1</td></tr></table>',
  });
  assert.equal(legacy.status, 201);
  const converted = await alice('PATCH', `/api/project-pages/${legacy.data.id}`, {
    contentFormat: 'blocks',
    expectedRevision: 1,
  });
  assert.equal(converted.status, 200);
  assert.equal(converted.data.contentFormat, 'blocks');
  assert.equal(converted.data.doc.blocks[0].type, 'table');
  assert.equal(converted.data.doc.blocks[0].caption, 'Alt');
  assert.deepEqual(converted.data.doc.blocks[0].align, ['right']);
  assert.match(converted.data.content, /<table data-block-id="blk_[a-z0-9]+">/);

  // Direct AST update supports headerless tables and validates limits.
  const headerless = await alice('PATCH', `/api/project-pages/${created.data.id}`, {
    doc: {
      version: 1,
      blocks: [{
        type: 'table',
        header: false,
        caption: 'Ohne Kopf',
        rows: [['a', 'b'], ['1', '2']],
      }],
    },
    expectedRevision: 1,
  });
  assert.equal(headerless.status, 200);
  assert.equal(headerless.data.doc.blocks[0].type, 'table');
  assert.equal(headerless.data.doc.blocks[0].header, false);
  assert.ok(headerless.data.content.includes('<caption>Ohne Kopf</caption>'));
  assert.ok(!headerless.data.content.includes('<thead>'));

  const invalid = await alice('PATCH', `/api/project-pages/${created.data.id}`, {
    doc: { version: 1, blocks: [{ type: 'table', rows: Array.from({ length: 201 }, () => ['a']) }] },
    expectedRevision: 2,
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.code, 'VALIDATION_ERROR');
});
