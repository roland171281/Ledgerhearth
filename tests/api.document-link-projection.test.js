'use strict';

/** Current task and project-page documents hide unreadable typed-link targets. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient } = require('./helpers/test-server');

test('Authorization matrix: current documents redact hidden links and preserve unchanged saves', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const owner = createCookieClient(srv.baseUrl);
  await owner('POST', '/api/auth/setup', { username: 'doc-owner', password: 'secret' });
  const editorUser = await srv.store.createUser({ username: 'doc-editor', password: 'secret' });
  const editor = createCookieClient(srv.baseUrl);
  await editor('POST', '/api/auth/login', { username: editorUser.username, password: 'secret' });
  const sourceProject = (await owner('POST', '/api/projects', { name: 'Source project' })).data;
  const privateProject = (await owner('POST', '/api/projects', { name: 'Private target' })).data;
  await owner('POST', `/api/projects/${sourceProject.id}/members`, { username: editorUser.username, role: 'editor' });
  const target = (await owner('POST', `/api/projects/${privateProject.id}/pages`, { title: 'Secret target' })).data;
  const source = (await owner('POST', `/api/projects/${sourceProject.id}/pages`, {
    title: 'Visible source', content: `<p><a href="#page-${target.id}" data-page-id="${target.id}">visible label</a></p>`,
  })).data;

  const read = await editor('GET', `/api/project-pages/${source.id}`);
  assert.equal(read.status, 200);
  assert.match(read.data.content, /visible label/);
  assert.doesNotMatch(JSON.stringify(read.data), new RegExp(target.id));
  assert.equal(typeof read.data.preservationToken, 'string');
  const unchanged = await editor('PATCH', `/api/project-pages/${source.id}`, {
    content: read.data.content, preservationToken: read.data.preservationToken,
  });
  assert.equal(unchanged.status, 200);
  const preserved = await srv.db.query('SELECT content FROM project_pages WHERE id = $1', [source.id]);
  assert.match(preserved.rows[0].content, new RegExp(target.id));

  const blockSource = (await owner('POST', `/api/projects/${sourceProject.id}/pages`, {
    title: 'Visible block source', doc: {
      version: 1,
      blocks: [{ type: 'paragraph', content: [{ text: 'block label', marks: [{ type: 'link', kind: 'page', pageId: target.id }] }] }],
    },
  })).data;
  const blockRead = await editor('GET', `/api/project-pages/${blockSource.id}`);
  assert.doesNotMatch(JSON.stringify(blockRead.data), new RegExp(target.id));
  assert.equal(typeof blockRead.data.preservationToken, 'string');
  const blockSave = await editor('PATCH', `/api/project-pages/${blockSource.id}`, {
    doc: blockRead.data.doc, preservationToken: blockRead.data.preservationToken,
  });
  assert.equal(blockSave.status, 200);
  const preservedBlocks = await srv.db.query('SELECT content FROM project_pages WHERE id = $1', [blockSource.id]);
  assert.match(preservedBlocks.rows[0].content, new RegExp(target.id));

  const state = await editor('GET', '/api/state');
  const statePage = state.data.projects.find((project) => project.id === sourceProject.id).pages[0];
  assert.doesNotMatch(JSON.stringify(statePage), new RegExp(target.id));
  assert.equal(typeof statePage.preservationToken, 'string');
  const edited = await editor('PATCH', `/api/project-pages/${source.id}`, {
    content: `${statePage.content}<p>deliberate edit</p>`,
  });
  assert.equal(edited.status, 200);
  const deliberate = await srv.db.query('SELECT content FROM project_pages WHERE id = $1', [source.id]);
  assert.doesNotMatch(deliberate.rows[0].content, new RegExp(target.id));
  assert.match(deliberate.rows[0].content, /visible label/);
});
