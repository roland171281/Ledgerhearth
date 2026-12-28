'use strict';

/** Project comment authorization and visibility tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, createCookieClient, createLoggedInClient } = require('./helpers/test-server');

async function addProjectMember(srv, owner, projectId, username, role) {
  const user = await srv.store.createUser({ username, password: 'secret' });
  await owner('POST', `/api/projects/${projectId}/members`, { username, role });
  const client = createCookieClient(srv.baseUrl);
  await client('POST', '/api/auth/login', { username, password: 'secret' });
  return { user, client };
}

test('Authorization matrix: project comments allow viewer creation but require authorship and current write access', async () => {
  const srv = await startTestServer();
  try {
    const owner = createCookieClient(srv.baseUrl);
    await owner('POST', '/api/auth/setup', { username: 'owner', password: 'secret' });
    const project = (await owner('POST', '/api/projects', { name: 'Comment policy' })).data;
    const { user: editorUser, client: editor } = await addProjectMember(srv, owner, project.id, 'editor', 'editor');
    const { user: viewerUser, client: viewer } = await addProjectMember(srv, owner, project.id, 'viewer', 'viewer');
    await srv.store.createUser({ username: 'outsider', password: 'secret' });
    const outsider = createCookieClient(srv.baseUrl);
    await outsider('POST', '/api/auth/login', { username: 'outsider', password: 'secret' });

    const viewerComment = await viewer('POST', `/api/projects/${project.id}/comments`, {
      text: 'Viewer note', id: 'client-selected-id', createdAt: '1970-01-01T00:00:00.000Z',
    });
    assert.equal(viewerComment.status, 201);
    assert.notEqual(viewerComment.data.id, 'client-selected-id');
    assert.notEqual(viewerComment.data.createdAt, '1970-01-01T00:00:00.000Z');
    await assertCommentCannotMutate(editor, viewerComment.data.id);
    await assertCommentCannotMutate(viewer, viewerComment.data.id);
    assertNotFound(await outsider('POST', `/api/projects/${project.id}/comments`, { text: 'Outside' }));
    assertNotFound(await outsider('PATCH', `/api/project-comments/${viewerComment.data.id}`, { text: 'Outside edit' }));
    assertNotFound(await outsider('DELETE', `/api/project-comments/${viewerComment.data.id}`));
    const outsiderRows = await srv.db.query('SELECT COUNT(*) AS count FROM project_comments WHERE text = $1', ['Outside']);
    assert.equal(Number(outsiderRows.rows[0].count), 0);

    const editorComment = await editor('POST', `/api/projects/${project.id}/comments`, { text: 'Editor note' });
    assert.equal(editorComment.status, 201);
    const editorState = await editor('GET', '/api/state');
    const ownEditorComment = editorState.data.projects.find((item) => item.id === project.id).comments
      .find((item) => item.id === editorComment.data.id);
    assert.equal(ownEditorComment.canEdit, true);
    await owner('PATCH', `/api/projects/${project.id}/members/${editorUser.id}`, { role: 'viewer' });
    await assertCommentCannotMutate(editor, editorComment.data.id);

    for (const client of [owner, viewer]) {
      const state = await client('GET', '/api/state');
      const comments = state.data.projects.find((item) => item.id === project.id).comments;
      assert.deepEqual(comments.map((item) => item.text).sort(), ['Editor note', 'Viewer note']);
      assert.equal(comments.every((item) => item.canEdit === false), true);
    }
    srv.app.store.getProjectHistory = async () => null;
    const history = await owner('GET', `/api/projects/${project.id}/history`);
    assert.equal(history.status, 404);
    assert.equal(history.data.code, 'NOT_FOUND');
    await owner('DELETE', `/api/projects/${project.id}/members/${viewerUser.id}`);
    assert.equal((await viewer('GET', '/api/state')).data.projects.some((item) => item.id === project.id), false);
  } finally {
    await srv.close();
  }
});

test('Authorization matrix: administrator cannot read or create private project comments', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const admin = createCookieClient(srv.baseUrl);
  assert.equal((await admin('POST', '/api/auth/setup', { username: 'admin', password: 'secret' })).status, 201);
  const owner = (await createLoggedInClient(srv, { username: 'owner', password: 'secret' })).client;
  const project = (await owner('POST', '/api/projects', { name: 'Private comments' })).data;
  const comment = await owner('POST', `/api/projects/${project.id}/comments`, { text: 'Private project note' });
  assert.equal(comment.status, 201);
  const ownerState = await owner('GET', '/api/state');
  assert.equal(ownerState.data.projects.find((item) => item.id === project.id).comments[0].text, 'Private project note');
  assert.equal((await owner('GET', `/api/projects/${project.id}/history`)).status, 200);
  const adminState = await admin('GET', '/api/state');
  assert.equal(adminState.data.projects.some((item) => item.id === project.id), false);
  const history = await admin('GET', `/api/projects/${project.id}/history`);
  assert.equal(history.status, 404);
  assert.equal(history.data.code, 'NOT_FOUND');
  assertNotFound(await admin('POST', `/api/projects/${project.id}/comments`, { text: 'Admin attempt' }));
  const rows = await srv.db.query('SELECT text FROM project_comments WHERE project_id = $1', [project.id]);
  assert.deepEqual(rows.rows.map((row) => row.text), ['Private project note']);
});

async function assertCommentCannotMutate(client, commentId) {
  assertForbidden(await client('PATCH', `/api/project-comments/${commentId}`, { text: 'Changed' }));
  assertForbidden(await client('DELETE', `/api/project-comments/${commentId}`));
}

function assertForbidden(result) {
  assert.equal(result.status, 403);
  assert.equal(result.data.code, 'FORBIDDEN');
}

function assertNotFound(result) {
  assert.equal(result.status, 404);
  assert.equal(result.data.code, 'NOT_FOUND');
}
