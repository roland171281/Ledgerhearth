'use strict';

/** PGlite integration coverage for the direct owner-remediation operator tool. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/test-server');
const { createProjectOwnerRemediation } = require('../scripts/project-owner-remediation');
const { main, parseCommand, printCheck } = require('../scripts/remediate-project-owners');

test('operator remediation audits an explicit active owner and removes projects from the check', async () => {
  const srv = await startTestServer();
  try {
    const owner = await srv.store.createUser({ username: 'former-owner', password: 'secret' });
    const candidate = await srv.store.createUser({ username: 'new-owner', password: 'secret' });
    const project = await srv.store.createProject(owner.id, { name: 'Owner repair' });
    await srv.store.addMember(owner.id, project.id, { username: candidate.username, role: 'viewer' });
    await srv.db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [owner.id]);
    const remediation = createProjectOwnerRemediation({ db: srv.db, makeId: () => 'audit-remediation-1' });

    assert.deepEqual(await remediation.listProjectsWithoutActiveOwner(), [
      { id: project.id, name: 'Owner repair', status: 'active' },
    ]);
    const result = await remediation.assignProjectOwner({
      projectId: project.id,
      userId: candidate.id,
      operator: 'release-operator@example.test',
      changeReference: 'REL-2026-42',
    });

    assert.equal(result.previousRole, 'viewer');
    assert.deepEqual(await remediation.listProjectsWithoutActiveOwner(), []);
    const membership = await srv.db.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, candidate.id]
    );
    assert.equal(membership.rows[0].role, 'owner');
    const audit = await srv.db.query('SELECT actor_user_id, target_user_id, action, details FROM audit_log WHERE id = $1', [result.auditId]);
    assert.deepEqual(audit.rows[0], {
      actor_user_id: null,
      target_user_id: candidate.id,
      action: 'project.owner.remediation',
      details: JSON.stringify({
        projectId: project.id,
        previousRole: 'viewer',
        operator: 'release-operator@example.test',
        changeReference: 'REL-2026-42',
      }),
    });
    await assert.rejects(remediation.assignProjectOwner({
      projectId: project.id, userId: candidate.id, operator: 'operator', changeReference: 'REL-2026-42',
    }), { code: 'ACTIVE_OWNER_ALREADY_EXISTS' });
  } finally {
    await srv.close();
  }
});

test('operator remediation adds a non-member as owner with no previous role', async () => {
  const srv = await startTestServer();
  try {
    const formerOwner = await srv.store.createUser({ username: 'unowned-project-owner', password: 'secret' });
    const candidate = await srv.store.createUser({ username: 'new-project-owner', password: 'secret' });
    const project = await srv.store.createProject(formerOwner.id, { name: 'Owner repair without membership' });
    await srv.db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [formerOwner.id]);
    const remediation = createProjectOwnerRemediation({ db: srv.db });

    const result = await remediation.assignProjectOwner({
      projectId: project.id, userId: candidate.id, operator: 'release-operator', changeReference: 'REL-2026-46',
    });
    assert.equal(result.previousRole, null);
    const membership = await srv.db.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, candidate.id]
    );
    assert.equal(membership.rows[0].role, 'owner');
  } finally {
    await srv.close();
  }
});

test('operator remediation requires active users, explicit audit identity, and valid commands', async () => {
  assert.throws(() => createProjectOwnerRemediation(), TypeError);
  assert.throws(() => parseCommand(['--assign', 'p1', 'u1', '--operator', 'op']), /Verwendung/);
  assert.deepEqual(parseCommand(['--check']), { type: 'check' });
  assert.deepEqual(parseCommand([
    '--assign', 'p1', 'u1', '--operator', 'op', '--change-reference', 'REL-1',
  ]), { type: 'assign', projectId: 'p1', userId: 'u1', operator: 'op', changeReference: 'REL-1' });
  await assert.rejects(main(['--check'], {}), /DATABASE_URL muss/);
  const lines = [];
  const errors = [];
  const output = { log: (line) => lines.push(line), error: (line) => errors.push(line) };
  assert.equal(await printCheck({ listProjectsWithoutActiveOwner: async () => [{ id: 'p1', name: 'Legacy', status: 'active' }] }, output), 1);
  assert.match(errors[0], /vor dem Release/);
  assert.equal(await printCheck({ listProjectsWithoutActiveOwner: async () => [] }, output), 0);
  assert.match(lines.at(-1), /Alle Projekte haben einen aktiven Owner/);
  const srv = await startTestServer();
  try {
    const owner = await srv.store.createUser({ username: 'owner', password: 'secret' });
    const inactive = await srv.store.createUser({ username: 'inactive', password: 'secret' });
    const project = await srv.store.createProject(owner.id, { name: 'Owner repair active guard' });
    await srv.db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [owner.id]);
    await srv.db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [inactive.id]);
    const remediation = createProjectOwnerRemediation({ db: srv.db });
    await assert.rejects(remediation.assignProjectOwner({
      projectId: project.id, userId: inactive.id, operator: 'operator', changeReference: 'REL-2026-43',
    }), { code: 'ACTIVE_USER_REQUIRED' });
    await assert.rejects(remediation.assignProjectOwner({
      projectId: 'missing', userId: inactive.id, operator: 'operator', changeReference: 'REL-2026-43',
    }), { code: 'PROJECT_NOT_FOUND' });
    await assert.rejects(remediation.assignProjectOwner({ projectId: project.id, userId: inactive.id }), { code: 'INVALID_INPUT' });
    const audits = await srv.db.query("SELECT id FROM audit_log WHERE action = 'project.owner.remediation'");
    assert.equal(audits.rows.length, 0);
  } finally {
    await srv.close();
  }
});

test('operator remediation rolls back the owner assignment when audit persistence fails', async () => {
  const srv = await startTestServer();
  try {
    const formerOwner = await srv.store.createUser({ username: 'rollback-owner', password: 'secret' });
    const candidate = await srv.store.createUser({ username: 'rollback-candidate', password: 'secret' });
    const project = await srv.store.createProject(formerOwner.id, { name: 'Owner repair rollback' });
    await srv.store.addMember(formerOwner.id, project.id, { username: candidate.username, role: 'viewer' });
    await srv.db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [formerOwner.id]);
    const db = {
      query: srv.db.query,
      transaction: (callback) => srv.db.transaction((tx) => callback({
        query: (sql, params) => {
          if (sql.includes('INSERT INTO audit_log')) throw new Error('injected audit failure');
          return tx.query(sql, params);
        },
      })),
    };
    const remediation = createProjectOwnerRemediation({ db });

    await assert.rejects(remediation.assignProjectOwner({
      projectId: project.id, userId: candidate.id, operator: 'operator', changeReference: 'REL-2026-45',
    }), /injected audit failure/);
    const membership = await srv.db.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2', [project.id, candidate.id]
    );
    const audit = await srv.db.query("SELECT id FROM audit_log WHERE action = 'project.owner.remediation'");
    assert.equal(membership.rows[0].role, 'viewer');
    assert.equal(audit.rows.length, 0);
  } finally {
    await srv.close();
  }
});
